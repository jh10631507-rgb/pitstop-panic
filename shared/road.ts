/**
 * 種子道路生成與查詢。伺服器與客戶端用同一個種子得到完全相同的道路。
 *
 * 道路以弧長 s 參數化：s = 0 是起跑線，s = FINISH_DISTANCE 是終點。
 * heading = 0 時車頭朝 -Z；heading 增加 = 往左轉（朝 -X）。
 */
import { ROAD, RACE } from './config.ts';
import { createRng } from './rng.ts';

export type SegmentType = 'straight' | 'left' | 'right' | 's' | 'up' | 'down';

export interface RoadSegment {
  type: SegmentType;
  /** 起點弧長 */
  s0: number;
  length: number;
  /** 彎道半徑 (m) 或坡度（例如 0.05 = 5%） */
  param: number;
}

export interface Road {
  seed: number;
  straight: boolean;
  segments: RoadSegment[];
  sMin: number;
  sMax: number;
  step: number;
  count: number;
  px: Float64Array;
  py: Float64Array;
  pz: Float64Array;
  heading: Float64Array;
  grade: Float64Array;
  halfWidth: number;
}

export interface RoadPoint {
  x: number; y: number; z: number;
  heading: number;
  grade: number;
  /** 前進方向（水平） */
  fx: number; fz: number;
  /** 右方向（水平） */
  rx: number; rz: number;
}

export function makeRoadPoint(): RoadPoint {
  return { x: 0, y: 0, z: 0, heading: 0, grade: 0, fx: 0, fz: -1, rx: 1, rz: 0 };
}

function curvatureAt(seg: RoadSegment, t: number): number {
  switch (seg.type) {
    case 'left': return 1 / seg.param;
    case 'right': return -1 / seg.param;
    case 's': return (t < 0.5 ? 1 : -1) / seg.param;
    default: return 0;
  }
}

function gradeAt(seg: RoadSegment, t: number): number {
  switch (seg.type) {
    case 'up': return seg.param * Math.sin(Math.PI * t);
    case 'down': return -seg.param * Math.sin(Math.PI * t);
    default: return 0;
  }
}

/** 產生 50 段路段的類型（不含起點前與終點後的直路） */
function planSegments(seed: number, straight: boolean): RoadSegment[] {
  const rng = createRng(seed ^ 0x5eed);
  const segs: RoadSegment[] = [];
  const L = ROAD.SEGMENT_LENGTH;
  const startStraightCount = Math.ceil(ROAD.START_STRAIGHT / L);
  const finishStraightCount = Math.ceil(ROAD.FINISH_STRAIGHT / L);

  // 起點後方
  const preCount = Math.ceil(ROAD.PRE_START / L);
  for (let i = preCount; i > 0; i--) segs.push({ type: 'straight', s0: -i * L, length: L, param: 0 });

  let elevation = ROAD.BASE_ELEVATION;
  let lastCurve: SegmentType | null = null;
  let sameCurveRun = 0;
  const types: SegmentType[] = ['straight', 'left', 'right', 's', 'up', 'down'];
  const weights = [3, 2, 2, 1.5, 1, 1];

  for (let i = 0; i < ROAD.SEGMENT_COUNT; i++) {
    const s0 = i * L;
    let type: SegmentType = 'straight';
    let param = 0;
    const locked = straight || i < startStraightCount || i >= ROAD.SEGMENT_COUNT - finishStraightCount;
    if (!locked) {
      type = rng.pickWeighted(types, weights);
      // 同方向彎道最多連續 2 段
      if ((type === 'left' || type === 'right') && type === lastCurve && sameCurveRun >= 2) {
        type = type === 'left' ? 'right' : 'left';
      }
      if (type === 'up' || type === 'down') {
        param = rng.range(0.04, 0.07);
        const delta = param * L * (2 / Math.PI);
        if (type === 'up' && elevation + delta > ROAD.MAX_ELEVATION) type = 'down';
        else if (type === 'down' && elevation - delta < ROAD.MIN_ELEVATION) type = 'up';
        elevation += (type === 'up' ? 1 : -1) * delta;
      } else if (type === 'left' || type === 'right') {
        param = rng.range(140, 320);
      } else if (type === 's') {
        param = rng.range(110, 200);
      }
    }
    if (type === 'left' || type === 'right') {
      sameCurveRun = type === lastCurve ? sameCurveRun + 1 : 1;
      lastCurve = type;
    }
    segs.push({ type, s0, length: L, param });
  }

  // 終點後緩衝
  const runCount = Math.ceil(ROAD.RUNOUT / L);
  for (let i = 0; i < runCount; i++) {
    segs.push({ type: 'straight', s0: RACE.FINISH_DISTANCE + i * L, length: L, param: 0 });
  }
  return segs;
}

