# Yunzai Fork 上游更新监测

面向 TRSS/Yunzai 的轻量插件，定时检查 fork 仓库的上游项目是否有新提交，并将更新摘要发送给主人 QQ。

## 功能

- 每小时随机时间检查一次，避免同时请求。
- 单个仓库失败自动重试两次，并报告具体失败原因。
- 多仓库同时更新时合并成一条 QQ 消息。
- 每个上游提交只通知一次；出现新提交后再次通知。
- QQ 发送失败不会确认状态，下个周期自动重试。
- 串行检查，避免并发请求和重复定时器。

## 安装

将目录复制到：

```text
Yunzai/plugins/yunzai-fork-update-monitor
```

Yunzai 重启后自动加载 `index.js`。插件只使用 Node.js 内置模块和 `fetch`，无需额外 npm 依赖。

## 配置

编辑 `config/projects.json`：

```json
{
  "masterQQ": "123456789",
  "enabled": true,
  "retryCount": 2,
  "requestTimeoutMs": 15000,
  "projects": [
    {
      "name": "Lotus-ReFactor",
      "fork": "STC214/Lotus-ReFactor",
      "upstream": "MOPELotus/Lotus-ReFactor"
    }
  ]
}
```

| 字段 | 说明 |
| --- | --- |
| `masterQQ` | 接收通知的主人 QQ，必须填写。 |
| `enabled` | 是否启用自动监测。 |
| `retryCount` | 失败重试次数，默认 `2`，最多请求 3 次。 |
| `requestTimeoutMs` | 单次请求超时毫秒数。 |
| `projects` | 要监测的项目列表。 |
| `fork` / `upstream` | 使用 `组织/仓库` 格式。 |

## 指令

主人可使用：

```text
#上游更新检查
```

立即检查一次并返回结果，不改变自动通知去重状态。

```text
#上游更新状态
```

查看监测开关、项目数量和检查周期。

## 通知与去重

运行状态保存在 `data/state.json`。插件记录每个仓库最近一次成功通知的 `lastNotifiedSha`：同一提交不会重复推送，上游出现新提交才会再次通知。多个仓库同时更新时合并成一条消息；失败仓库单独列出 HTTP 状态、超时或网络异常原因。

## 调度与故障恢复

插件启动后安排下一小时内的随机时间执行检查。检查结束后才安排下一周期；即使检查或消息发送抛出异常，也会继续安排后续任务。

常见问题：

- 没有消息：检查 `masterQQ` 和机器人私聊权限。
- HTTP 401/403：检查 GitHub API 认证或请求频率限制。
- 请求超时：检查 Docker 网络、DNS，并增大 `requestTimeoutMs`。
- 仓库格式错误：确认不是网页 URL，而是 `组织/仓库`。

## 开发检查

```bash
node --check index.js
node --check apps/monitor.js
node --test test/monitor.test.mjs
```

## 目录结构

```text
yunzai-fork-update-monitor/
├─ .codex-plugin/plugin.json
├─ apps/monitor.js
├─ config/projects.json
├─ data/                 # 运行时状态，不提交
├─ test/monitor.test.mjs
├─ index.js
├─ package.json
└─ README.md
```

## 许可证

MIT
