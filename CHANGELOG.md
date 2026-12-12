# Changelog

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
