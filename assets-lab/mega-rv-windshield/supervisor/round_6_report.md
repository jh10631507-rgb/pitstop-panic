# Round 6 Report (Agent B, independent)

Target: OPENING_PROVISIONAL_V2. Amendment: BASELINE_AMENDMENT_001.md. Own scripts in supervisor/work/.
Fit is checked only against the provisional spec (ASSET_001 unavailable; Phase 2 PI-01..PI-10 pending, unscored).

## Gate measurements
| Gate | Measured | Result |
|---|---|---|
| Front IoU (>=0.90) | 0.960, aspect -1.6% | PASS |
| FL45 / FR45 IoU (>=0.80) | 0.844 / 0.842 | PASS |
| Side preset | tilt 21.94 deg, aspect +0.8% | PASS (tilt 22.9+/-2) |
| Glass-only aspect | 2.632 vs 2.644 | PASS |
| Ortho-front whole silhouette aspect (+/-5%) | 2.446, -7.5% (ring only 2.594, -1.9%) | FAIL |
| Fit error | 0.00005 mm (+/-2 mm) | PASS |
| Glass / divider / seal | 7 mm / 47.0 mm / ~23-27 mm visible | PASS |
| Triangle intersections, coplanar, audit (3 LODs) | 0 / 0 / 0 | PASS |
| Tris | 1164/596/200 (<=1200/600/200) | PASS |
| Draw calls | 12 / 7 | PASS |
| Dispose, hash, damage states, dirt monotonic | flat, matches manifest, distinct, monotonic | PASS |
| npm test | 28/28 | PASS |

Viewed shots: 01_front, 03_left, 06_FL45, 07_FR45, x_ortho_front, x_ortho_side. They show a correct trapezoid with
rounded corners, divider, dark frit, light seal. Remaining shots were covered by numeric harness checks, not visually reviewed.

## Scores
S01 outline 7.5/15 (Major -50%), S02 15, S03 15, S04 10, S05 10, S06 5, S07 10, S08 5, S09 5, S10 5, S11 5.
Total **92.5/100. FAIL** (needs 100 and zero open defects).

## Defects
### DEF-002-001 (open)
- Severity: Major
- Component: Frame sleeve (frame body behind the ring)
- Camera View: x_ortho_front (front orthographic)
- Expected: whole-assembly silhouette aspect within +/-5% of 2.644 (2.512-2.776)
- Actual: 2.446 (-7.5%); sleeve extends about 0.067 m below the bottom edge under the 22 deg tilt, visible as a sliver
- Reference Evidence: reference front thumbnail crop (536,408,822,531), aspect 2.644
- Render Evidence: renders/round_6/x_ortho_front.png; supervisor/work/sil_compare_round6.json (ortho_front vs ortho_front_ring)
- Root Cause: sleeve is extruded along the tilted plane normal, so its lower end projects below the ring in vehicle Y
- Required Fix: run the sleeve horizontally (vehicle -Z) or clip it so it does not extend below the ring in front view
- Verification Method: re-run sil_project.ts and compare_sil.py; re-run geo_measure_v2 fit, SAT and tri budgets
- Status: Open

### Carried
DEF-001 and DEF-003 (round 4, owner-blocked) are superseded by the ruling and the amendment; they are re-measured above and
all their amended gates pass. Closed.
