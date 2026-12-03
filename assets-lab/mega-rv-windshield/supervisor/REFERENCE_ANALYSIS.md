# REFERENCE_ANALYSIS (ASSET_002 front windshield) - Supervisor, round 0

Source: /root/.claude/uploads/e24d9c63-eba3-5787-a75c-f34e4b6d4eeb/d606fff3-image.png (1536x1024 spec sheet, "RV There Yet?" stylized render). Independent reading by supervisor.

## 1. Spec facts (left column, Chinese)
- Goal: windshield module for ASSET 001 camper body: two glass panes + center divider + rubber seal + mounting structure; must fit the body opening exactly (dims come from ASSET 001).
- Stack: Three.js + TypeScript, procedural. Stylized-realistic look of RV There Yet?.
- Composition: 2 tilted glass panes + central metal divider; glass thickness, rubber seal, inner trim; reserve wiper mount points x2 (mount points only, NO wiper bodies); reserve inner curtain/trim space.
- Dimensions: width ~2.40 m, height ~1.20 m, each pane ~1.18 m wide (2 x 1.18 + ~0.04 divider region ~= 2.40), tilt ~12 deg backward, glass 0.006-0.010 m, seal width 0.03-0.05 m ("per actual ASSET 001 opening").
- Materials: glass (slight tint, reflective, clear inside/out) ~#9FB8C9; rubber seal (matte, weatherproof) ~#2B2B2B (image also shows #373A38-ish dark); divider/metal frame (old baked paint, matches body) #A5A7A0.
- Spec-sheet acceptance (100 pts, strict): exact opening fit (no gap, no penetration); proportion/tilt match reference; realistic glass/reflection/transparency; seal & frame detail + correct thickness; wiper mount position/direction; triangles <= 1,200; multi-view screenshot comparison no difference; no geometry errors (missing faces, overlaps, normal errors, z-fighting); total 100/100 to pass.
- Exploded structure (bottom): left glass, right glass, center divider, rubber seal, outer frame.

## 2. Visual reading of the reference
- Hero shot: cream (~#E3D6B9) RV body, orange accent stripe/marker lights on roof, windshield very dark glass (reads ~#1d2733 under sky reflection, with #9FB8C9 only as base tint), thick dark-brown/charcoal seal ring, a lighter silver-gray (#A5A7A0 / warm gray-brown in render) thin divider slightly proud of the glass, outer frame cream-colored body lip.
- Front view: wide rounded rectangle, aspect ~2.0:1 (2.40/1.20), strongly rounded corners (corner radius visually ~8-10% of height, i.e. ~0.10-0.12 m); bottom edge slightly wider than top (very slightly trapezoid, side edges nearly vertical); divider centered, vertical, same height as opening.
- Side view: thin slab leaning back (~12 deg from vertical), thickness (seal+frame) visibly ~0.05-0.08 m, rounded profile edge.
- FL45/FR45: pane planes visibly trapezoidal from perspective, seal ring uniform thickness, divider protrudes beyond glass plane.
- Details: closeup 1 = rounded corner seal wrapping glass with cream body lip outside; closeup 2 = divider with raised base cap at the bottom, seal both sides; closeup 3 = corner seal + body panel + orange stripe.
- Install view: windshield fills the front cab opening; vehicle has orange stripe, grille, headlights.

## 3. Required parts (derived)
Glass L, Glass R, center divider, rubber seal L, rubber seal R, outer frame, inner trim (curtain/trim reserve), black frit border (printed ceramic edge band on glass), 2 wiper mount points (anchors only), surface details (corner radius, divider base cap, screws/clips optional), collider proxies, debug helpers, LOD.

## 4. Quantitative extraction for acceptance
| Item | Reference value | Tolerance |
|---|---|---|
| Overall width | 2.40 m | +-2 mm vs OpeningSpec |
| Overall height | 1.20 m | +-2 mm |
| Pane width | 1.18 m each | +-2 mm |
| Backward tilt | 12 deg | +-0.25 deg |
| Glass thickness | 6-10 mm | visual 5-8 mm gate (see baseline) |
| Seal width | 30-50 mm | visible 15-30 mm after frame overlap |
| Divider visible width | ~35-60 mm | strict |
| Colors | glass #9FB8C9, seal #2B2B2B/#373A38, divider/frame #A5A7A0, body cream #E3D6B9 | dE-lite per channel <= 12 on albedo (before lighting) |
| Triangles | LOD0<=1200, LOD1<=600, LOD2<=200 | hard |

## 5. Ambiguities the supervisor resolves (no relaxation allowed later)
- Spec says seal 30-50 mm but baseline visible seal 15-30 mm: seal body width 30-50 mm, of which part is covered by frame lip; the visible face width measured from outside must be 15-30 mm.
- Spec lists glass thickness 6-10 mm; visual gate 5-8 mm is measured on the rendered edge closeup (frit/seal overlap hides part). Model value must lie in 6-8 mm (intersection) to satisfy both.
- The 1,200 triangle budget counts new geometry only (not ASSET 001 shell, wipers, mirrors, debug helpers, collider proxies hidden from render).
- Opening dims are PROVISIONAL (no ASSET 001 exists); "exact fit" = fit to parametric OpeningSpec; true shell fit is Phase 2.

## 6. Required 20 screenshots (per round, set must be complete to be reviewable)
01 front, 02 back, 03 left, 04 right, 05 top, 06 FL45, 07 FR45, 08 BL45, 09 edge-thickness closeup, 10 divider closeup, 11 seal closeup, 12 install front, 13 install FL45, 14 FPV day, 15 FPV night, 16 desktop material, 17 mobile material, 18 wireframe, 19 anchor mode, 20 LOD compare (LOD0/1/2 side by side).
Naming: renders/round_N/NN_name.png, same resolution (>=1280x720), same camera per view across rounds.
