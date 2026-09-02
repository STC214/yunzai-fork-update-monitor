import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const CONFIG_FILE = path.join(ROOT, "config", "projects.json")
const STATE_FILE = path.join(ROOT, "data", "state.json")

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")) } catch { return fallback }
}
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${process.pid}`
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, "utf8")
  fs.renameSync(tmp, file)
}
function delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)) }
function parseRepo(value) {
  const m = String(value || "").trim().match(/^([^/]+)\/([^/]+?)(?:\.git)?$/)
  if (!m) throw new Error(`仓库格式错误：${value}`)
  return { owner: m[1], repo: m[2] }
}

async function fetchJson(url, timeoutMs) {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const res = await fetch(url, { headers: { accept: "application/vnd.github+json", "user-agent": "Yunzai-Fork-Update-Monitor" }, signal: ctl.signal })
    const body = await res.text()
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${body.slice(0, 180)}`)
    return JSON.parse(body)
  } catch (error) {
    if (error.name === "AbortError") throw new Error(`请求超时（${timeoutMs}ms）`)
    throw error
  } finally { clearTimeout(timer) }
}

export class ForkUpdateMonitor {
  constructor({ logger = console, sendMaster = async () => {} } = {}) {
    this.logger = logger
    this.sendMaster = sendMaster
    this.timer = null
    this.running = false
  }
  config() { return readJson(CONFIG_FILE, { enabled: true, retryCount: 2, requestTimeoutMs: 15000, projects: [] }) }
  async checkProject(project, cfg) {
    const fork = parseRepo(project.fork)
    const upstream = parseRepo(project.upstream)
    const base = `https://api.github.com/repos/${upstream.owner}/${upstream.repo}`
    const compare = await fetchJson(`${base}/compare/${fork.owner}:${fork.repo}...${upstream.owner}:${upstream.repo}`, cfg.requestTimeoutMs)
    const commits = Array.isArray(compare.commits) ? compare.commits : []
    const latest = commits.at(-1) || {}
    return {
      name: project.name || project.upstream,
      fork: project.fork,
      upstream: project.upstream,
      status: compare.status,
      aheadBy: Number(compare.ahead_by || 0),
      behindBy: Number(compare.behind_by || 0),
      commits: commits.slice(-10).map(item => ({ sha: item.sha, message: String(item.commit?.message || "").split("\n")[0], url: item.html_url })),
      latestSha: latest.sha || null,
      checkedAt: new Date().toISOString()
    }
  }
  async checkAll({ notify = true } = {}) {
    if (this.running) return { skipped: true, reason: "已有检查正在运行" }
    this.running = true
    const cfg = this.config()
    const state = readJson(STATE_FILE, { projects: {} })
    const results = []
    try {
      for (const project of cfg.projects || []) {
        let result
        let lastError
        for (let attempt = 0; attempt <= Math.max(0, Number(cfg.retryCount) || 0); attempt++) {
          try { result = await this.checkProject(project, cfg); break } catch (error) { lastError = error; if (attempt < cfg.retryCount) await delay(1500 * (attempt + 1)) }
        }
        if (!result) {
          result = { name: project.name || project.upstream, status: "error", error: lastError?.message || "未知错误", checkedAt: new Date().toISOString() }
          this.logger.error?.(`[ForkUpdateMonitor] ${result.name}: ${result.error}`)
        } else {
          const previous = state.projects[result.name]
          // 以“已成功通知的最新提交”作为去重基准：通知失败时下个周期会重试。
          result.hasUpdate = result.behindBy > 0 && Boolean(result.latestSha) && result.latestSha !== previous?.lastNotifiedSha
          state.projects[result.name] = { ...result, lastNotifiedSha: previous?.lastNotifiedSha || null }
        }
        results.push(result)
      }
      state.lastCheckAt = new Date().toISOString()
      writeJson(STATE_FILE, state)
      if (notify) {
        await this.notify(results, cfg.masterQQ)
        // 只有 QQ 消息发送成功后才确认，保证失败时不会丢通知。
        for (const item of results.filter(item => item.hasUpdate)) {
          if (state.projects[item.name]) state.projects[item.name].lastNotifiedSha = item.latestSha
        }
        writeJson(STATE_FILE, state)
      }
      return results
    } finally { this.running = false }
  }
  async notify(results, masterQQ) {
    if (!masterQQ) return
    const updates = results.filter(item => item.hasUpdate)
    const failures = results.filter(item => item.status === "error")
    if (!updates.length && !failures.length) return
    const lines = ["[Fork 上游更新监测]"]
    for (const item of updates) {
      lines.push(`\n${item.name}：上游领先 ${item.behindBy} 个提交`)
      for (const commit of item.commits.slice(-5)) lines.push(`- ${commit.message} (${commit.sha?.slice(0, 8)})\n  ${commit.url || ""}`)
    }
    for (const item of failures) lines.push(`\n${item.name}：检查失败\n原因：${item.error}`)
    await this.sendMaster(masterQQ, lines.join("\n"))
  }
  schedule() {
    const cfg = this.config()
    if (!cfg.enabled) return
    if (this.timer) clearTimeout(this.timer)
    const now = new Date()
    const next = new Date(now)
    next.setMinutes(0, 0, 0)
    next.setHours(next.getHours() + 1)
    const offset = Math.floor(Math.random() * 3600000)
    const wait = Math.max(1000, next.getTime() - now.getTime() + offset)
    this.timer = setTimeout(async () => {
      try {
        await this.checkAll()
      } catch (error) {
        // 通知接口或异常配置不能中断后续的每小时调度。
        this.logger.error?.(`[ForkUpdateMonitor] 检查任务异常：${error.message}`)
      } finally {
        this.schedule()
      }
    }, wait)
    this.logger.info?.(`[ForkUpdateMonitor] 下次检查将在约 ${Math.round(wait / 60000)} 分钟后执行`)
  }
  stop() { if (this.timer) clearTimeout(this.timer); this.timer = null }
}

export { CONFIG_FILE, STATE_FILE }
