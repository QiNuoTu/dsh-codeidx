# dsh-codeidx v0.3.0

发布日期：2026-12-19

适配 DeepSeek Harness 0.3.0 系列，并重构索引面板的星图板块。

## 兼容性与宿主适配

- 插件版本升至 **0.3.0**，`engines.dsh` 升级为 `^0.3.0-rc.4`，覆盖 DSH 0.3.0 系列；不再支持 0.2.x。
- 移除已废弃的 `connection.requestRejection` 手写鉴权；插件 HTTP 路由显式声明 `auth: "required"`，由 DSH 0.3 WebServer 统一校验。
- `webserver/index-inject` 监听使用 `{ global: true }`。
- 浏览器端 `apply(ctx, config)` 读取 Host 同步的 volatile 配置，同步配置不可用时回退注入值。

## 索引面板：星图

- 星环整体改为极坐标统计图：目录按文件数占比绘制占比圆环、百分比刻度、同心网格与径向刻度。
- 左上角新增目录占比图例，目录色板扩展到 12 色。
- 文件与符号按数量分配多条同心轨道，沿整圈均匀等分并按轨道错开相位，避免行星挤在一起。
- 标签按画布边界夹紧并截断，悬停时仅标注当前实体。
- 修复平移后松开鼠标误触选中或清空焦点、小尺寸面板图例与提示重叠、高密度场景命中区相交等问题。

## 验证

- `node scripts/check-manifest.cjs`
- `node scripts/verify.mjs`
- `node scripts/check-graph.cjs`
- `node scripts/check-render.cjs`

以上自检通过；当前环境未做真实浏览器截图验证。

## 说明

- 引擎仍为上游 codeidx v0.2.3，本次无引擎二进制行为变更。
- 安装或更新后如页面仍显示旧面板，请刷新页面；Release 包解压后运行 `scripts/attach-profile.ps1`，或在插件页安装/启用本地目录。
