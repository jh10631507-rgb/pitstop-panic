# Round 3 Supervisor Report - ASSET_002 (Phase 1 STANDALONE only)

Commit 5d02dc6, baseline v1.0.0 LOCKED. `npm test` re-run: 28/28 PASS, tris 1192/528/196, draw calls 12 desktop / 7 mobile. Phase 2 (PI-01..PI-10) pending, not scored.

## VERDICT: REJECT. Score 87.5 / 100

| Cat | Max | Earned | Basis |
|---|---|---|---|
| S01 outline | 15 | 4.5 | DEF-001 Major (-7.5, owner-blocked), DEF-003 Minor (-3, owner-blocked) |
| S02 dims/fit | 15 | 15 | verified |
| S03 geometry | 15 | 15 | all LODs clean |
| S04 frame/seal | 10 | 10 | |
| S05 glass | 10 | 10 | |
| S06 colour/tex | 5 | 4 | DEF-008 (visible seal colour) |
| S07 multi-view | 10 | 10 | |
| S08 style | 5 | 4 | DEF-008 |
| S09 FPV | 5 | 5 | |
| S10 perf | 5 | 5 | |
| S11 completeness | 5 | 5 | |

If the owner waives DEF-001/003 in writing, S01 = 15 and the total = 98; DEF-008 must still be closed for PASS.

## Independent measurements
- Fit: own maths on glass wall vertices 0.00005 mm; 2400.0 x 1200.0 mm; panes 1.18 m; divider 47.0 mm; seal visible 23.0 / 27.5 mm (frame x 1192, seal 1169..1200). PASS.
- Geometry LOD0/1/2: 0 degenerate, NaN, bad/non-unit normals, non-manifold; 0 inter-mesh and 0 self intersections; 0 coplanar overlaps. PASS.
- Dispose: 2 warm-up + 100 cycles, geometries 1->1, textures 2->2, programs 1->1; double dispose safe. Geometry hash 13a5541a... identical across seeds, quality and damage states and equal to the manifest; texture pixels deterministic per seed. Dirt luminance monotonic 255.0 > 236.0 > 224.4 > 213.1 > 202.7. Damage pairwise unchanged from round 2 (all pairs distinct). Mobile path: 0 GL errors.
- Same-view silhouettes (`compare_sil.py`, `sil_compare_round3.json`) with the new presets: front IoU 0.972 (gate 0.90, PASS); FL45 0.815 (gate 0.80, PASS); FR45 0.885 (PASS); side 0.282 (DEF-003, owner-blocked). Aspect error front -21.1% (DEF-001).
- Screenshots read: 01, 09, 11, 15, 19 (others unchanged in structure; 06/07 measured by the silhouette script). Shot 09 edge now a #8aa6bd-family tint with ruler (OK). Shot 11 outer corner with 10 segments reads smooth enough, frit smooth. Shot 19 labels fit and no longer clipped or overlapping. Shot 15 night: glass readable, no self-lit glass.

## Defects
- DEF-002-001 (Major, S01) OPEN, blocked on owner. Written owner ruling (numeric brief governs, trapezoid also waived or not) must be committed; otherwise narrower top edge and matched aspect.
- DEF-002-002 CLOSED (FL45 0.815, FR45 0.885).
- DEF-002-003 (Minor, S01) OPEN, blocked on owner (same ruling), or add a side preset matching the reference perspective.
- DEF-002-004, 005, 006, 007, 009, 010, 012, 013, 014 CLOSED. DEF-002-011 CLOSED (exact dispose equality, spy removed, visibility rasterises real triangles; clear area 88.2%, frit 32 mm within 20-60 mm).
- DEF-002-008 (Minor, S06/S08) OPEN, changed. The seal now has base #3F423F plus a light-independent emissive tan crest band (`emissive 0xb59d72`, intensity 0.22, glow map). In shot 11 the visible seal reads khaki (~#7b7360), far from the locked #2B2B2B/#373A38, and being emissive it stays lit at night. Required fix: either keep the visible seal within 12/255 of #373A38 (remove emissive, use albedo/roughness/geometry for the style), or provide an owner/coordinator-signed note that the crest band is an accepted style exception, plus an exterior night shot (`x_night_exterior`) proving no self-lit leakage. Verification: sample the seal pixels in 01/11 and the night exterior shot.
