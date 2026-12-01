/// <reference lib="webworker" />
/** 在背景執行緒建立路段網格，主執行緒只負責上傳到 GPU（避免 120 fps 掉幀） */
import { generateRoad } from '../../shared/road.ts';
import type { Road } from '../../shared/road.ts';
import { buildChunk } from './worldGeometry.ts';

let road: Road | null = null;

self.onmessage = (ev: MessageEvent) => {
  const m = ev.data as { type: 'init'; seed: number; straight: boolean } | { type: 'build'; index: number; detail: number };
  if (m.type === 'init') {
    road = generateRoad(m.seed, { straight: m.straight });
    return;
  }
  if (m.type === 'build' && road) {
    const res = buildChunk(road, m.index, m.detail);
    (self as unknown as Worker).postMessage({ type: 'chunk', ...res }, [res.data]);
  }
};
