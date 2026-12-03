# Round 1 Supervisor Report - ASSET_002 (Phase 1 STANDALONE acceptance only)

- Commit reviewed: fa097d3 (model v0.1.0). Baseline: ACCEPTANCE_BASELINE.json v1.0.0 (LOCKED, unchanged).
- `npm test` re-run by supervisor: exit 0, 28/28 PASS, tris LOD0/1/2 = 1148/500/148, draw calls desktop 12 / mobile 7.
- All 20 required screenshots present (1920x1080 / 1024x1024 closeups) and all were read one by one.
- Provisional: OpeningSpec and the 5 ASSET_001 mount references are PROVISIONAL. Assembly acceptance (Phase 2, PI-01..PI-10) is PENDING and NOT scored.
- Scoring rule applied: Major = -50% of the mapped category, Minor = -20%. PASS requires 100/100 and zero open defects.

## VERDICT: REJECT. Score 58 / 100

| ID | Category | Max | Earned | Basis |
|---|---|---|---|---|
| S01 | 整體輪廓 | 15 | 0 | DEF-001, DEF-002 (Major), DEF-003 (Minor) |
| S02 | 尺寸與安裝精度 | 15 | 15 | fit/size/tilt/anchors verified independently (provisional spec) |
| S03 | 幾何曲面 | 15 | 7.5 | DEF-005 (Major) |
| S04 | 窗框密封條 | 10 | 8 | DEF-009 (Minor) |
| S05 | 玻璃材質 | 10 | 3 | DEF-004 (Major), DEF-007 (Minor) |
| S06 | 色彩貼圖 | 5 | 2.5 | DEF-006 (Major) |
| S07 | 多視角一致 | 10 | 6 | DEF-013, DEF-014 (Minor x2) |
| S08 | 風格 | 5 | 4 | DEF-008 (Minor) |
| S09 | 駕駛視野 | 5 | 5 | FPV day/night verified |
| S10 | 效能資源 | 5 | 3 | DEF-010, DEF-011 (Minor x2) |
| S11 | 完整度 | 5 | 4 | DEF-012 (Minor) |

## Independent measurements (scripts in supervisor/work/, outputs *.json)
| Gate | Method | Result |
|---|---|---|
| G_FIT_2MM | `geo_measure.ts`: own rounded-rect distance (not spec.ts / validate.ts) on real glass wall vertices, plane frame | max outline error 0.00005 mm; wall half-thickness 3.5000 mm; PASS. Matches validateWindshieldFit; I also read its code: it measures generated vertices vs the analytic outline, not params vs params. Caveat: spec is provisional (PI-01). |
| G_WIDTH_HEIGHT / PANE | bbox of glass+frame | 2400.0 x 1200.0 mm; pane 1.1800 m each; PASS |
| G_TILT | root.rotation.x = -12 deg, normal (0, sin12, cos12); 03_left lean ~11.4 deg in image | PASS |
| G_GLASS_THICK | geometry | 7.0 mm closed volume (front/back/wall), PASS |
| G_DIVIDER_W | geometry bbox x | 47.0 mm, PASS |
| G_SEAL_W | geometry | body 31.0 mm; visible 21.0 mm (outer, under 10 mm lip), 27.5 mm (divider side); both within 15-30 mm, PASS (but see DEF-009) |
| G_DEGENERATE / NORMALS | all LODs, all meshes | 0 degenerate, 0 NaN, 0 bad/non-unit normals, 0 duplicate tris, 0 non-manifold; glass and divider closed; PASS |
| G_INTERSECT LOD0 | SAT, inter-mesh and self | 0; PASS |
| G_INTERSECT LOD1 / LOD2 | same | 28 pairs (Glass x InnerFrame) / 16 pairs (Glass x OuterFrame): FAIL (DEF-005) |
| G_ZFIGHT geometric | coplanar overlap < 0.5 mm, all LODs | 0; but distance screenshots missing (DEF-014) |
| G_TRIS | index counts | 1148/500/148, PASS (new geometry only; ColliderProxies/Debug hidden) |
| G_DRAWCALLS | renderer.info | desktop 12 (<=12), mobile 7 (<=8); PASS |
| G_DISPOSE | own harness, 2 warm-up + 100 create/state/quality/dispose cycles | geometries 1->1, textures 2->2, programs 1->1 flat; double dispose safe; PASS |
| G_DETERMINISM | geometryHash | identical across seed 1337 x3, seed 5, desktop/mobile, Clean/Broken/Cracked; browser == node hash; texture pixels identical for same seed, different for seed 7; PASS |
| Dirt monotonic | glass map luminance 214.2 > 201.1 > 194.0 > 186.6 > 179.7 for 0..1; roughness 46->108 | PASS |
| G_ANCHORS | 12 anchors, all 7 fields, finite, wiper orientation (0,1,0), refs flagged provisional+readOnly, asset ASSET_001 | PASS |
| G_NODES | all required + LOD0/1/2, no unnamed nodes, no duplicates | PASS |
| G_API | 15 functions exported and exercised | PASS |
| G_FPV | clear area >= 85%, divider ~3% of FOV in 14_FPV_day (visual) | PASS; day and night shots readable, no emissive leak |
| G_NO_ERRORS | with environment: 0 GL / console errors | PASS; without scene.environment desktop path emits GL 1286 (DEF-010) |

