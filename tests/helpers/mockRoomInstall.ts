/** 瀏覽器端：把模擬的 room 能力裝到 window.claude（e2e 測試用 esbuild 打包成 IIFE 後注入） */
import { createMockRoomApi } from './mockRoom.ts';

const api = createMockRoomApi({ latencyMs: 40, jitterMs: 30 });
const g = globalThis as unknown as Record<string, unknown>;
g.__mockRoom = api;
g.claude = {
  use: (name: string) => new Promise((resolve) => setTimeout(() => resolve(name === 'room' ? api : null), 30)),
};
