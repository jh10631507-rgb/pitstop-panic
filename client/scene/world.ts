/**
 * 世界：路段（背景執行緒建立）、地面、距離門架招牌。依車輛位置載入前方、卸載後方。
 */
import type { Renderer, GpuMesh, TexMesh, Camera } from '../render/gl.ts';
import { quadVerts } from '../render/gl.ts';
import { MeshBuilder } from '../render/mesh.ts';
import { m4, m4fromTRS } from '../render/mat4.ts';
import { generateRoad } from '../../shared/road.ts';
import type { Road } from '../../shared/road.ts';
import { buildChunk, chunkCount, chunkIndexAt, signPlacements, CHUNK_LENGTH } from './worldGeometry.ts';
import type { ChunkResult, SignPlacement } from './worldGeometry.ts';

interface Chunk {
  mesh: GpuMesh;
  origin: [number, number, number];
  s0: number;
}

const AHEAD = 950;
const BEHIND = 160;

export class World {
  readonly road: Road;
  private renderer: Renderer;
  private worker: Worker | null = null;
  private chunks = new Map<number, Chunk>();
  private pending = new Set<number>();
  private detail: number;
  private ground: GpuMesh;
  private signs: { place: SignPlacement; mesh: TexMesh }[] = [];
  private signTex: WebGLTexture | null = null;
  private model = m4();
  private disposed = false;
  private total: number;

  constructor(renderer: Renderer, seed: number, straight: boolean, detail: number) {
    this.renderer = renderer;
    this.detail = detail;
    this.road = generateRoad(seed, { straight });
    this.total = chunkCount(this.road);
    try {
      // 絕對路徑：正式版建置時會改寫成 .js（tools/build.ts）
      this.worker = new Worker(new URL('/client/scene/worldWorker.ts', window.location.href), { type: 'module' });
      this.worker.onmessage = (ev: MessageEvent) => this.onChunk(ev.data as ChunkResult);
      this.worker.onerror = () => { this.worker?.terminate(); this.worker = null; this.pending.clear(); };
      this.worker.postMessage({ type: 'init', seed, straight });
    } catch {
      this.worker = null;
    }
    const g = new MeshBuilder();
    g.setColor('#39415a');
    g.quad([-4000, 0, 4000], [4000, 0, 4000], [4000, 0, -4000], [-4000, 0, -4000]);
    this.ground = renderer.createMesh(g.build());
    this.buildSigns();
  }

  private onChunk(r: ChunkResult): void {
    this.pending.delete(r.index);
    if (this.disposed || this.chunks.has(r.index)) return;
    const mesh = this.renderer.createMesh({ data: r.data, count: r.count, center: r.center, radius: r.radius });
    this.chunks.set(r.index, { mesh, origin: r.origin, s0: r.s0 });
  }

  /** 同步建立（沒有 Worker 時，或開場需要立即顯示的路段） */
  private buildNow(index: number): void {
    const r = buildChunk(this.road, index, this.detail);
    this.onChunk(r);
  }

  /** 依目前弧長載入/卸載路段；sync = 立即建立最近的幾段（開場用） */
  update(s: number, sync = false): void {
    const first = Math.max(0, chunkIndexAt(this.road, s - BEHIND));
    const last = Math.min(this.total - 1, chunkIndexAt(this.road, s + AHEAD));
    const here = chunkIndexAt(this.road, s);
    for (let i = first; i <= last; i++) {
      if (this.chunks.has(i) || this.pending.has(i)) continue;
      const urgent = sync && Math.abs(i - here) <= 3;
      if (this.worker && !urgent) {
        this.pending.add(i);
        this.worker.postMessage({ type: 'build', index: i, detail: this.detail });
      } else if (urgent || !this.worker) {
        // 沒有 Worker：每幀最多同步建一段，避免卡頓
        this.buildNow(i);
        if (!urgent) break;
      }
    }
    for (const [i, c] of this.chunks) {
      if (i < first - 1 || i > last + 1) {
        this.renderer.deleteMesh(c.mesh);
        this.chunks.delete(i);
      }
    }
  }

