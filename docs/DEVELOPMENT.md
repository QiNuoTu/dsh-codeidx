# 开发说明

本文收录构建细节、已修的实现坑与接口鉴权说明。使用者先看 [README](../README.md)。

## 构建

- 引擎维护基线已同步上游 codeidx v0.2.3；发行构建继续保留本仓库 ONNX Runtime 静态链接和包内模型缓存定制。
- 发行构建在 CI 的四平台 runner 上完成（Windows x64、Linux x64、Linux arm64、macOS arm64；Linux arm64 用 GitHub 托管的 `ubuntu-24.04-arm`）：`cargo build --release --bin codeidx-mcp`。`fastembed` 用 `ort-download-binaries-rustls-tls`，ORT 随构建下载并**静态链接**进产物，所以发行包自包含，不需要附带 ONNX Runtime 共享库。
- 本机 VS 17.9 / MSVC 14.39 链接 pyke 预编译静态库会缺 `__std_max_*` 等符号，本机重建需升级到 VS 2022 工具链；否则直接用 Releases 里对应平台的引擎替换 `bin/`（先停掉正在运行的 MCP 子进程）。
- 换模型：改 `lib/model.js` 的 `MODEL_REPO` / `MODEL_FILES` / `MODEL_SOURCES`（Host API 与 `scripts/fetch-model.cjs` 共用），把结果放进 `models/`。
- Android：原生 Termux 暂不可用（DSH 启动依赖的 `node-addon-require-builtin` 没有 Android 预编译绑定）；Android 手机上的 proot-distro 等 arm64 glibc Linux 用户态（Ubuntu 24.04+）使用 `linux-arm64` 发行包。

## 增量同步

手动 `sync_project` 会读取并哈希所有索引范围内的源文件，仅解析新增或内容变化的文件。compact 回执中的 `files_read`、`files_hashed`、`files_parsed`、`files_written` 分别表示读取、哈希、解析和成功写入数量；读取或解析入库失败的路径出现在 `failed_files`，旧索引保留以供排查。面板将失败文件用红色 `!` 标识，与成功同步的橙色 `Δ` 区分。自动同步仍以文件系统事件和 mtime/size 为快筛，并对候选文件核对内容哈希。

## 自包含依赖

| 依赖 | 位置 | 注入方式 |
|---|---|---|
| 引擎 | `bin/codeidx-mcp.exe` | MCP 条目 `command` |
| ONNX Runtime | `bin/onnxruntime.dll` | 仅仓库里那份旧的动态加载引擎需要：子进程环境 `CODEIDX_ORT_DYLIB`。Releases 里的引擎静态链接，不需要 |
| 模型缓存 | `models/` | 子进程环境 `HF_HOME`（未设置时才注入） |

目录改名、换机器、重新 `link:` 都不需要重新下载；`scripts/verify.mjs` 核对这三项都在包里。

## HTTP 接口

| 接口 | 用途 |
|---|---|
| `GET /dsh-codeidx/api/activity?session=<id>` | 该会话的台账：`tool`、`argsRaw`、`startedAt`、`ms`、`ok`、`text`，附宿主计数器 |
| `GET /dsh-codeidx/api/stream?session=<id>` | SSE 推送，事件发生时下发 `op` 帧；断开时客户端退化为 4s 兜底轮询 |
| `GET /dsh-codeidx/api/status` | MCP 连接状态、工具数、引擎/模型路径、计数器、嵌入模型下载进度（`download`） |
| `GET /dsh-codeidx/api/model/download?source=auto\|modelscope\|huggingface[&force=1]` | 启动嵌入模型一键下载（后台任务）；来源失败自动换源，进度从 `/api/status` 的 `download` 读取 |
| `GET /dsh-codeidx/api/restart` | 重建 MCP 实例 |
| `GET /dsh-codeidx/api/config` | 当前生效开关（只读；写入口在插件页） |
| `GET /dsh-codeidx/asset/panel.css` | 面板样式表 |

这些路由显式声明 `auth: "required"`，由 DSH 0.4.0 WebServer 在进入 handler/resource 前完成 Host/Origin 检查与浏览器凭据校验；旧基线的 `connection.requestRejection` 兼容已移除，插件不再手写鉴权（DSH 0.3.0 及更早基线不再支持）。headless/SDK 等没有浏览器的部署没有 HTTP 入口。

嵌入模型检测与下载共用 `lib/model.js`：`modelStatusIn()` 要求 5 个文件均为非空文件；`downloadModel()` 按来源顺序尝试并自动回退，单个文件先写 `.part` 再原子改名，全部完成后才更新 `refs/main`。Host API 同一时刻只运行一个下载任务，避免重复点击并发下载；模型就位后下一次挂载即生效，无需重装插件。

## 台账数据来源

覆盖两类调用：

- 直接调用：`tool/call` + `tool/result`；
- 程序化工具调用（`run_code` 里的嵌套调用）：`tool/ptc-dispatch-start` + `tool/ptc-dispatch`（结果就在 dispatch 事件里）。

插件重载后第一次查询会从会话日志回填（`~/.dsh/sessions/*/session-<id>/session.v4.jsonl.zstd`，逐帧解压）。调用一发生就先出现「执行中…」，结果落地后补齐正文。

