# Design decisions

## DD-001 (2026-12-03) Reference-matched opening, OPENING_PROVISIONAL_V2
Owner ruling: docs/OWNER_RULING.md. Measured from the reference thumbnails (supervisor masks, same-view comparison):

| Item | V1 (text brief) | V2 (reference) | Evidence |
|---|---|---|---|
| Outline | rounded rectangle | trapezoid, top 2.12 m / bottom 2.40 m (0.883; reference mask 0.87-0.89) | front mask |
| Plane height | 1.20 m | 0.96 m (front bbox aspect 2.576 vs reference 2.644, -2.6 %) | tools/sil_tune.py |
| Tilt | 12 deg | 22 deg (reference side edges lean 20.6-23.5 deg) | side mask edge slopes |
| Corner radii | 0.11 all | 0.14 top, 0.08 bottom, 0.04 at the divider | front mask |
| Frame | 8 mm lip | 8 mm lip + 0.18 m sleeve with chamfered back (reference side view is a thick slab, thickness about 0.2 of its length) | side mask |
| Camera presets | FL45 / FR45 tuned for V1 | FL45 yaw 50 / y -1.0 / 6.0 m; FR45 yaw 40 / y 0 / 4.5 m | tools/sil_tune.py search |

Same-view silhouette IoU (developer measurement, supervisor re-measures independently): front 0.96, FL45 0.85, FR45 0.85, side 0.78.

Preserved: glass thickness 7 mm, seal width 31 mm, divider cap/stem, frit 32 mm, LOD budgets (1164 / 596 / 200 triangles), anchors, damage states, dispose system.

## DD-002 Rounded-quad outline
All outlines (glass, seal, frame, trim, frit shader, textures, fit validator, proxy shell) derive from one exact convex rounded-quad definition in `src/spec.ts` (`windowQuad`, `paneQuad`, `quadSdf`, `quadInset`). The fit validator uses its exact signed distance.

## DD-003 ASSET_001 dependency
ASSET_001 is unavailable. The opening is PROVISIONAL; fit is verified against the provisional spec only (PI-01..PI-10 pending). Nothing in ASSET_001 was touched.

## DD-004 (round 6 -> 7) Sleeve runs horizontally; FPV check uses eye perspective
Supervisor DEF-002-001: with the sleeve perpendicular to the tilted glass, it projected 0.067 m below the ring in the orthographic front view (whole-assembly aspect -7.5 %). The LOD0 sleeve is now sheared to run along vehicle -Z (plane-frame y += tan(tilt) * (-z) for z < 0), depth 0.14 m; front ortho aspect 2.578 (-2.5 %). LOD1/LOD2 keep the plane-normal sleeve (coarse non-planar quads would cut the glass; the difference is invisible beyond 18 m).
validateWindshieldVisibility now projects every triangle from the (provisional) driver eye onto the glass plane, so parts in front of / behind the glass occlude with real parallax. Seal width 31 -> 30 mm (gate 30-50 mm) and seal inner-edge height 4.5 -> 4.0 mm keep the clear area >= 85 % (measured 0.8501); no threshold was changed.

## DD-005 (round 7 -> 8) Seal wraps the glass edge; margin for the driver-visibility gate; render artefacts
* Supervisor DEF-002-003 (clear area 0.8501, margin 0.0001): the seal body (30 mm) now starts up to 3 mm OUTSIDE the glass boundary along the outer edges (`SEAL_OUT`, blended to 0 beside the divider over |x| 0.08..0.14 m, so it never touches the divider), as real rubber wraps a glass edge. Body width stays 30 mm everywhere, visible inward reach 27 mm on the outer boundary and 30 mm at the divider. Divider cap +-26 mm (52 mm, gate 35-60). Frit width 32 -> 28 mm (gate 20-60). Seal crest lowered to 13.2 mm so it passes under the frame lip chord. Clear area measured 0.8584 (margin 0.0084).
* Visibility method (documented so it can be reproduced): `validateWindshieldVisibility(root, eye = PROVISIONAL_DRIVER_EYE = [0.45, -0.1, -0.9] m in the plane frame, hFov = 90)`. Every LOD0 triangle of the seals, outer frame (not inner trim) and divider is projected from the eye onto the glass plane (z = 0) and rasterised on a 4 mm grid; the glass triangles define "open"; a cell is clear if it is open, not covered, and farther than fritWidth from the glass boundary; the fraction is clear / (open + divider-gap area). The eye position is PROVISIONAL and was not tuned.
* DEF-002-002 (dark dashed marks along the bottom/inner edges of x_ortho_front): cause confirmed as depth-buffer z-fighting between the seal inner edge (0.5 mm above the glass) and the glass front at 60 m with the viewer's near plane 0.02 m (depth resolution about 10 mm there). Geometry validators were already clean. The orthographic cameras now use near 40 m / far 800 m. Not a model defect.
* 09_edge_thickness_closeup is reframed: the frame sleeve and seals fully enclose the glass edge, so the shot uses the viewer's existing seals/frames toggles (glass only) and a 10 mm ruler along the glass normal; the 7 mm edge wall measures about 7.3 mm in the image (190 px vs 265 px for 10 mm).
