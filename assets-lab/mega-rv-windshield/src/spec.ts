/**
 * ASSET_002 – OpeningSpec (PROVISIONAL).
 * ASSET_001 (body shell) is not available; every value here is a parametric stand-in taken from the
 * reference sheet + unified vehicle spec. Phase-2 assembly must replace it by the measured shell opening.
 * Local frame ("plane frame"): X = vehicle-left, Y = up along the glass plane, Z = outward glass normal.
 * Units: metres. L = +X (vehicle left / driver side for LHD), R = -X.
 */
export interface OpeningSpec {
  readonly id: string;
  readonly provisional: true;
  width: number;               // bottom edge width of the whole opening (m)
  topWidth: number;            // top edge width (m) -> trapezoid (top narrower than bottom)
  height: number;              // glass-plane height along the plane (m)
  cornerRadiusTop: number;     // outer top corners
  cornerRadiusBottom: number;  // outer bottom corners
  innerCornerRadius: number;   // pane corners at the centre divider
  dividerGap: number;          // total gap between the two panes (glass edges at +-gap/2)
  tiltDeg: number;             // backward tilt of the glass plane
  bowX: number; bowY: number;  // outward bulge of glass surface at centre (m)
  glassThickness: number;
  sealWidth: number;           // seal body width measured inward from glass edge
  frameLip: number;            // visible outer-frame lip width
  frameDepth: number;          // depth of the frame sleeve behind the glass plane (m)
  dividerStemHalf: number; dividerCapHalf: number;
  fritWidth: number;           // black frit band width on glass
}
/** v2 (owner ruling 2026-12: reference thumbnails govern proportions). See docs/DESIGN_DECISIONS.md. */
export const DEFAULT_OPENING: OpeningSpec = {
  id: 'OPENING_PROVISIONAL_V2', provisional: true,
  width: 2.4, topWidth: 2.12, height: 0.96, cornerRadiusTop: 0.14, cornerRadiusBottom: 0.08, innerCornerRadius: 0.04, dividerGap: 0.04,
  tiltDeg: 22, bowX: 0.03, bowY: 0.008, glassThickness: 0.007, sealWidth: 0.030, frameLip: 0.008, frameDepth: 0.14,
  dividerStemHalf: 0.0192, dividerCapHalf: 0.0235, fritWidth: 0.032,
};
export type Side = 1 | -1; // +1 = L (+X), -1 = R (-X)

/** Surface z (mid-surface of glass) at plane position (x,y). 0 on the straight outline edges' centre lines. */
export function bow(s: OpeningSpec, x: number, y: number): number {
  const hw = s.width / 2, hh = s.height / 2;
  return s.bowX * (1 - (x / hw) ** 2) + s.bowY * (1 - (y / hh) ** 2);
}

/** Convex quad (CCW from +Z) with a corner radius per vertex. */
export interface Quad { P: [number, number][]; R: number[] }
/** Whole opening: bottom-left, bottom-right, top-right, top-left. */
export function windowQuad(s: OpeningSpec): Quad {
  const hh = s.height / 2, b = s.width / 2, t = s.topWidth / 2;
  return { P: [[-b, -hh], [b, -hh], [t, hh], [-t, hh]], R: [s.cornerRadiusBottom, s.cornerRadiusBottom, s.cornerRadiusTop, s.cornerRadiusTop] };
}
/** One pane (side +1 = L at +X; side -1 is the mirror image, built by mirroring x). Vertices: inner-bottom, outer-bottom, outer-top, inner-top. */
export function paneQuad(s: OpeningSpec): Quad {
  const hh = s.height / 2, g = s.dividerGap / 2, b = s.width / 2, t = s.topWidth / 2;
  return { P: [[g, -hh], [b, -hh], [t, hh], [g, hh]], R: [s.innerCornerRadius, s.cornerRadiusBottom, s.cornerRadiusTop, s.innerCornerRadius] };
}
const edgeN = (P: [number, number][], i: number): [number, number] => {
  const a = P[i], b = P[(i + 1) % P.length], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); return [dy / l, -dx / l]; // outward normal (CCW polygon)
};
export function quadEdgeNormal(q: Quad, i: number) { return edgeN(q.P, ((i % 4) + 4) % 4); }
/** Centre of the rounded corner at vertex i. */
export function quadCorner(q: Quad, i: number): { c: [number, number]; r: number; a0: number; a1: number } {
  const n0 = edgeN(q.P, (i + 3) % 4), n1 = edgeN(q.P, i), r = q.R[i], k = -r / (1 + n0[0] * n1[0] + n0[1] * n1[1]);
  const c: [number, number] = [q.P[i][0] + k * (n0[0] + n1[0]), q.P[i][1] + k * (n0[1] + n1[1])];
  const a0 = Math.atan2(n0[1], n0[0]); let a1 = Math.atan2(n1[1], n1[0]); while (a1 < a0) a1 += 2 * Math.PI;
  return { c, r, a0, a1 };
}
/** Exact signed distance (m, negative inside) to a convex rounded quad. */
export function quadSdf(q: Quad, x: number, y: number): number {
  let D = -Infinity;
  for (let i = 0; i < 4; i++) { const n = edgeN(q.P, i), p = q.P[i]; D = Math.max(D, (x - p[0]) * n[0] + (y - p[1]) * n[1]); }
  for (let i = 0; i < 4; i++) {
    const n0 = edgeN(q.P, (i + 3) % 4), n1 = edgeN(q.P, i), { c, r } = quadCorner(q, i), dx = x - c[0], dy = y - c[1];
    if (dx * n0[0] + dy * n0[1] >= 0 && dx * n1[0] + dy * n1[1] >= 0) return Math.hypot(dx, dy) - r;
  }
  return D;
}
/** Quad offset inward by d (radii shrink by d). */
export function quadInset(q: Quad, d: number): Quad {
  const L = q.P.map((_, i) => { const n = edgeN(q.P, i), p = q.P[i]; return { n, c: n[0] * p[0] + n[1] * p[1] - d }; });
  const P = q.P.map((_, i) => { const A = L[(i + 3) % 4], B = L[i], det = A.n[0] * B.n[1] - A.n[1] * B.n[0]; return [(A.c * B.n[1] - A.n[1] * B.c) / det, (A.n[0] * B.c - A.c * B.n[0]) / det] as [number, number]; });
  return { P, R: q.R.map(r => Math.max(r - d, 0.004)) };
}
/** Signed distance (m) to the full opening outline. */
export function windowSdf(s: OpeningSpec, x: number, y: number): number { return quadSdf(windowQuad(s), x, y); }
/** Signed distance to one pane outline (side +1 uses x, side -1 mirrors). */
export function paneSdf(s: OpeningSpec, side: Side, x: number, y: number): number { return quadSdf(paneQuad(s), side * x, y); }
/** Exact axis-aligned bounds of a rounded quad (arcs sampled every 0.25 deg). */
export function quadBounds(q: Quad): { minX: number; maxX: number; minY: number; maxY: number } {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < 4; i++) {
    const { c, r, a0, a1 } = quadCorner(q, i), n = Math.max(2, Math.ceil((a1 - a0) / (Math.PI / 720)));
    for (let k = 0; k <= n; k++) { const f = a0 + (a1 - a0) * k / n, x = c[0] + r * Math.cos(f), y = c[1] + r * Math.sin(f); minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  }
  return { minX, maxX, minY, maxY };
}
