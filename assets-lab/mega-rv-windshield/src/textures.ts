import * as THREE from 'three';
import { OpeningSpec, paneQuad, quadInset } from './spec.ts';
import { makeRng } from './rng.ts';

export type DamageState = 'Clean' | 'Dirty' | 'Scratched' | 'Cracked' | 'Broken';
export const DAMAGE_STATES: DamageState[] = ['Clean', 'Dirty', 'Scratched', 'Cracked', 'Broken'];
export type Quality = 'desktop' | 'mobile';

export interface WindshieldTextures {
  glassMap: THREE.CanvasTexture;     // RGB colour: frit, dirt tint, cracks
  glassRough: THREE.CanvasTexture;   // G = roughness multiplier
  glassAlpha: THREE.CanvasTexture;   // R = frit opacity mask, G = glass opacity mask (0 = hole)
  detailMap: THREE.CanvasTexture;    // shared grey wear/dust map for seals + frames
  rubberGlow: THREE.CanvasTexture;   // emissive sun-faded crest highlight for the rubber seal (v-banded)
  size: { glass: [number, number]; detail: number };
  repaint(p: PaintParams): void;
  resize(q: Quality): void;
  dispose(): void;
}
export interface PaintParams { state: DamageState; dirt: number; quality: Quality; seed: number; spec: OpeningSpec; damageOrigin: [number, number] }

function canvasOf(w: number, h: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof document !== 'undefined') { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  return new OffscreenCanvas(w, h);
}
type Ctx = CanvasRenderingContext2D;
const ctxOf = (c: HTMLCanvasElement | OffscreenCanvas) => c.getContext('2d') as Ctx;

/** px <-> plane-metre helpers for the glass canvas (u = x/width, v = y/height, v up). */
function mkMap(spec: OpeningSpec, W: number, H: number) {
  return { px: (x: number) => (x + spec.width / 2) / spec.width * W, py: (y: number) => H - (y + spec.height / 2) / spec.height * H, k: W / spec.width };
}
function paneClip(ctx: Ctx, spec: OpeningSpec, W: number, H: number, inset: number) {
  const m = mkMap(spec, W, H), q = quadInset(paneQuad(spec), inset);
  for (const sd of [1, -1]) {
    // rounded polygon via arcTo; mirror x for the -X pane (and reverse so the path stays consistent)
    const P = q.P.map(([x, y]) => [m.px(sd * x), m.py(y)]), R = q.R.map(r => r * m.k);
    const mid = (a: number[], b: number[]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const st = mid(P[3], P[0]); ctx.moveTo(st[0], st[1]);
    for (const i of [0, 1, 2, 3]) { const n = P[(i + 1) % 4]; ctx.arcTo(P[i][0], P[i][1], n[0], n[1], R[i]); }
    ctx.closePath();
  }
}

function drawScratches(ctx: Ctx, p: PaintParams, W: number, H: number, m: { px(x: number): number; py(y: number): number; k: number }, color: string, amount: number, pass: number) {
  const r = makeRng(p.seed ^ 0x77aa11), hh = p.spec.height / 2, ws = W / 512;
  ctx.save(); ctx.lineCap = 'round';
  // random fine scratches
  ctx.strokeStyle = color; ctx.lineWidth = 1.5 * ws;
  for (let i = 0, n = Math.floor(90 * amount); i < n; i++) { const x = r() * W, y = r() * H, a = (r() - 0.5) * 1.1, l = (14 + r() * 60) * ws; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l * 0.7); ctx.stroke(); }
  // wiper scuff arcs (concentric fans around both wiper pivots) + frosted haze bands in the roughness pass
  for (const sx of [0.55, -0.55]) {
    const cx = m.px(sx), cy = m.py(-hh + 0.02);
    for (let k = 0, n = Math.floor(14 * amount); k < n; k++) {
      const R = (0.18 + r() * 0.5) * m.k, a0 = -Math.PI * (0.92 - r() * 0.15), a1 = a0 + Math.PI * (0.2 + r() * 0.35);
      ctx.lineWidth = (pass === 2 ? 5 : 1.8) * ws; ctx.globalAlpha = pass === 2 ? 0.5 : 0.65; ctx.beginPath(); ctx.arc(cx, cy, R, a0, a1); ctx.stroke();
    }
  }
  ctx.restore();
}
function drawCrack(ctx: Ctx, rnd: () => number, ox: number, oy: number, arms: number, len: number, w: number, rings: number) {
  for (let a = 0; a < arms; a++) {
    let ang = (a / arms) * Math.PI * 2 + (rnd() - 0.5) * 0.5, x = ox, y = oy; const L = len * (0.4 + rnd() * 0.6);
    ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x, y);
    for (let s = 0, n = 10; s < n; s++) { ang += (rnd() - 0.5) * 0.45; x += Math.cos(ang) * L / n; y += Math.sin(ang) * L / n; ctx.lineTo(x, y);
      if (rnd() < 0.18) { const bx = x + Math.cos(ang + 0.9) * L * 0.18, by = y + Math.sin(ang + 0.9) * L * 0.18; ctx.moveTo(x, y); ctx.lineTo(bx, by); ctx.moveTo(x, y); } }
    ctx.stroke();
  }
  for (let r = 1; r <= rings; r++) {
    const R = len * 0.12 * r; ctx.lineWidth = w * 0.7; ctx.beginPath();
    for (let a = 0; a <= 12; a++) { const t = (a / 12) * Math.PI * 2, rr = R * (0.85 + rnd() * 0.3); const px = ox + Math.cos(t) * rr, py = oy + Math.sin(t) * rr; a ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
    ctx.stroke();
  }
}

