import { ForkUpdateMonitor } from "./apps/monitor.js"

export class ForkUpdateMonitorPlugin extends plugin {
  constructor() {
    super({ name: "Fork 上游更新监测", dsc: "每小时随机检查 fork 项目的上游更新", event: "message", priority: -100, rule: [
      { reg: "^#?(上游更新检查|fork更新检查)$", fnc: "manualCheck" },
      { reg: "^#?(上游更新状态|fork更新状态)$", fnc: "showStatus" }
    ] })
    this.monitor = new ForkUpdateMonitor({ logger: global.logger || console, sendMaster: (qq, text) => this.sendMaster(qq, text) })
    if (!global.__forkUpdateMonitorStarted) { global.__forkUpdateMonitorStarted = true; this.monitor.schedule() }
  }
  async sendMaster(qq, text) {
    if (global.Bot?.pickUser) return global.Bot.pickUser(String(qq)).sendMsg(text)
    if (global.Bot?.sendFriendMsg) return global.Bot.sendFriendMsg(String(qq), text)
    throw new Error("当前 Yunzai 未提供 Bot 私聊发送接口")
  }
  async manualCheck(e) { if (!e.isMaster) return false; await e.reply("开始检查 fork 项目上游状态，失败时会自动重试两次。", true); const result = await this.monitor.checkAll({ notify: false }); return e.reply(this.format(result), true) }
  async showStatus(e) { if (!e.isMaster) return false; const state = this.monitor.config(); return e.reply(`监测状态：${state.enabled ? "开启" : "关闭"}\n项目数：${state.projects?.length || 0}\n检查周期：每小时随机时间`, true) }
  format(result) { return result.map(item => item.status === "error" ? `${item.name}：失败（${item.error}）` : `${item.name}：${item.hasUpdate ? `有更新，上游领先 ${item.behindBy} 个提交` : "无更新"}`).join("\n") }
}
