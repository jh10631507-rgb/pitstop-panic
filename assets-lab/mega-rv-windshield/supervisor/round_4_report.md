# Round 4 Supervisor Report - ASSET_002 (Phase 1 STANDALONE only)

Commit 34399bf. Baseline v1.0.0 LOCKED. Diff vs round 3 is src/materials.ts only (2 lines). `npm test` re-run: 28/28 PASS, tris 1192/528/196. Geometry re-measured: 0 intersections and 0 coplanar overlaps at all LODs, 0 degenerate/normal/manifold problems, divider 47.0 mm, geometry hash 13a5541a... unchanged and equal to the manifest. Phase 2 (PI-01..PI-10) pending, not scored.

## VERDICT: REJECT. Score 89.5 / 100
S01 4.5/15 (DEF-001 Major -7.5, DEF-003 Minor -3; both owner-blocked); S02 15; S03 15; S04 10; S05 10; S06 5; S07 10; S08 5; S09 5; S10 5; S11 5.
If the owner waives DEF-001/003 in writing, S01 = 15 and the total = 100 with zero other open defects.

## DEF-002-008: CLOSED
Emissive removed from the seal material (grep: no emissive in materials.ts; the unused rubberGlow texture is still created and disposed, harmless). Shot 11 seal pixels read charcoal: lit face (62,66,65), shaded (26,28,25), consistent with base #383B39 (within 12/255 of #373A38); the khaki band is gone and the seal is darker than the divider.

## Open
- DEF-002-001 (Major, S01): front aspect -21% vs reference thumbnail (2.09 vs 2.64). OPEN, blocked on owner. Close by a written owner ruling committed to the repo (numeric brief 2.40 x 1.20 m governs; say whether the thumbnail trapezoid is waived), or a narrower top edge with matched aspect and re-verified 2 mm fit.
- DEF-002-003 (Minor, S01): side thumbnail IoU 0.282 (model tilt 12 deg verified). OPEN, blocked on owner; same ruling, or a side preset matching the reference perspective with IoU reported.
All other defects (002, 004-014) are closed. Nit (not scored): remove the now-unused rubberGlow texture.