  /** 目前位置附近的路段是否已載入 */
  isReady(s: number): boolean {
    const here = chunkIndexAt(this.road, s);
    for (let i = Math.max(0, here - 1); i <= Math.min(this.total - 1, here + 3); i++) if (!this.chunks.has(i)) return false;
    return true;
  }

  private buildSigns(): void {
    const places = signPlacements(this.road);
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 1024;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const cellW = 512, cellH = 128;
    places.forEach((p, i) => {
      const cx = (i % 2) * cellW, cy = Math.floor(i / 2) * cellH;
      const finish = p.label === 'FINISH' || p.label === 'START';
      ctx.fillStyle = finish ? '#1d1e21' : '#1f6e43';
      ctx.fillRect(cx + 4, cy + 4, cellW - 8, cellH - 8);
      ctx.strokeStyle = '#f4f2ec';
      ctx.lineWidth = 6;
      ctx.strokeRect(cx + 14, cy + 14, cellW - 28, cellH - 28);
      ctx.fillStyle = finish ? '#ffc72c' : '#f4f2ec';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (p.label === 'FINISH') {
        ctx.font = '900 64px "PP Display", "PP CJK Black", sans-serif';
        ctx.fillText('終點  FINISH', cx + cellW / 2, cy + cellH / 2 + 4);
      } else if (p.label === 'START') {
        ctx.font = '900 64px "PP Display", "PP CJK Black", sans-serif';
        ctx.fillText('起點  START', cx + cellW / 2, cy + cellH / 2 + 4);
      } else {
        ctx.font = '400 74px "PP Display", sans-serif';
        ctx.fillText(p.label, cx + cellW / 2 + 40, cy + cellH / 2 + 4);
        ctx.font = '900 34px "PP CJK Black", sans-serif';
        ctx.fillText('終點', cx + 96, cy + cellH / 2 + 2);
      }
      const u0 = cx / 1024, v0 = cy / 1024, u1 = (cx + cellW) / 1024, v1 = (cy + cellH) / 1024;
      this.signs.push({ place: p, mesh: this.renderer.createTexMesh(quadVerts(8, 2, u0, v0, u1, v1)) });
    });
    this.signTex = this.renderer.createTexture(canvas, true);
  }

  draw(cam: Camera): void {
    const r = this.renderer;
    // 地面（跟著相機水平移動）
    m4fromTRS(this.model, 0, -cam.y, 0, 0, 0, 0);
    r.draw(this.ground, this.model, null);
    for (const c of this.chunks.values()) {
      const tx = c.origin[0] - cam.x, ty = c.origin[1] - cam.y, tz = c.origin[2] - cam.z;
      const m = c.mesh;
      const cx = tx + m.center[0], cy = ty + m.center[1], cz = tz + m.center[2];
      if (!r.sphereVisible(cx, cy, cz, m.radius)) continue;
      if (Math.hypot(cx, cz) - m.radius > cam.far) continue;
      m4fromTRS(this.model, tx, ty, tz, 0, 0, 0);
      r.draw(m, this.model, null);
    }
  }

  drawSigns(cam: Camera): void {
    if (!this.signTex) return;
    const r = this.renderer;
    for (const s of this.signs) {
      const p = s.place;
      const tx = p.x - cam.x, ty = p.y - cam.y, tz = p.z - cam.z;
      if (tx * tx + tz * tz > 700 * 700) continue;
      if (!r.sphereVisible(tx, ty, tz, 5)) continue;
      m4fromTRS(this.model, tx, ty, tz, 0, p.heading, 0);
      r.drawTex(s.mesh, this.model, this.signTex, [1, 1, 1, 1], 0, false);
    }
  }

  get loadedCount(): number {
    return this.chunks.size;
  }

  dispose(): void {
    this.disposed = true;
    this.worker?.terminate();
    this.worker = null;
    for (const c of this.chunks.values()) this.renderer.deleteMesh(c.mesh);
    this.chunks.clear();
    this.renderer.deleteMesh(this.ground);
  }
}

export { CHUNK_LENGTH };
