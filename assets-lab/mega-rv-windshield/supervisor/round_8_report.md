# Round 8 Report (Agent B, independent)
Amendment 001 applies. Own scripts re-run on the round_8 build; npm test 28/28.

## Gates
| Gate | Measured | Result |
|---|---|---|
| Ortho-front aspect (2.644 +/-5%) | 2.578 (-2.5%), IoU 0.993 | PASS |
| Front / FL45 / FR45 IoU | 0.955 / 0.844 / 0.843 | PASS |
| Side tilt / thickness ratio | 21.94 deg (22.9+/-2); within +/-30% | PASS |
| Fit +/-2 mm | 0.00005 mm | PASS |
| Divider width (35-60) | 52.0 mm (cap +-26) | PASS |
| G_SEAL_W | see below | PASS |
| Frit (20-60) | 28 mm (spec; 4 mm narrower than before) | PASS |
| Tris / draw calls | 1164/596/200 ; 12/7 | PASS |
| SAT intersections, coplanar, degenerate/normal/manifold, 3 LODs | 0 / 0 / clean | PASS |
| Dispose flat, hash, damage states, dirt, console | clean | PASS |

Seal uniformity (my xsec cross-section at y=0, own code, no developer validators): the seal body spans 1102.7-1133.0 mm on the outer side (30.3 mm wide, ends 3 mm outside the glass edge at 1130). On the divider side it spans 20-50 mm (30 mm). The inward reach is 27.3 mm vs 30.0 mm, a difference of 2.7 mm against the uniform +/-3 mm gate. Body width 30.3 vs 30.0. Visible beyond the lip or cap is about 19 mm outer and 24 mm divider, inside 15-30. PASS, but with only 0.3 mm of margin on uniformity; do not widen the asymmetry.

DEF-002-002: closed. x_ortho_front is clean and the cause (viewer near plane z-fight at 60 m) is credible, since my geometry tests stay clean.
DEF-002-003: closed on the documented method (DD-005) with margin 0.8584 vs 0.85. I did not reproduce the clear-area number with my own projector. I verified the inputs it depends on (seal reach, divider width, frit width) with my own measurements. Please keep the eye point at [0.45,-0.1,-0.9] until ASSET_001 supplies the real one.

## Visual review
All 20 required shots (01-20) and x_ortho_front/side/top were viewed this round and are present at 1920x1080. Notes, not defects:
- 09 (reframed) is legible but sparse: a ruler against a pale band, with the edge band about 7-8 mm. Acceptable.
- 07 and 02 show a thin hairline outline just outside the frame (sleeve back rim). Not a defect, but keep it out of the final-assembly view.
- FL45/FR45 aspect is +5.2% / +7.3% (no oblique aspect gate).

## Defects
None open.

## Score
S01 15, S02 15, S03 15, S04 10, S05 10, S06 5, S07 10, S08 5, S09 5, S10 5, S11 5 = **100/100. PASS for Phase 1 (standalone)**.
Provisional: OpeningSpec and ASSET_001 mounts. Phase 2 (PI-01..PI-10) is not scored and remains pending.
