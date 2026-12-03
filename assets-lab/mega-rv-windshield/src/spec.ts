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
  width: number; height: number;
  cornerRadius: number;        // outer rounded corners of the opening
  innerCornerRadius: number;   // pane corners at the centre divider
  dividerGap: number;          // total gap between the two panes (glass edges at +-gap/2)
  tiltDeg: number;             // backward tilt of the glass plane
  bowX: number; bowY: number;  // outward bulge of glass surface at centre (m)
  glassThickness: number;
  sealWidth: number;           // seal body width measured inward from glass edge
  frameLip: number;            // visible outer-frame lip width
  dividerStemHalf: number; dividerCapHalf: number;
  fritWidth: number;           // black frit band width on glass
}
export const DEFAULT_OPENING: OpeningSpec = {
  id: 'OPENING_PROVISIONAL_V1', provisional: true,
  width: 2.4, height: 1.2, cornerRadius: 0.11, innerCornerRadius: 0.04, dividerGap: 0.04,
  tiltDeg: 12, bowX: 0.03, bowY: 0.008, glassThickness: 0.007, sealWidth: 0.031, frameLip: 0.008,
  dividerStemHalf: 0.0192, dividerCapHalf: 0.0235, fritWidth: 0.045,
};
export type Side = 1 | -1; // +1 = L (+X), -1 = R (-X)

/** Surface z (mid-surface of glass) at plane position (x,y). 0 on the straight outline edges' centre lines. */
export function bow(s: OpeningSpec, x: number, y: number): number {
  const hw = s.width / 2, hh = s.height / 2;
  return s.bowX * (1 - (x / hw) ** 2) + s.bowY * (1 - (y / hh) ** 2);
}

/** Signed distance (m) to rounded box; per-corner radii chosen by quadrant. negative = inside. */
export function sdRoundBox(px: number, py: number, hx: number, hy: number, r: number): number {
  const qx = Math.abs(px) - (hx - r), qy = Math.abs(py) - (hy - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
/** Signed distance to the full opening outline (2.4 x 1.2 rounded rect). */
export function windowSdf(s: OpeningSpec, x: number, y: number): number {
  return sdRoundBox(x, y, s.width / 2, s.height / 2, s.cornerRadius);
}
/** Signed distance to one pane outline (inner corners radius innerCornerRadius, outer corners cornerRadius). */
export function paneSdf(s: OpeningSpec, side: Side, x: number, y: number): number {
  const g = s.dividerGap / 2, hw = s.width / 2, hh = s.height / 2;
  const cx = side * (g + hw) / 2, hx = (hw - g) / 2;
  const lx = (x - cx) * side;                  // +ve = toward outer edge
  const r = lx > 0 ? s.cornerRadius : s.innerCornerRadius;
  return sdRoundBox(x - cx, y, hx, hh, r);
}