export function generateRoad(seed: number, opts: { straight?: boolean } = {}): Road {
  const straight = !!opts.straight;
  const segments = planSegments(seed, straight);
  const sMin = segments[0].s0;
  const last = segments[segments.length - 1];
  const sMax = last.s0 + last.length;
  const step = ROAD.SAMPLE_STEP;
  const count = Math.round((sMax - sMin) / step) + 1;
  const px = new Float64Array(count);
  const py = new Float64Array(count);
  const pz = new Float64Array(count);
  const heading = new Float64Array(count);
  const grade = new Float64Array(count);

  // 從 s = 0（起跑線，原點）往前後兩個方向積分，讓起跑線剛好在世界原點。
  const segAt = (s: number): RoadSegment => {
    let idx = Math.floor((s - sMin) / ROAD.SEGMENT_LENGTH);
    if (idx < 0) idx = 0;
    if (idx >= segments.length) idx = segments.length - 1;
    return segments[idx];
  };
  const kappa = (s: number): number => {
    const seg = segAt(s);
    return curvatureAt(seg, (s - seg.s0) / seg.length);
  };
  const gradeFn = (s: number): number => {
    const seg = segAt(s);
    return gradeAt(seg, (s - seg.s0) / seg.length);
  };

  const i0 = Math.round((0 - sMin) / step);
  px[i0] = 0; py[i0] = ROAD.BASE_ELEVATION; pz[i0] = 0; heading[i0] = 0; grade[i0] = gradeFn(0);
  // 往前
  for (let i = i0 + 1; i < count; i++) {
    const sPrev = sMin + (i - 1) * step;
    const sMid = sPrev + step * 0.5;
    const hMid = heading[i - 1] + kappa(sMid) * step * 0.5;
    heading[i] = heading[i - 1] + kappa(sMid) * step;
    px[i] = px[i - 1] - Math.sin(hMid) * step;
    pz[i] = pz[i - 1] - Math.cos(hMid) * step;
    py[i] = py[i - 1] + gradeFn(sMid) * step;
    grade[i] = gradeFn(sPrev + step);
  }
  // 往後
  for (let i = i0 - 1; i >= 0; i--) {
    const sNext = sMin + (i + 1) * step;
    const sMid = sNext - step * 0.5;
    const hMid = heading[i + 1] - kappa(sMid) * step * 0.5;
    heading[i] = heading[i + 1] - kappa(sMid) * step;
    px[i] = px[i + 1] + Math.sin(hMid) * step;
    pz[i] = pz[i + 1] + Math.cos(hMid) * step;
    py[i] = py[i + 1] - gradeFn(sMid) * step;
    grade[i] = gradeFn(sMin + i * step);
  }

  return { seed, straight, segments, sMin, sMax, step, count, px, py, pz, heading, grade, halfWidth: ROAD.HALF_WIDTH };
}

/** 取得弧長 s 的道路中心點（線性插值） */
export function roadSample(road: Road, s: number, out: RoadPoint): RoadPoint {
  let f = (s - road.sMin) / road.step;
  if (f < 0) f = 0;
  if (f > road.count - 1.000001) f = road.count - 1.000001;
  const i = Math.floor(f);
  const t = f - i;
  out.x = road.px[i] + (road.px[i + 1] - road.px[i]) * t;
  out.y = road.py[i] + (road.py[i + 1] - road.py[i]) * t;
  out.z = road.pz[i] + (road.pz[i + 1] - road.pz[i]) * t;
  out.heading = road.heading[i] + (road.heading[i + 1] - road.heading[i]) * t;
  out.grade = road.grade[i] + (road.grade[i + 1] - road.grade[i]) * t;
  const sh = Math.sin(out.heading), ch = Math.cos(out.heading);
  out.fx = -sh; out.fz = -ch;
  out.rx = ch; out.rz = -sh;
  return out;
}

export interface RoadProjection { s: number; lateral: number; height: number; grade: number; heading: number }

export function makeProjection(): RoadProjection {
  return { s: 0, lateral: 0, height: 0, grade: 0, heading: 0 };
}

const tmpPt = makeRoadPoint();

/**
 * 把世界座標 (x, z) 投影到道路中心線。hintS 是上一次的 s（車輛連續移動時只需局部搜尋）。
 * lateral > 0 表示在道路右側。
 */
export function roadProject(road: Road, x: number, z: number, hintS: number, out: RoadProjection): RoadProjection {
  const { px, pz, sMin, step, count } = road;
  let best = -1;
  let bestD = Infinity;
  const center = Math.round((hintS - sMin) / step);
  const window = 16;
  let lo = center - window, hi = center + window;
  if (lo < 0) lo = 0;
  if (hi > count - 1) hi = count - 1;
  if (lo <= hi) {
    for (let i = lo; i <= hi; i++) {
      const dx = x - px[i], dz = z - pz[i];
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    }
  }
  // 提示值偏差太大（瞬移、初始化）時做全域粗搜尋
  if (best < 0 || best === lo || best === hi) {
    if (bestD > 64 || best < 0) {
      for (let i = 0; i < count; i += 4) {
        const dx = x - px[i], dz = z - pz[i];
        const d = dx * dx + dz * dz;
        if (d < bestD) { bestD = d; best = i; }
      }
      const a = Math.max(0, best - 4), b = Math.min(count - 1, best + 4);
      for (let i = a; i <= b; i++) {
        const dx = x - px[i], dz = z - pz[i];
        const d = dx * dx + dz * dz;
        if (d < bestD) { bestD = d; best = i; }
      }
    }
  }
  // 沿切線細化
  const h = road.heading[best];
  const fx = -Math.sin(h), fz = -Math.cos(h);
  let s = sMin + best * step + ((x - px[best]) * fx + (z - pz[best]) * fz);
  if (s < road.sMin) s = road.sMin;
  if (s > road.sMax) s = road.sMax;
  roadSample(road, s, tmpPt);
  out.s = s;
  out.lateral = (x - tmpPt.x) * tmpPt.rx + (z - tmpPt.z) * tmpPt.rz;
  out.height = tmpPt.y;
  out.grade = tmpPt.grade;
  out.heading = tmpPt.heading;
  return out;
}

/** 找出 s 所在路段 */
export function segmentAt(road: Road, s: number): RoadSegment {
  let idx = Math.floor((s - road.sMin) / ROAD.SEGMENT_LENGTH);
  if (idx < 0) idx = 0;
  if (idx >= road.segments.length) idx = road.segments.length - 1;
  return road.segments[idx];
}
