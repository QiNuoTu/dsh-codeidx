# dsh-codeidx v0.3.0

Released: 2026-12-19

Aligns with the DeepSeek Harness 0.3.0 series and redesigns the Index panel star map.

## Compatibility and host adaptation

- Plugin version is now **0.3.0**; `engines.dsh` is `^0.3.0-rc.4`, covering the DSH 0.3.0 series and no longer claiming 0.2.x.
- Removed the deprecated manual `connection.requestRejection` guard; plugin HTTP routes declare `auth: "required"` and rely on the DSH 0.3 WebServer authentication boundary.
- The `webserver/index-inject` listener now uses `{ global: true }`.
- The browser `apply(ctx, config)` reads volatile configuration synced by the Host and falls back to the injected value when unavailable.

## Index panel: star map

- The ring is now a polar statistical chart: directory shares are drawn as a proportion ring with percentage ticks, concentric gridlines, and radial ticks.
- Added a directory-share legend in the top-left corner and expanded the directory palette to 12 colors.
- Files and symbols are distributed across multiple concentric orbits, evenly divided around each full circle and phase-offset between orbits so planets no longer crowd together.
- Labels are clamped and truncated to the canvas bounds; only the currently hovered entity is labeled.
- Fixed drag-release accidentally selecting/clearing focus, legend/tip overlap on small panels, and intersecting hit areas in high-density scenes.

## Verification

- `node scripts/check-manifest.cjs`
- `node scripts/verify.mjs`
- `node scripts/check-graph.cjs`
- `node scripts/check-render.cjs`

All self-checks pass; real-browser screenshot verification was not performed in this environment.

## Notes

- The engine remains upstream codeidx v0.2.3; there is no engine binary behavior change in this release.
- Refresh the page if the old panel is still visible after install/update. For a Release zip, run `scripts/attach-profile.ps1` after extracting, or install/enable the local directory on the Plugins page.