export function createWindshieldTextures(spec: OpeningSpec, quality: Quality, seed: number): WindshieldTextures {
  const gW = quality === 'desktop' ? 512 : 256, gH = gW / 2, dS = quality === 'desktop' ? 256 : 128;
  const cMap = canvasOf(gW, gH), cRough = canvasOf(gW, gH), cAlpha = canvasOf(gW, gH), cDetail = canvasOf(dS, dS);
  const mk = (c: HTMLCanvasElement | OffscreenCanvas) => { const t = new THREE.CanvasTexture(c as HTMLCanvasElement); t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t; };
  const cGlow = canvasOf(8, 64); const rubberGlow = mk(cGlow); rubberGlow.generateMipmaps = false; rubberGlow.minFilter = THREE.LinearFilter; rubberGlow.colorSpace = THREE.SRGBColorSpace;
  { const g = ctxOf(cGlow); g.fillStyle = '#000'; g.fillRect(0, 0, 8, 64); const gr = g.createLinearGradient(0, 0, 0, 64); gr.addColorStop(0.2, '#000'); gr.addColorStop(0.5, '#fff'); gr.addColorStop(0.8, '#000'); g.fillStyle = gr; g.fillRect(0, 0, 8, 64); rubberGlow.needsUpdate = true; }
  const glassMap = mk(cMap), glassRough = mk(cRough), glassAlpha = mk(cAlpha), detailMap = mk(cDetail);
  glassMap.colorSpace = THREE.SRGBColorSpace;
  detailMap.wrapS = detailMap.wrapT = THREE.RepeatWrapping; detailMap.colorSpace = THREE.SRGBColorSpace;
  const size = { glass: [gW, gH] as [number, number], detail: dS };

  function repaint(p: PaintParams) {
    const W = cMap.width, H = cMap.height, m = mkMap(p.spec, W, H);
    const rnd = makeRng(p.seed ^ 0x9e3779b9), rnd2 = makeRng(p.seed ^ 0x51ed270b);
    const dirt = Math.min(1, Math.max(p.dirt, p.state === 'Dirty' ? 0.7 : 0));
    const hw = p.spec.width / 2, hh = p.spec.height / 2;
    const frit = p.spec.fritWidth;
    const [dox, doy] = [m.px(p.damageOrigin[0]), m.py(p.damageOrigin[1])];
    const scratched = p.state !== 'Clean' && p.state !== 'Dirty';
    const cracked = p.state === 'Cracked' || p.state === 'Broken';

    // ---------- colour map ----------
    const c1 = ctxOf(cMap); c1.setTransform(1, 0, 0, 1, 0, 0); c1.globalCompositeOperation = 'source-over';
    c1.fillStyle = '#ffffff'; c1.fillRect(0, 0, W, H);
    // dirt: grime concentrated at borders / bottom, wiper arcs stay cleaner
    if (dirt > 0.001) {
      const dc = canvasOf(W, H), d = ctxOf(dc);
      d.fillStyle = `rgba(150,140,125,${0.06 + 0.2 * dirt})`; d.fillRect(0, 0, W, H);
      const gr = d.createLinearGradient(0, H, 0, 0); gr.addColorStop(0, `rgba(96,82,60,${0.55 * dirt})`); gr.addColorStop(0.35, 'rgba(96,82,60,0)'); d.fillStyle = gr; d.fillRect(0, 0, W, H);
      for (let i = 0, n = Math.floor(140 * dirt); i < n; i++) { const x = rnd() * W, y = rnd() * H, r = (2 + rnd() * 9) * (W / 512); d.fillStyle = `rgba(104,92,70,${0.05 + 0.12 * rnd() * dirt})`; d.beginPath(); d.arc(x, y, r, 0, 7); d.fill(); }
      // edge grime
      d.globalCompositeOperation = 'source-over'; d.lineWidth = 0.09 * m.k; d.strokeStyle = `rgba(80,68,50,${0.45 * dirt})`; d.beginPath(); paneClip(d as Ctx, p.spec, W, H, 0.0); d.stroke();
      // water streaks
      for (let i = 0, n = Math.floor(26 * dirt); i < n; i++) { const x = rnd() * W, y = rnd() * H * 0.6, l = (10 + rnd() * 50) * (H / 256); d.strokeStyle = `rgba(150,140,120,${0.12 * dirt})`; d.lineWidth = 1; d.beginPath(); d.moveTo(x, y); d.lineTo(x + (rnd() - 0.5) * 3, y + l); d.stroke(); }
      // wiper-cleaned sweeps (two fans from the bottom wiper pivots)
      d.globalCompositeOperation = 'destination-out'; d.fillStyle = 'rgba(0,0,0,0.30)';
      for (const sx of [0.55, -0.55]) { const cx = m.px(sx), cy = m.py(-hh + 0.02), R = 0.62 * m.k; d.beginPath(); d.moveTo(cx, cy); d.arc(cx, cy, R, -Math.PI * (sx > 0 ? 0.95 : 0.55) , -Math.PI * (sx > 0 ? 0.45 : 0.05)); d.closePath(); d.fill(); }
      c1.drawImage(dc as CanvasImageSource, 0, 0);
    }
    // scratches + wiper-scuff arcs
    if (scratched) drawScratches(c1, p, W, H, m, 'rgba(60,64,66,0.6)', p.state === 'Scratched' ? 1 : 0.4, 1);
    if (cracked) { c1.strokeStyle = 'rgba(40,46,52,0.85)'; drawCrack(c1, rnd2, dox, doy, p.state === 'Broken' ? 16 : 9, 0.55 * m.k, 1.0 + (W / 512), p.state === 'Broken' ? 4 : 2); }
    // reserved clear patch (top-left corner texels) sampled by the glass edge wall
    c1.fillStyle = '#f2fafe'; c1.fillRect(0, 0, 12 * (W / 512), 12 * (W / 512)); // greenish thick-glass edge tint
    c1.globalAlpha = 1;
    glassMap.needsUpdate = true;

    // ---------- roughness (G multiplier of material.roughness) ----------
    const c2 = ctxOf(cRough); const base = p.quality === 'desktop' ? 0.18 : 0.30;
    c2.fillStyle = grey(base + 0.6 * 0.4 * dirt); c2.fillRect(0, 0, W, H);
    const edgePatchRough = () => { c2.fillStyle = grey(0.8); c2.fillRect(0, 0, 12 * (W / 512), 12 * (W / 512)); };
    if (dirt > 0.001) for (let i = 0, n = Math.floor(80 * dirt); i < n; i++) { c2.fillStyle = `rgba(255,255,255,${0.06 * dirt})`; c2.beginPath(); c2.arc(rnd() * W, rnd() * H, 3 + rnd() * 10, 0, 7); c2.fill(); }
    if (scratched) drawScratches(c2, p, W, H, m, 'rgba(255,255,255,0.85)', p.state === 'Scratched' ? 1 : 0.4, 2);
    if (cracked) { c2.strokeStyle = 'rgba(255,255,255,0.9)'; drawCrack(c2, makeRng(p.seed ^ 0x51ed270b), dox, doy, p.state === 'Broken' ? 16 : 9, 0.55 * m.k, 2.0 + (W / 512), p.state === 'Broken' ? 4 : 2); }
    edgePatchRough(); glassRough.needsUpdate = true;

    // ---------- alpha mask: R = opaque frit mask, G = glass opacity ----------
    const c3 = ctxOf(cAlpha); c3.fillStyle = '#00ffff'; c3.fillRect(0, 0, W, H); // R=0,G=255
    if (p.state === 'Broken') { // missing shards -> holes (R=0,G=0)
      c3.fillStyle = '#000'; const r4 = makeRng(p.seed ^ 0xbadc0de);
      for (let s = 0; s < 7; s++) { const a0 = r4() * Math.PI * 2, rr = (0.05 + r4() * 0.16) * m.k, cx = dox + Math.cos(a0) * rr * 0.9, cy = doy + Math.sin(a0) * rr * 0.9; c3.beginPath();
        const n = 5 + Math.floor(r4() * 3); for (let i = 0; i < n; i++) { const t = (i / n) * Math.PI * 2 + a0, r = rr * (0.45 + r4() * 0.6); const x = cx + Math.cos(t) * r, y = cy + Math.sin(t) * r; i ? c3.lineTo(x, y) : c3.moveTo(x, y); } c3.closePath(); c3.fill(); }
    }
    c3.fillStyle = '#00ffff'; c3.fillRect(0, 0, 12 * (W / 512), 12 * (W / 512)); // edge patch (opacity handled in shader)
    glassAlpha.needsUpdate = true;

    // ---------- detail atlas (seals / frames) ----------
    const c4 = ctxOf(cDetail), D = cDetail.width, r5 = makeRng(p.seed ^ 0xd37a11);
    c4.fillStyle = grey(0.96 - 0.12 * dirt); c4.fillRect(0, 0, D, D);
    for (let i = 0, n = 500; i < n; i++) { const v = 0.82 + r5() * 0.16; c4.fillStyle = grey(v); c4.globalAlpha = 0.35; c4.fillRect(r5() * D, r5() * D, 1 + r5() * 3, 1 + r5() * 3); }
    c4.globalAlpha = 1; // edge wear along v borders
    c4.fillStyle = 'rgba(255,255,255,0.18)'; c4.fillRect(0, 0, D, 3); c4.fillRect(0, D - 3, D, 3);
    for (let i = 0, n = 60 + Math.floor(100 * dirt); i < n; i++) { c4.fillStyle = `rgba(120,108,88,${0.05 + 0.08 * dirt})`; c4.beginPath(); c4.arc(r5() * D, r5() * D, 2 + r5() * 8, 0, 7); c4.fill(); }
    detailMap.needsUpdate = true;
  }
  function resize(q: Quality) {
    const w = q === 'desktop' ? 512 : 256, d = q === 'desktop' ? 256 : 128;
    for (const c of [cMap, cRough, cAlpha]) { c.width = w; c.height = w / 2; }
    cDetail.width = cDetail.height = d; size.glass = [w, w / 2]; size.detail = d;
    for (const t of [glassMap, glassRough, glassAlpha, detailMap]) t.dispose(); // free the old-size GPU copy; same texture object is re-uploaded
  }
  return {
    glassMap, glassRough, glassAlpha, detailMap, rubberGlow, size, repaint, resize,
    dispose() { for (const t of [glassMap, glassRough, glassAlpha, detailMap, rubberGlow]) t.dispose(); },
  };
}
const grey = (v: number) => { const c = Math.round(Math.min(1, Math.max(0, v)) * 255); return `rgb(${c},${c},${c})`; };
