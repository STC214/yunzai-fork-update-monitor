import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import { ForkUpdateMonitor, STATE_FILE } from "../apps/monitor.js"

test("same upstream commit is notified once and new commit is notified again", async () => {
  const originalFetch = global.fetch
  const originalState = fs.existsSync(STATE_FILE) ? fs.readFileSync(STATE_FILE) : null
  let sha = "a".repeat(40)
  const sent = []
  global.fetch = async () => ({ ok: true, text: async () => JSON.stringify({ status: "ahead", ahead_by: 1, behind_by: 1, commits: [{ sha, html_url: "https://example.test/commit", commit: { message: "update" } }] }) })
  const monitor = new ForkUpdateMonitor({ sendMaster: async (_qq, text) => sent.push(text) })
  monitor.config = () => ({ retryCount: 2, requestTimeoutMs: 1000, masterQQ: "1", projects: [{ name: "demo", fork: "a/b", upstream: "c/d" }] })
  await monitor.checkAll()
  await monitor.checkAll()
  sha = "b".repeat(40)
  await monitor.checkAll()
  assert.equal(sent.length, 2)
  global.fetch = originalFetch
  if (originalState) fs.writeFileSync(STATE_FILE, originalState)
  else fs.rmSync(STATE_FILE, { force: true })
})

test("failed requests are retried twice and expose the final reason", async () => {
  const originalFetch = global.fetch
  const originalState = fs.existsSync(STATE_FILE) ? fs.readFileSync(STATE_FILE) : null
  let attempts = 0
  global.fetch = async () => { attempts++; throw new Error("network down") }
  const monitor = new ForkUpdateMonitor({ sendMaster: async () => {} })
  monitor.config = () => ({ retryCount: 2, requestTimeoutMs: 1000, masterQQ: "", projects: [{ name: "demo", fork: "a/b", upstream: "c/d" }] })
  const result = await monitor.checkAll({ notify: false })
  assert.equal(attempts, 3)
  assert.match(result[0].error, /network down/)
  global.fetch = originalFetch
  if (originalState) fs.writeFileSync(STATE_FILE, originalState)
  else fs.rmSync(STATE_FILE, { force: true })
})
