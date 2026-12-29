# Changelog

## 0.4.1 — 2026-12-29

- 新增 Linux arm64 平台：npm 子包 `@thatgfsj/dsh-codeidx-linux-arm64`、Release 资产 `dsh-codeidx-0.4.1-linux-arm64.zip`；主包 `optionalDependencies`、`scripts/npm-stage.mjs`、`scripts/package-release.cjs`、`scripts/verify.mjs` 平台清单同步更新。
- Release 与 CI 增加 GitHub 托管 `ubuntu-24.04-arm` runner：原生编译引擎并跑强制真实向量冒烟（`STRICT_SMOKE_PASS`），Linux glibc 基线检查同步覆盖 arm64。
- 文档补充 ARM64 Linux 与 Android 说明：原生 Android（Termux）因 DSH 的 `node-addon-require-builtin` 尚无 Android 预编译绑定而暂不可用；Android 手机请使用 proot-distro 等 arm64 glibc Linux 环境。
- 引擎仍为上游 codeidx v0.2.3，插件功能无变化。

## 0.4.0 — 2026-12-29

- 插件版本升至 **0.4.0**；`engines.dsh` 改为 `^0.4.0-rc.1`（DSH 0.4.0 系列），**不再支持 DSH 0.3.0 及更早基线**。
- 按 DSH 0.4.0 升级指南迁移工作区目录读取：`Workspace.path` 已移除，改为通过 `ctx.workspaceRegistry.environments.mainDirectory(workspace.defaultEnvironmentId)` 读取默认环境主目录；`/api/status` 的 `workspace` 返回该目录，没有工作区注册表时退回进程目录。
- 核对并保留 DSH 0.4.0 下的宿主鉴权（WebServer 路由 `auth: "required"`）、MCP 注册（`mcpManager.register/restart/list`）、`session/event` 台账与客户端槽位（`plugins.row.config`、`conversation.session.header.actions`、`conversation.view`）契约；清理旧的 0.3 基线兼容说明与测试断言。
- CI 将 macOS 检查与构建 runner 固定为 `macos-15`（arm64），避免 `macos-latest` 迁移到 macOS 26 后因 arm64 容量不足一直排队；Release 的静态检查矩阵只保留 windows / ubuntu，macOS 打包 Job 自己运行 `verify.mjs` 与强制冒烟。
- 文档同步：README / README.en、`docs/DEVELOPMENT.md`、`RELEASE.md` 以及新增 `docs/RELEASE-0.4.0.md` / `.en.md` 发布说明。
- 引擎仍为上游 codeidx v0.2.3，本次无引擎二进制行为变更。

## 0.3.2 — 2026-12-19

- 插件版本升至 **0.3.2**；`engines.dsh` 保持 `^0.3.0-rc.4`，**不再支持 DSH 0.2.0 基线**（请使用 DSH 0.3.0 系列）。
- 插件设置页新增嵌入模型一键下载：显示模型是否就位、当前来源与缓存目录；支持自动 / 魔搭 / HuggingFace 下载源。
- 默认按魔搭 ModelScope → HuggingFace 顺序尝试，任一来源失败自动换源；手动选择的来源优先，失败仍回退另一个镜像。
- 下载过程显示当前来源、文件与字节进度；所有文件完成后才写 `refs/main`，半截下载不会误判为已安装；模型状态检查要求非空文件。
- 新增共享模块 `lib/model.js`，Host API 与 `scripts/fetch-model.cjs` 共用下载/检测逻辑；命令行新增 `--source auto` 默认自动换源。
- Host API 新增 `GET /dsh-codeidx/api/model/download?source=auto|modelscope|huggingface[&force=1]`，`/api/status` 返回 `download` 进度；路由继续使用宿主 `auth: "required"` 鉴权。
- 扩充 `scripts/check-model.cjs` 回归：自动换源、手动源优先、全源失败与非法源；同步更新 `scripts/verify.mjs`、`scripts/check-render.cjs` 与插件设置页样式。
- 星图目录占比环支持鼠标悬停/点击选中目录，选中扇区向内/向外径向生长并高亮该目录实体，右侧检查器显示目录摘要；左上角目录图例可点击切换；数据密集时目录环自动向内收缩让出轨道径向空间，避免局部拥挤。
- 本版一并包含 0.3.0 的 DSH 0.3 系列适配、宿主统一鉴权与星图重构；引擎仍为上游 codeidx v0.2.3，本次无引擎二进制行为变更。
- 文档同步：README / README.en、`docs/DEVELOPMENT.md`、`RELEASE.md` 以及 `docs/RELEASE-0.3.2.md` / `.en.md`。

## 0.3.0 — 2026-12-19

- 插件版本升至 **0.3.0**，声明对齐 DSH 0.3.0 系列：`engines.dsh` 改为 `^0.3.0-rc.4`。
- 移除已废弃的 `connection.requestRejection` 手写鉴权；所有 HTTP 路由显式声明 `auth: "required"`，交由 DSH 0.3 WebServer 统一校验；`webserver/index-inject` 监听改为 global。
- 浏览器端 `apply(ctx, config)` 读取 Host 同步的 volatile 配置（同步配置不可用时回退注入值）。
- 索引面板星图重构为极坐标统计图：目录占比圆环、百分比刻度、同心网格与径向刻度；左上角新增目录占比图例并扩展目录色板。
- 文件与符号按数量分配多条同心轨道，沿整圈均匀等分并按轨道错开相位，行星不再挤在一条环上；标签按边界夹紧截断，悬停仅标注当前实体。
- 修复平移后松开鼠标误触选中/清空焦点、小尺寸面板图例与提示重叠、高密度场景命中区相交等问题。
- 新增 `docs/RELEASE-0.3.0.md` 与 `docs/RELEASE-0.3.0.en.md` 发布说明；Release 工作流优先读取中文版 `docs/RELEASE-<版本>.md` 作为 GitHub Release 正文。
- 引擎仍为上游 codeidx v0.2.3，本次无引擎二进制行为变更。

## 0.2.1 — 2026-12-13

- 同步上游 codeidx engine v0.2.3，保留 DSH 的静态 ONNX Runtime 链接、包内 `HF_HOME` 模型、插件 API 和三平台发行定制。
- 新增 Godot 4 GDScript（`.gd`）静态索引：outline、keyword/vector/hybrid search、read_symbol，以及保守的同脚本静态调用链。未配置 Godot LSP 时明确报告未配置。
- 修复挂载取消与立即重挂竞态，取消会唤醒等待者并阻止旧代结果覆盖新代。
- 手动同步逐文件校验 BLAKE3，仅解析新增/内容改变文件；回执新增读取、哈希、解析、写入工作量计数，失败保留旧索引。
- 首次建库改为事务内批量写入并统一解边，增量更新仍保持单文件事务和向量缓存复用。
- MCP stdio 在挂载等待时可处理同连接状态查询与取消；保持单 stdout 写者、按请求 ID 匹配，并限制并发等待数量。
- DSH 观测面板识别 `.gd` 路径，区分失败文件与成功增量，并显示同步工作量计数。
- 增强三平台 CI、MCP 同步/并发挂载黑盒及面板验收。

### 保留的限制

- GDScript 暂不解析跨脚本继承、`.tscn`、`.tres` 或 Godot 动态调用；Godot 内置 TCP LSP 不在本次范围。
- Linux x64 原生包仍需要 glibc ≥ 2.39；Intel Mac 暂无预编译发行包（跟踪上游议题 #4）。
- npm 分发包不含嵌入模型；从 npm 安装后需按 README 下载模型，缺失时关键词检索仍可用。
