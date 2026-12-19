# dsh-codeidx v0.4.0

Released: 2026-12-19

Adds one-click embedding-model download with automatic source fallback to the plugin settings page, and explicitly drops the DSH 0.2.0 baseline.

## Compatibility

- Plugin version is now **0.4.0**; `engines.dsh` is `^0.3.0-rc.4`, covering the DeepSeek Harness 0.3.0 series.
- **The DSH 0.2.0 baseline is no longer supported** (0.2.x is no longer supported either); upgrade to the DSH 0.3.0 series before installing this plugin.
- The engine remains upstream codeidx **v0.2.3**; there is no engine binary behavior change in this release. Node.js `>=22` is still required.

## Embedding model one-click download

- The config page for the `dsh-codeidx` row in the Plugins page now has an **Embedding model** card showing whether the model is installed, the current source, and the cache directory.
- A **Download / Re-download** button tries ModelScope first and automatically falls back to HuggingFace on failure; success from either source completes the download.
- A download-source selector offers Auto / ModelScope / HuggingFace; a manually chosen source is tried first and still falls back to the other mirror on failure.
- Progress shows the current source, file, and byte counts; `refs/main` is updated only after all files are complete, so a partial download is never treated as installed.
- Model detection and download logic now live in `lib/model.js`, shared by the Host API and `scripts/fetch-model.cjs`; the CLI gains `--source auto` (default), with `--source modelscope|huggingface` as the preferred source.
- New Host API `GET /dsh-codeidx/api/model/download?source=auto|modelscope|huggingface[&force=1]`; `/api/status` reports `download` progress, and routes keep using host-managed `auth: "required"`.

## Star map directory ring interaction

- Directory slices and the top-left legend can be selected with the mouse; click again, press Esc, or click empty space to clear. Selection highlights that directory's files and symbols and shows a directory summary in the inspector.
- Selected or hovered slices grow radially inward and outward, making small, dense slices easier to see and hit.
- When data is dense the directory ring shrinks inward to free radial space for the orbits and reduce local crowding.

## 0.3.0 changes included since v0.2.1

- Aligns with the DSH 0.3.0 series: plugin HTTP routes rely on the host WebServer (`auth: "required"`) and the deprecated `connection.requestRejection` guard is removed; the browser half reads volatile configuration synced by the Host.
- The Index panel star map is now a polar statistical chart with a directory-share ring, percentage ticks, a legend, and multiple concentric orbits.

## Verification

- `node scripts/check-manifest.cjs`
- `node scripts/check-model.cjs` (installed/missing/partial detection plus automatic fallback, preferred source, all-source failure, and invalid source)
- `node scripts/check-graph.cjs`
- `node scripts/check-render.cjs` (directory ring interaction, radial growth, and dense-layout shrink)
- `node scripts/verify.mjs`

All self-checks pass. Real-browser screenshot verification was not performed in this environment.

## Notes

- The npm main package still does not ship the model; after an npm install, download it from the plugin settings page or run `node scripts/fetch-model.cjs`.
- Model sources: ModelScope <https://modelscope.cn/models/Xenova/bge-small-zh-v1.5> and HuggingFace <https://huggingface.co/Xenova/bge-small-zh-v1.5>.
- Refresh the page if the settings page still shows old content after updating. For a Release zip, run `scripts/attach-profile.ps1` after extracting, or install/enable the local directory on the Plugins page.
