# dsh-codeidx v0.3.2

发布日期：2026-12-19

在插件设置页加入嵌入模型一键下载与自动换源，并明确不再支持 DSH 0.2.0 基线。

## 兼容性

- 插件版本升至 **0.3.2**；`engines.dsh` 为 `^0.3.0-rc.4`，覆盖 DeepSeek Harness 0.3.0 系列。
- **不再支持 DSH 0.2.0 基线**（0.2.x 亦不再支持）；请先升级到 DSH 0.3.0 系列再安装本插件。
- 引擎仍为上游 codeidx **v0.2.3**，本次无引擎二进制行为变更；Node.js 仍要求 `>=22`。

## 嵌入模型一键下载

- 插件页 `dsh-codeidx` 行的配置页新增「嵌入模型」卡片：显示模型是否就位、当前来源与缓存目录。
- 新增「一键下载 / 重新下载」按钮；默认先尝试魔搭 ModelScope，失败自动切换到 HuggingFace，任一来源成功即完成。
- 可在「下载源」下拉框手动选择 自动 / 魔搭 / HuggingFace；手动指定的来源优先，失败仍自动回退到另一个镜像。
- 下载时显示当前来源、文件与字节进度；全部文件写完后才更新 `refs/main`，半截下载不会被误判为已安装。
- 模型检测与下载逻辑抽到 `lib/model.js`，Host API 与 `scripts/fetch-model.cjs` 共用；命令行新增 `--source auto`（默认），`--source modelscope|huggingface` 作为首选源。
- Host API 新增 `GET /dsh-codeidx/api/model/download?source=auto|modelscope|huggingface[&force=1]`；`/api/status` 附带 `download` 下载进度，继续沿用宿主 `auth: "required"` 鉴权。

## 星图目录环交互

- 目录占比环的切片与左上角图例支持鼠标悬停/点击选中目录，再点一次、按 Esc 或点击空白处取消；选中后星图高亮该目录下的文件与符号，检查器显示目录摘要。
- 选中/悬停的扇区会向内、向外径向增厚生长，细小密集扇区也更容易看清与点中。
- 数据密度过高时目录环自动向内收缩，把径向空间让给行星轨道，减少局部拥挤。

## 自 v0.2.1 起一并包含的 0.3.0 变更

- 适配 DSH 0.3.0 系列：路由鉴权交给宿主 WebServer（`auth: "required"`），移除 `connection.requestRejection`；浏览器端读取 Host 同步的 volatile 配置。
- 索引面板星图重构为极坐标统计图：目录占比圆环、百分比刻度、图例与多轨道均匀分布等。

## 验证

- `node scripts/check-manifest.cjs`
- `node scripts/check-model.cjs`（含一键下载自动换源、手动源优先、全源失败与非法源回归）
- `node scripts/check-graph.cjs`
- `node scripts/check-render.cjs`（含目录环交互、径向生长与高密度收缩回归）
- `node scripts/verify.mjs`

以上自检通过。当前环境未做真实浏览器截图验证。

## 说明

- npm 主包仍不含模型；从 npm 安装后可在插件设置页一键下载，或运行 `node scripts/fetch-model.cjs`。
- 模型来源：魔搭 <https://modelscope.cn/models/Xenova/bge-small-zh-v1.5>、HuggingFace <https://huggingface.co/Xenova/bge-small-zh-v1.5>。
- 更新后如设置页仍显示旧内容，请刷新页面；Release 包解压后运行 `scripts/attach-profile.ps1`，或在插件页安装/启用本地目录。
