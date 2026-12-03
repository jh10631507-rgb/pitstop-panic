# Round 7 Report (Agent B, independent)
Amendment 001 applies. Own scripts re-run on round_7 build (geo_measure_v2, sil_project+compare_sil, sv_run, sv_run2); npm test 28/28.

## Gates
| Gate | Measured | Result |
|---|---|---|
| DEF-002-001 ortho-front aspect (2.644 +/-5%) | 2.578, -2.5% (IoU 0.993); ring-only -1.9% | PASS, closed |
| Front preset IoU / aspect | 0.955 / +2.5% | PASS |
| FL45 / FR45 IoU (>=0.80) | 0.844 / 0.843 (aspect +5.2% / +7.3%, no aspect gate on obliques; was +1.4/+2.8) | PASS, note |
| Side | tilt 21.94 deg in 22.9+/-2; thickness/height within +/-30%; IoU 0.68 (not a gate; was 0.76) | PASS |
| Fit +/-2 mm | 0.00005 mm | PASS |
| Glass 7 mm, divider 47 mm, seal 30 mm (gate 30-50, at lower bound) | measured | PASS |
| Tris 1164/596/200, draw calls 12/7 | | PASS |
| SAT intersections, coplanar, degenerate/normal/manifold, 3 LODs | 0 / 0 / clean | PASS |
| Dispose flat, hash stable, damage states distinct, dirt monotonic, console clean | | PASS |

LOD1 plane-normal sleeve: ACCEPTED. The sliver is ~0.067 m; at the nearest LOD1 distance (18 m, fov 35, 1080p) it is ~6 px, ~2 px at 45 m. It is a distance-LOD fidelity trade, and the aspect gate is defined on LOD0 ortho. Accepted only because the sheared coarse quads cut the glass; if LOD1 is ever used closer than 18 m, revisit.

Visual review (this round): 01, 03, 06, 07, 09, 10, 11, 14, 20, x_ortho_front, x_ortho_side. 15, 18, 19 were not viewed and were checked only through harness numbers.

## Defects
### DEF-002-002 (open) Minor
- Component: Frame/seal inner edge or frit, bottom and side of panes
- Camera View: x_ortho_front (60 m ortho, LOD0)
- Expected: clean continuous inner edge
- Actual: dark dashed/dotted marks along the pane bottom edge and inner sides
- Reference Evidence: reference thumbnails show a continuous dark frit edge
- Render Evidence: renders/round_7/x_ortho_front.png
- Root Cause: unconfirmed; likely the 5 mm sleeve back-rim reach or the 4 mm seal inner edge poking through or aliasing at distance (SAT and coplanar tests are clean, so it is not an overlap)
- Required Fix: identify the source by toggling the meshes; make the edge continuous or show it is a sampling artifact
- Verification Method: re-render x_ortho_front and a 2x supersampled crop
- Status: Open

### DEF-002-003 (open) Minor
- Component: validateWindshieldVisibility (S09 FPV)
- Camera View: 14_FPV_day
- Expected: clear area >= 0.85 with margin, independently reproducible
- Actual: developer reports 0.8501, 0.0001 above the gate, after a method change to perspective projection and a seal change; I did not reproduce it with my own projector
- Reference Evidence: baseline G_FPV clear-area gate
- Render Evidence: 14_FPV_day.png (visually clear)
- Root Cause: razor-thin margin; the method changed in the same round as the geometry
- Required Fix: supply the eye position and method so I can reproduce, or add margin (for example a thinner frit or seal)
- Verification Method: my own perspective projection of all triangles onto the glass plane
- Status: Open

Observation, not a defect: 09_edge_thickness_closeup shows mostly blurred glass and does not show the 7 mm edge clearly; please reframe next round.

## Score
S01 15, S02 15, S03 12 (Minor -20%), S04 10, S05 10, S06 5, S07 10, S08 5, S09 4 (Minor -20%), S10 5, S11 5 = **96/100. FAIL** (2 open Minors). DEF-002-001 closed.