## Reference same-view comparison (`ref_masks.py`, `compare_sil.py`, `sil_compare_round1.json`)
Model silhouettes are the LOD0 triangles projected through the developer's own camera presets (viewer/main.ts). Reference masks from the spec-sheet thumbnails. Round-0 FL45/FR45/side crops clipped the thumbnails, so the supervisor enlarged them (a tightening clarification; gates unchanged).

| View | IoU (bbox-normalised), gate | Aspect w/h ref vs model | Top/bottom width ref vs model |
|---|---|---|---|
| front | 0.972 (>=0.90) PASS | 2.64 vs 2.09 (-21%, gate +-5%) FAIL | 0.894 vs 0.940 |
| FL45 | 0.711 (>=0.80) FAIL | 1.50 vs 1.27 | n/a |
| FR45 | 0.832 (>=0.80) PASS | 1.74 vs 1.27 | n/a |
| side | 0.285; tilt gate is 12 +-2 deg | 0.535 vs 0.233 | n/a |

Landmark checklist: rounded corners OK; divider centred and proud OK; seal ring continuous OK; divider lighter than seal OK; **reference frame is a thin tan/brown ring, model has a thick black ring plus light lip** (DEF-008). In-context glass luminance matches the reference (12_install_front 69.1 vs reference 71.5 luma).

