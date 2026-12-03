# Round 2 Supervisor Report - ASSET_002 (Phase 1 STANDALONE only)

Commit 03a2d70. Baseline v1.0.0 LOCKED, unchanged. `npm test` re-run by supervisor: 28/28 PASS, tris 1152/528/196, draw calls 12 desktop / 7 mobile. All 20 required shots are present; I read 01..20 changes that matter (06, 09, 11, 19, 20 plus x_damage_scratched, x_zfight_0p5m, x_zfight_15m) and measured the rest numerically. Phase 2 (PI-01..PI-10) PENDING, not scored.

## VERDICT: REJECT. Score 76 / 100 (needs 100 and zero open defects)

| Cat | Max | Earned | Basis |
|---|---|---|---|
| S01 outline | 15 | 0 | DEF-001 (blocked on owner), DEF-002 Major, DEF-003 (blocked) |
| S02 dims/fit | 15 | 15 | verified |
| S03 geometry | 15 | 12 | DEF-006 residual facets (Minor) |
| S04 frame/seal | 10 | 10 | seal visible 23.0 / 27.5 mm, spread 4.5 mm |
| S05 glass | 10 | 8 | DEF-007 edge tint still saturated (Minor) |
| S06 colour/tex | 5 | 5 | analytic frit smooth |
| S07 multi-view | 10 | 8 | DEF-013 residual (Minor) |
| S08 style | 5 | 4 | DEF-008 (Minor) |
| S09 FPV | 5 | 5 | verified |
| S10 perf/resources | 5 | 4 | DEF-011 residual (Minor) |
| S11 completeness | 5 | 5 | manifest fixed |

If the owner rules that the numeric brief governs (DEF-001/003 waived in writing) and DEF-002 is fixed, S01 becomes 15 and the total becomes 91; the remaining Minors then block PASS.

## Independent measurements (round 2)
- Fit: own rounded-rect maths on glass wall vertices, max error 0.00005 mm; size 2400.0 x 1200.0 mm; pane 1.18 m; thickness 3.5 mm half (7 mm); divider 47.0 mm. PASS.
- Seal: body 31 mm; frame lip 8 mm (frame x at y0 = 1192); visible 23.0 mm outer (1169..1192) and 27.5 mm divider side; spread 4.5 mm, within +-3 mm of the mean. PASS (DEF-009 closed).
- Geometry all LODs: 0 degenerate, 0 NaN, 0 bad/non-unit normals, 0 non-manifold, 0 inter-mesh and 0 self intersections at LOD0, LOD1 and LOD2 (was 28/16), 0 coplanar overlaps. DEF-005 closed.
- Dispose: 2 warm-up + 100 cycles, geometries 1->1, textures 2->2, programs 1->1 flat. Geometry hash identical across seed, quality, damage state (7a84a81a...), equal to manifest; texture pixels deterministic per seed. Dirt luminance monotonic 254.9>235.9>224.4>213.1>202.7. PASS.
- Damage states: same-view pixel difference over the glass region (threshold 24 summed RGB): Clean-Scratched 6.6%, Clean-Cracked 5.5%, Clean-Broken 9.4%, Scratched-Cracked 8.1%, Cracked-Broken 7.3%, Dirty vs others > 55%. Full-frame values are 2.3-5.0% because the frame includes background. Scratched is now clearly visible (x_damage_scratched.png). DEF-004 closed.
- No-environment desktop path: GL 1286 reproduced again, and a stock three.js transmission box gives the same 1286; mobile clean. README documents it and `createWindshieldFallbackEnvironment` ships. Accepted as a documented environment limitation (DEF-010 closed); real-GPU confirmation is deferred to Phase 2.
- Manifest: `pendingIntegration` present. DEF-012 closed.
- Z-fight: x_zfight_0p5m / 2m / 15m (production near 0.02) show no flicker or speckle on seal/glass/frame boundaries. DEF-014 closed.

