# ASSET_002 — Mega-RV Front Windshield Assembly (standalone Three.js + TypeScript)

Isolated modelling lab. It does **not** touch the game's custom WebGL renderer (`client/render/*`).
Status lives in `manifest/ASSET_002.manifest.json` and `supervisor/` (approval is decided only by the independent supervisor).

## Workflow
Independent development → independent standalone acceptance (this folder) → **later** final assembly acceptance (Phase 2, pending ASSET_001).
Phase 1 is scored against a **provisional** `OpeningSpec` (`src/spec.ts`). No real-shell fit has been verified.

## Commands
```
npm install
npm run build      # viewer bundle -> dist/
npm test           # browser+node tests (WebGL via headless Chromium) -> reports/test_report.json
node shots.mjs N   # 20 required screenshots (+ extras) -> renders/round_N/ (refuses to overwrite)
node tools/make_manifest.mjs
```
Viewer: serve `dist/` (e.g. `npx esbuild --servedir=dist`) and open `index.html` (buttons: standalone / install proxy / FPV, desktop/mobile, day/night, dirt, damage, wire, gray, UV, anchors, colliders, LOD, LOD compare; HUD shows triangles + draw calls).

## Layout
`src/` model (spec, geometry, textures, materials, mounts, validate, index = public API) · `viewer/` preview + test-only proxy shell · `tests/` · `tools/` · `supervisor/` (locked baseline + reports, supervisor-owned) · `renders/round_N/` evidence · `docs/INSTALL_INTERFACE.md`.

## Public API (src/index.ts)
createMegaRVWindshield, createWindshieldGeometry, createWindshieldSeals, createWindshieldFrames, createWindshieldMaterials, createWindshieldTextures, createWindshieldMountPoints, createWindshieldLOD, setWindshieldDirtLevel, setWindshieldDamageState, setWindshieldQualityLevel, validateWindshieldFit / Geometry / Visibility, disposeMegaRVWindshield, plus setWindshieldLOD, getWindshieldTriangles, geometryHash.

## Known environment note
In the SwiftShader sandbox even a stock three.js transmission mesh raises `GL_INVALID_FRAMEBUFFER_OPERATION` on the first frame when `scene.environment` is null. The desktop glass is designed for a scene with an environment map; tests/viewer always set one.