## Screenshot notes
01 front: OK, rounded rect, divider centred; dark discs read as dirt on a "clean" state. 02 back: sorting correct, seals/divider visible from inside. 03/04 side: thin 12 deg slab, edge reads. 05 top: bow visible, panes separate. 06/07/08 45 deg: consistent; no popping. 09 edge: studio backdrop, saturated teal wall (#27777a-like), no scale reference. 10 divider: cap, stem, seals read. 11 seal: faceted outer corner and stair-stepped frit edge on glass. 12/13 install: proxy stub only (not ASSET_001). 14/15 FPV: day and night OK. 16/17 desktop vs mobile: mean pixel diff 0.45, nearly identical (acceptable). 18 wireframe OK. 19 anchors: markers without names. 20 LOD compare: LOD0 left and LOD2 right clipped by the frame edges.

## DEFECTS

### DEF-002-001
- Severity: Major
- Component: Overall outline / OpeningSpec proportions
- Camera View: 01_front vs reference front thumbnail
- Expected: front bbox aspect within +-5% of the reference thumbnail (G_REF_SILHOUETTE); reference top/bottom width ~0.89 (trapezoid).
- Actual: aspect 2.09 vs 2.64 (-21%); plane outline is a pure rounded rectangle (top/bottom 1.0 in plane; 0.94 only from tilt/perspective).
- Reference Evidence: spec-sheet "正視圖" thumbnail crop (536,408)-(822,531); mask `sil_ref_front.png`. Spec text says 2.40 x 1.20 m (aspect 2.0), so the numeric spec and the thumbnail conflict.
- Render Evidence: renders/round_1/01_front.png; supervisor/work/sil_compare_round1.json
- Root Cause: outline built as symmetric rounded rect 2.4 x 1.2; reference artwork is wider and trapezoidal.
- Required Fix: owner/coordinator must rule on which source governs. Supervisor will not relax the gate. Either (a) written owner waiver that spec numbers 2.40 x 1.20 govern and the thumbnail aspect gate is dropped (supervisor will then verify the numeric dims only), or (b) add a slightly narrower top edge (parametric `topInset`) and match aspect, keeping the +-2 mm fit gate against the updated OpeningSpec.
- Verification Method: rerun `compare_sil.py`; aspect err <= 5% or written waiver on file.
- Status: Open

### DEF-002-002
- Severity: Major
- Component: Overall outline / camera framing
- Camera View: 06_FL45 (07_FR45 passes at 0.83)
- Expected: FL45 silhouette IoU >= 0.80 vs the reference FL45 thumbnail.
- Actual: 0.711 (aspect 1.27 vs 1.50, -15.5%). FR45 0.832 passes but aspect is -27%.
- Reference Evidence: thumbnail crop (828,386)-(1085,541); `sil_ref_FL45.png`
- Render Evidence: renders/round_1/06_FL45.png, 07_FR45.png; `sil_model_FL45.png`
- Root Cause: camera preset (2.35, 0.25, 2.35) sits above centre; reference views from near bottom-edge height with a lower perspective; plus DEF-001 proportions.
- Required Fix: change the 06/07 presets to match the reference framing (lower camera, same yaw), or fix proportions per DEF-001. Re-render the full round.
- Verification Method: `compare_sil.py` on the new preset; IoU >= 0.80 for both FL45 and FR45.
- Status: Open

### DEF-002-003
- Severity: Minor
- Component: Side view comparison
- Camera View: 03_left / 04_right
- Expected: side silhouette matches reference side thumbnail; tilt 12 +-2 deg.
- Actual: model tilt 12 deg (pass) but thumbnail comparison IoU 0.285 (aspect 0.23 vs 0.54); the reference thumbnail is a thick perspective wedge inconsistent with 12 deg.
- Reference Evidence: crop (1395,386)-(1500,541)
- Render Evidence: 03_left.png; `sil_model_side.png`
- Root Cause: side presets are pure orthogonal-like views with a long lens; reference is perspective from above.
- Required Fix: add a side preset matching the reference perspective, or an owner waiver (spec 12 deg governs).
- Verification Method: tilt measured from silhouette 12 +-2 deg plus an IoU number reported.
- Status: Open

### DEF-002-004
- Severity: Major
- Component: setWindshieldDamageState / glass textures
- Camera View: x_damage_clean vs x_damage_scratched (06_FL45 framing)
- Expected: 5 states visually distinct (G_DAMAGE_STATES); Clean must look clean.
- Actual: Scratched differs from Clean in 0.72% of texels, 0.08% of screenshot pixels (mean abs diff 0.025/255): indistinguishable. Scratch width 0.7 px on a 512 px map. "Clean" uses dirt 0.12 and shows dark discs.
- Reference Evidence: spec "玻璃微染色、內外清晰" (clean, clear glass)
- Render Evidence: renders/round_1/x_damage_clean.png, x_damage_scratched.png; `sv_browser_round1.json` damagePairwiseMaxFrac
- Root Cause: scratch strokes too thin and few for texture resolution; default dirt not 0 for Clean.
- Required Fix: Clean = dirt 0 with no spots; Scratched with clearly visible scratches (>= 3% of glass pixels different from Clean in the same view, readable at 1920x1080); keep Dirty/Cracked/Broken distinct.
- Verification Method: pairwise pixel diff of the 5 same-view renders, every pair >= 3% pixels over threshold; visual read.
- Status: Open

### DEF-002-005
- Severity: Major
- Component: LOD1 / LOD2 geometry
- Camera View: 20_LOD_compare (not visible in the render; geometric finding)
- Expected: zero non-intentional intersections between distinct meshes (G_INTERSECT), manifest.intentionalOverlaps empty.
- Actual: LOD1: 28 triangle pairs WindshieldGlass_{L,R}_LOD1 x WindshieldInnerFrame_LOD1; LOD2: 16 pairs WindshieldGlass_{L,R}_LOD2 x WindshieldOuterFrame_LOD2.
- Reference Evidence: spec checklist "無幾何錯誤（破面、重疊…）"
- Render Evidence: `geo_measure_round1.json` -> intersections.LOD1 / LOD2
- Root Cause: LOD glass drops mid rows (glassYMid false / glassMid 0) so the chord cuts through bowed neighbours; developer validator only tests LOD0.
- Required Fix: keep LOD1/LOD2 glass/frame separated (add clearance or keep bow vertices) and extend validateWindshieldGeometry to all LODs.
- Verification Method: rerun `geo_measure.ts`; all LODs interMesh = 0.
- Status: Open

### DEF-002-006
- Severity: Major
- Component: Glass textures / frit border
- Camera View: 11_seal_closeup
- Expected: smooth rounded frit/seal edges at closeup; no visible texel stair-stepping (G_FRIT, G_TEXTURES quality).
- Actual: frit edge on the glass corner is stair-stepped (~4.7 mm per texel at 512 px over 2.4 m); outer seal/frame corner shows visible facets (6 arc segments).
- Reference Evidence: reference closeup corner (1050,612)-(1205,802): smooth rounded corner.
- Render Evidence: renders/round_1/11_seal_closeup.png
- Root Cause: single 512x256 map covers both panes; frit drawn raster; arc segmentation low at LOD0 for closeups.
- Required Fix: per-pane or higher-resolution frit (<= 1.5 mm/texel at the corner, still <= 1024), or draw frit as geometry; raise LOD0 arc segmentation where the budget allows.
- Verification Method: re-render 11_seal_closeup and read; no visible steps.
- Status: Open

### DEF-002-007
- Severity: Minor
- Component: Glass edge wall
- Camera View: 09_edge_thickness_closeup
- Expected: glass edge reads as #9FB8C9-family tint; thickness readable against a scale.
- Actual: saturated teal edge (#27777a-like, not near #9FB8C9); no scale reference; seals hidden.
- Reference Evidence: spec "微染色" glass #9FB8C9
- Render Evidence: renders/round_1/09_edge_thickness_closeup.png; textures.ts '#6fb59c' edge patch
- Root Cause: reserved edge texel patch is strongly tinted.
- Required Fix: desaturate the edge patch toward the glass tint; add a 10 mm scale marker or measurement overlay in this shot.
- Verification Method: read new 09 shot; edge colour sampled within 12/255 per channel of a glass-family value.
- Status: Open

### DEF-002-008
- Severity: Minor
- Component: Seals / frame style
- Camera View: 01_front, 06_FL45 vs reference front/hero
- Expected: stylised look matching the reference (thin warm frame, seal darker than divider).
- Actual: thick black ring plus light-grey outer lip; reference shows a thin tan/brown ring. Colours follow spec numbers (#373A38 / #A5A7A0), so this is a style gap, not a colour failure.
- Reference Evidence: crops of front thumbnail and hero
- Render Evidence: 01_front.png, 06_FL45.png
- Root Cause: visible seal 21-27.5 mm black plus 10 mm lip.
- Required Fix: reduce seal visual weight (or add subtle warm paint tone to frame) and justify against the reference; keep the visible 15-30 mm gate.
- Verification Method: side-by-side read of front and hero crops.
- Status: Open

### DEF-002-009
- Severity: Minor
- Component: Seals
- Camera View: 10_divider_closeup / 01_front
- Expected: visible seal width uniform within +-3 mm around the loop (baseline G_SEAL_W).
- Actual: visible width 21.0 mm at the outer edge vs 27.5 mm at the divider side (6.5 mm difference). Body width is uniform at 31 mm.
- Reference Evidence: reference seal ring has uniform visible width.
- Render Evidence: `geo_measure_round1.json` sealL_xAtY0, frame_xAtY0
- Root Cause: 10 mm outer lip versus 23.5 mm divider cap overlap.
- Required Fix: equalise visible width within 3 mm (for example lip 14 mm or reduce cap overlap), or obtain an explicit owner waiver.
- Verification Method: rerun geometry measurement; max-min visible width <= 6 mm total (+-3).
- Status: Open

### DEF-002-010
- Severity: Minor
- Component: Materials (desktop glass) / runtime errors
- Camera View: any desktop render without scene.environment
- Expected: zero WebGL errors in any supported scene (G_NO_ERRORS).
- Actual: desktop quality emits GL_INVALID_FRAMEBUFFER_OPERATION (1286) on the first frames when scene.environment is null. Reproduced on a stock three.js transmission box here, so it is a sandbox/SwiftShader plus three transmission behaviour; mobile quality is clean. Tests and viewer mask it by always setting an environment.
- Reference Evidence: n/a
- Render Evidence: `sv_browser_round1.json` glErrors_noEnv_desktop=[1286], stock box [1286]
- Root Cause: MeshPhysicalMaterial transmission pass without environment in this driver.
- Required Fix: document the environment requirement in README and the manifest, and add a guard (auto-fall back to the mobile glass path or warn once when scene.environment is null and a transmission failure is likely).
- Verification Method: rerun my no-env harness; either 0 errors or documented guard with the fallback exercised.
- Status: Open

### DEF-002-011
- Severity: Minor
- Component: Test integrity (tests/harness.ts, validate.ts)
- Camera View: N/A
- Expected: gate tests measure generated geometry (protocol step 5).
- Actual: G_DIVIDER_W checks `spec.dividerCapHalf`; G_SEAL_W and sealVisibleMm are computed from spec numbers; validateWindshieldVisibility clear-area is analytic from spec (sdf), not geometry; G_COLORS checks material params; G_DISPOSE tolerates `programs <= base+4` and an unused `spy`; validateWindshieldGeometry intersections/z-fight only on LOD0. Supervisor measured geometry directly and the numbers hold, so the values are fine but the tests are weak.
- Reference Evidence: baseline G_DIVIDER_W/G_SEAL_W "measured from geometry projection"
- Render Evidence: tests/harness.ts, src/validate.ts
- Root Cause: parameter-based checks.
- Required Fix: measure divider/seal visible widths from vertex data, all-LOD intersection tests, remove the unused spy and programs tolerance.
- Verification Method: read updated tests; a deliberately perturbed spec must make them fail.
- Status: Open

### DEF-002-012
- Severity: Minor
- Component: Manifest
- Camera View: N/A
- Expected: required field `pendingIntegration`.
- Actual: field is named `pendingIntegrationTests`.
- Reference Evidence: baseline required_manifest_fields
- Render Evidence: manifest/ASSET_002.manifest.json
- Root Cause: naming drift.
- Required Fix: add `pendingIntegration` (list PI-01..PI-10).
- Verification Method: key-check script against the baseline list.
- Status: Open

### DEF-002-013
- Severity: Minor
- Component: Screenshot set
- Camera View: 20_LOD_compare, 19_anchor_mode, 09_edge
- Expected: each required shot fully legible.
- Actual: 20: LOD0 clipped at left and LOD2 clipped at right; 19: anchor markers have no labels; 09: no scale.
- Reference Evidence: baseline screenshot rules
- Render Evidence: renders/round_1/20_LOD_compare.png, 19_anchor_mode.png
- Root Cause: camera distance/spacing.
- Required Fix: re-frame 20 so all three LODs are fully inside the frame; label anchors in 19.
- Verification Method: read the new shots.
- Status: Open

### DEF-002-014
- Severity: Minor
- Component: Z-fighting evidence
- Camera View: not provided (0.5 m, 2 m, 15 m)
- Expected: z-fight verified at three distances by screenshot (G_ZFIGHT).
- Actual: no distance screenshots. Geometric check finds no coplanar overlaps; minimum inter-surface gap is 0.7 mm (seal start vs glass front), close to 24-bit depth resolution at 15 m with near = 0.02 (~0.67 mm).
- Reference Evidence: baseline G_ZFIGHT
- Render Evidence: none
- Root Cause: evidence gap.
- Required Fix: provide x_zfight_0.5m/2m/15m shots with the production camera near/far, or raise the minimum gap to >= 1.5 mm.
- Verification Method: read the three shots, no flicker/speckle on seal/glass/frame boundaries.
- Status: Open

## Pending (not scored): Phase 2 assembly
PI-01..PI-10 remain pending on ASSET_001. This report is standalone acceptance only.

## Next round requirements
Close DEF-001..014 (DEF-001/003 may close by written owner waiver only). Use a new renders/round_2/ folder; do not edit tests to loosen thresholds.
