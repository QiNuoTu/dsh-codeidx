# dsh-codeidx v0.4.0

Released: 2026-12-29

Migrates the plugin to the DSH 0.4.0 baseline and drops compatibility with DSH 0.3.0 and earlier.

## Compatibility

- Plugin version is now **0.4.0**; `engines.dsh` is `^0.4.0-rc.1`, covering the DeepSeek Harness 0.4.0 series (including 0.4.0-rc.1 and 0.4.0).
- **The DSH 0.3.0 and earlier baselines are no longer supported** (neither 0.3.x nor 0.2.x); upgrade to the DSH 0.4.0 series before installing this plugin.
- The engine remains upstream codeidx **v0.2.3**; there is no engine binary behavior change in this release. Node.js `>=22` is still required.

## DSH 0.4.0 adaptation

- Followed the DSH 0.4.0 upgrade guide for workspace directory lookup: `Workspace.path` and `Workspace.status()` were removed, so the plugin now reads the workspace's default environment main directory through `ctx.workspaceRegistry.environments.mainDirectory(workspace.defaultEnvironmentId)`.
- The `workspace` field of `/dsh-codeidx/api/status` reports that main directory; headless/SDK environments without a workspace registry fall back to the process working directory.
- Checked the plugin surfaces against DSH 0.4.0: WebServer routes still declare `auth: "required"` and rely on host-managed authentication; MCP registration (`mcpManager.register/restart/list`), the `session/event` ledger subscription, and client slots (`plugins.row.config`, `conversation.session.header.actions`, `conversation.view`) keep their 0.4 contracts.
- Surfaces changed or removed by this release's guides that the plugin does not use (agentLoop, timer, session search, Conversation scroll marks and transcript width variables, Workspace Files RPC, LLM type map declarations, etc.) need no migration.
- Removed compatibility notes and test assertions for older baselines; the plugin now loads only on the DSH 0.4.0 baseline.

## Verification

- `node --check` on `lib/*.js`, `scripts/*.cjs`, and `scripts/*.mjs`
- `node scripts/check-manifest.cjs`
- `node scripts/check-graph.cjs`
- `node scripts/check-render.cjs`
- `node scripts/check-model.cjs`
- `node scripts/verify.mjs`

All self-checks pass. Real-browser screenshot verification was not performed in this environment.

## Notes

- The npm main package still does not ship the model; after an npm install, download it from the plugin settings page or run `node scripts/fetch-model.cjs`.
- Model sources: ModelScope <https://modelscope.cn/models/Xenova/bge-small-zh-v1.5> and HuggingFace <https://huggingface.co/Xenova/bge-small-zh-v1.5>.
- Refresh the page if the settings page still shows old content after updating. For a Release zip, run `scripts/attach-profile.ps1` after extracting, or install/enable the local directory on the Plugins page.