项目归属按会话时间轴判定：`mount`/`sync` 的 `path` 声明项目，其它调用先看触及文件是否落在某个项目根下，落不进去的归给当时挂载的项目。`search_code` 这类返回相对路径，只靠前缀匹配会把它们判丢。

## 十五个坑（都已修，改动前先看）

1. **bundle 没打开**。`dependencies` 里有 `dsh-codeidx` 不等于会加载：只有 `dsh.profile.bundles` 选中并 `enabled: true` 的 bundle 才会装配。没打开时宿主里既没有 loader 行，也没有 MCP 服务、API 路由和「索引」标签页，表现就是「整个插件是坏的」。
2. **`plugins.row.config` 的 key 必须是 `<包名>#<行 id>`**（这里是 `dsh-codeidx#dsh-codeidx`，行 id 取自 `cordis.patch.yml`）。写成 `codeidx#codeidx` 永远 dispatch 不到，配置页不会出现。
3. **`Config` 必须是宿主认的原生 schema**：带 `Symbol.for("schemastery")` 标记 + `type` + `meta`，且 `dict` 里每个字段节点都要有 `toJSON()`。宿主用 `isNativeConfigSchema()` 认标记，`dsh-settings` 的 `settings.describe` 会对每个字段先 `child.toJSON()` 再重建表单。缺标记 → 该行 `unsupported`；缺字段级 `toJSON()` → `settings/describe` 抛 `schema.toJSON is not a function`，桌面端开窗调这个 RPC，于是关掉 DSH 后再开就直接起不来。另外要实现 Standard Schema `~standard.validate`（cordis 激活时校验行配置）。
4. **`link:` 安装的插件不能静态 import 宿主的包**。插件物理位置在 profile 之外，Node 按真实路径往上解析找不到宿主自带的 `@deepseek-ai/*`，静态 import 会 `ERR_MODULE_NOT_FOUND`。所以 `Config` 是手写描述符，不依赖 schemastery。
5. **改完用冷启动验证**，不能只看运行期热更新。第 3 条的两个毛病只在 `settings/describe`（开窗/重载）或下次启动时暴露，热启用照样显示 `applied`。
6. **React 的 `onWheel` 是 passive 的**，里面 `preventDefault()` 无效：滚轮会一边缩放星图一边把外层容器滚走。必须自己 `addEventListener('wheel', fn, { passive: false })`，并给每个滚动容器加 `overscroll-behavior: contain`。
7. **滚动容器里不要叠两个 sticky 头**。切换器和时间线标题都 `position: sticky; top: 0` 时会互相压住。把固定块放到滚动容器外面：flex 列里「切换器（flex:none）」+「滚动区（flex:1; overflow:auto）」。
8. **换数据源要复位视角**。星图的平移/缩放存在组件状态里，切项目后沿用旧 `view` 就会没居中。用 `resetKey`（项目路径）触发 `setView({x:0,y:0,k:1})`，并清掉 `focus`/`hover`。
9. **`overflow: auto` 不等于能滚**。滚动容器必须是 flex 子项且 `flex: 1 1 0` + `min-height: 0`（或 grid 项 `min-height: 0`）。只写 `overflow: auto` 时高度等于内容高度，滚轮什么也不会发生。
10. **重叠的命中区 = hover 抖动**。并排元素各自挂 `mouseenter`+`mouseleave` 时指针停在交界处会交替触发。要么几何不重叠，要么把 hover 收进一个父组，组内用坐标算最近目标。
11. **筛选要用稳定的统计源**。被过滤的模型不能同时喂给筛选控件本身，否则控件内容会变、鼠标跑出命中区。控件读未过滤的模型，列表读过滤后的。
12. **悬停筛选和点击筛选是两件事**。悬停只改视觉（聚焦/淡出），点击才改数据源；饼图本身必须读未被筛选的那份模型。
13. **标识一处定义、处处派生**。插件标识只在 `lib/index.js` 的 `PLUGIN_ID` 声明一次，MCP 服务键、路由前缀、样式表路径、Cordis 行 id、客户端槽位 id、`localStorage` 键都从它派生。
14. **DSH 0.4.0 基线继续由宿主接管路由鉴权**。WebServer 路由默认 `auth: "required"`，本插件的四条路由都显式声明 `auth: "required"`，不要再手写请求校验。浏览器插件在 `apply(ctx, config)` 里读取 Host 同步的 volatile 配置，取不到时回退注入值。
15. **DSH 0.4.0 起工作区不再直接记目录**。`Workspace.path` / `Workspace.status()` 已移除；读取工作区目录要用 `ctx.workspaceRegistry.environments.mainDirectory(workspace.defaultEnvironmentId)`。本插件的 `/api/status` 的 `workspace` 字段按此读取默认环境主目录，没有工作区注册表时退回进程当前目录。

自检覆盖 2、3 条与 0.4 路由鉴权、工作区目录读取（`scripts/verify.mjs`）；1 是 profile 状态，用 `plugin_manager` 的 `list_plugins` / `set_bundle` 查看和修改。

## attach 脚本为什么存在

`link:` 形态下 `plugin_manager install_bundle` 可能在本机 pnpm 改 `package.json` 时撞 EPERM（运行中的 DSH 持有该文件），所以用 `scripts/attach-profile.ps1` 直接改。两个脚本都幂等、都先备份 `package.json`；装好后 `set_bundle` 照样能热启用。
