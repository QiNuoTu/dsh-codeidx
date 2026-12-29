# dsh-codeidx v0.4.0

发布日期：2026-12-29

将插件迁移到 DSH 0.4.0 基线，不再兼容 DSH 0.3.0 及更早版本。

## 兼容性

- 插件版本升至 **0.4.0**；`engines.dsh` 为 `^0.4.0-rc.1`，覆盖 DeepSeek Harness 0.4.0 系列（含 0.4.0-rc.1 与 0.4.0）。
- **不再支持 DSH 0.3.0 及更早基线**（0.3.x 与 0.2.x 均不再支持）；请先升级到 DSH 0.4.0 系列再安装本插件。
- 引擎仍为上游 codeidx **v0.2.3**，本次无引擎二进制行为变更；Node.js 仍要求 `>=22`。

## DSH 0.4.0 适配

- 按 DSH 0.4.0 升级指南迁移工作区目录读取：`Workspace.path` 与 `Workspace.status()` 已移除，插件改为通过 `ctx.workspaceRegistry.environments.mainDirectory(workspace.defaultEnvironmentId)` 读取工作区默认环境的主目录。
- `/dsh-codeidx/api/status` 的 `workspace` 字段返回该主目录；没有工作区注册表的 headless/SDK 环境退回进程当前目录。
- 核对 DSH 0.4.0 下的插件表面：WebServer 路由继续显式声明 `auth: "required"` 并交由宿主统一鉴权；MCP 注册（`mcpManager.register/restart/list`）、`session/event` 台账订阅与客户端槽位（`plugins.row.config`、`conversation.session.header.actions`、`conversation.view`）均保持 0.4 契约。
- 未涉及本版升级指南中变更或移除的其他表面（agentLoop、timer、会话搜索、Conversation 滚动标记与正文宽度变量、Workspace Files RPC、LLM 类型映射等），无需迁移。
- 清理旧基线兼容说明与测试断言，插件只按 DSH 0.4.0 基线加载。

## 自检

- `node --check`：`lib/*.js`、`scripts/*.cjs`、`scripts/*.mjs`
- `node scripts/check-manifest.cjs`
- `node scripts/check-graph.cjs`
- `node scripts/check-render.cjs`
- `node scripts/check-model.cjs`
- `node scripts/verify.mjs`

以上自检通过。当前环境未做真实浏览器截图验证。

## 说明

- npm 主包仍不含模型；从 npm 安装后可在插件设置页一键下载，或运行 `node scripts/fetch-model.cjs`。
- 模型来源：魔搭 <https://modelscope.cn/models/Xenova/bge-small-zh-v1.5>、HuggingFace <https://huggingface.co/Xenova/bge-small-zh-v1.5>。
- 更新后如设置页仍显示旧内容，请刷新页面；Release 包解压后运行 `scripts/attach-profile.ps1`，或在插件页安装/启用本地目录。