## Reference same-view comparison with the new presets (`compare_sil.py`, `sil_compare_round2.json`)
| View | IoU | Gate | Aspect err |
|---|---|---|---|
| front | 0.972 | >= 0.90 PASS | -21.1% (gate +-5%, DEF-001) |
| FL45 | 0.767 (was 0.711) | >= 0.80 FAIL | -12.8% |
| FR45 | 0.783 (was 0.832) | >= 0.80 FAIL | -24.6% |
| side | 0.283 | tilt gate 12 +-2 deg (model 12 deg) | -56.5% (DEF-003) |

## DEFECT STATUS
- DEF-002-001 (Major, S01): front aspect -21%, no trapezoid. OPEN, blocked on owner ruling. Besides a ruling, the supervisor needs: (a) the written ruling attached to the repo/baseline notes, stating that the numeric brief (2.40 x 1.20 m, 12 deg, priority order 1-3) governs the thumbnail aspect gate, and (b) in the same wording, whether the trapezoid top/bottom ratio 0.894 is waived too. If instead no waiver, the model needs a parametric narrower top edge and matched aspect with the 2 mm fit gate re-verified against the updated OpeningSpec. The supervisor cannot relax the gate itself.
- DEF-002-002 (Major, S01): FL45 0.767 and FR45 0.783 below 0.80. OPEN, NOT blocked on the owner. Lowering the camera helped FL45 but hurt FR45. Fix: tune yaw, distance and FOV of both presets until both IoU >= 0.80 with `compare_sil.py` (use the script's projection; the reference views look from near bottom-edge height with a slightly narrower yaw than 45 deg). Do not change model proportions for this; a framing change is allowed.
- DEF-002-003 (Minor, S01): side thumbnail IoU 0.283; tilt 12 deg verified. OPEN, blocked on owner ruling, same wording as DEF-001. Without a waiver: add a side preset matching the reference perspective and report IoU.
- DEF-002-004: CLOSED.
- DEF-002-005: CLOSED.
- DEF-002-006 (Minor, residual): frit is smooth now (11_seal_closeup), but outer frame/seal corner still shows visible facets at 0.4 m. OPEN. Fix: more arc segments on the visible outer corner at LOD0 (within 1200) or smooth normals across the arc; re-render shot 11.
- DEF-002-007 (Minor): shot 09 now has a 10 mm ruler (OK) but the edge wall is still a saturated teal (~#4a8a94), not a #9FB8C9-family tint. OPEN. Fix: desaturate the edge patch; sample colour within the glass tint family.
- DEF-002-008 (Minor, S08): thick black ring plus light lip versus the reference's thin tan ring; colour changed only. OPEN. Fix: reduce visual weight or justify against the reference crops in the manifest; supervisor will re-read front/hero crops.
- DEF-002-009: CLOSED.
- DEF-002-010: CLOSED (documented limitation, helper shipped).
- DEF-002-011 (Minor, residual): G_TILT / THICK / DIVIDER / SEAL / CORNER now measured from vertices (OK). Still open: G_DISPOSE keeps `programs <= base+4` tolerance and an unused `spy`; validateWindshieldVisibility clear-area is still analytic from the spec. OPEN. Fix: strict equality with warm-up, remove the spy, compute clear area from geometry or rename it as analytic in the report.
- DEF-002-012: CLOSED.
- DEF-002-013 (Minor, residual): shot 20 fixed. Shot 19 labels are readable but several are clipped at the label box edge (WindshieldGlassMount_R, CenterDividerMount, CleaningOrigin, DamageOrigin) and two overlap. OPEN. Fix: widen label boxes and offset overlapping labels, re-render 19.
- DEF-002-014: CLOSED.

Open: DEF-001 (owner), DEF-002, DEF-003 (owner), DEF-006, DEF-007, DEF-008, DEF-011, DEF-013.
