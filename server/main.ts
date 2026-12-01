/**
 * PITSTOP PANIC 伺服器入口：同一個 Node 程序提供靜態檔案與 WebSocket（/ws）。
 *
 *   npm run dev          開發模式（即時轉譯 TS，允許開發選項）
 *   npm start            正式模式（需先 npm run build）
 *   PORT=8080 HOST=0.0.0.0 HTTPS_KEY=... HTTPS_CERT=...
 */
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { randomInt, randomBytes } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { NET } from '../shared/config.ts';
import { acceptUpgrade } from './ws.ts';
import { createStaticHandler } from './static.ts';
import { Lobby } from './lobby.ts';
import type { MatchRecord } from './room.ts';

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const dev = args.includes('--dev') || process.env.PITSTOP_DEV === '1';
const quiet = args.includes('--quiet');
const portArg = args.find((a: string) => a.startsWith('--port='));
const port = Number(portArg ? portArg.split('=')[1] : process.env.PORT ?? 8080);
const host = process.env.HOST ?? '0.0.0.0';
const distRoot = join(projectRoot, 'dist', 'public');
const matchDir = process.env.PITSTOP_MATCH_DIR ?? join(projectRoot, 'logs', 'matches');

function log(msg: string): void {
  if (quiet) return;
  const t = new Date().toISOString().slice(11, 19);
  console.log(`[${t}] ${msg}`);
}

if (!dev && !existsSync(join(distRoot, 'client', 'index.html'))) {
  console.error('找不到 dist/public。請先執行 npm run build，或用 npm run dev 啟動開發模式。');
  process.exit(1);
}

function writeMatchLog(rec: MatchRecord): void {
  try {
    mkdirSync(matchDir, { recursive: true });
    const name = `${rec.startedAt.replace(/[:.]/g, '-')}-${rec.code}.json`;
    writeFileSync(join(matchDir, name), JSON.stringify({ ...rec, simulated: false, protocol: 1 }, null, 2));
  } catch (e) {
    log(`match log write failed: ${(e as Error).message}`);
  }
}

const lobby = new Lobby({
  dev,
  now: () => Date.now(),
  randomInt: (n) => randomInt(n),
  randomToken: () => randomBytes(16).toString('hex'),
  randomSeed: () => randomInt(0, 2 ** 32 - 1),
  log,
  onMatchEnd: writeMatchLog,
});

const serveStatic = createStaticHandler({ dev, projectRoot, distRoot });

async function onRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = req.url ?? '/';
  if (url.startsWith('/healthz')) {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: true, dev, rooms: lobby.rooms.size, players: lobby.playerCount, loop: loopStats }));
    return;
  }
  if (await serveStatic(req, res)) return;
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
}

const httpsKey = process.env.HTTPS_KEY;
const httpsCert = process.env.HTTPS_CERT;
const server = httpsKey && httpsCert
  ? createHttpsServer({ key: readFileSync(httpsKey), cert: readFileSync(httpsCert) }, onRequest)
  : createHttpServer(onRequest);

server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
  const path = (req.url ?? '').split('?')[0];
  if (path !== '/ws') { socket.destroy(); return; }
  acceptUpgrade(req, socket, head, NET.MAX_MESSAGE_BYTES, (conn) => {
    const link = {
      sendJson: (m: unknown) => conn.sendText(JSON.stringify(m)),
      sendBinary: (d: Uint8Array) => conn.sendBinary(d),
      bufferedAmount: () => conn.bufferedAmount,
      close: (code?: number, reason?: string) => conn.close(code, reason),
    };
    const h = lobby.connect(link);
    conn.handlers = { onText: h.onText, onBinary: h.onBinary, onClose: () => h.onClose() };
  });
});

// ── 30 Hz 固定步長迴圈（自我校正，落後太多時重新對齊） ──
const TICK_MS = 1000 / NET.SIM_HZ;
let next = performance.now();
let running = true;
/** 迴圈健康度：tick 總數、落後太多而重新對齊的次數、最長單次 tick 耗時 */
const loopStats = { ticks: 0, resyncs: 0, maxTickMs: 0 };
function loop(): void {
  if (!running) return;
  const now = performance.now();
  let n = 0;
  while (now >= next && n < 4) {
    const t0 = performance.now();
    lobby.tick();
    loopStats.maxTickMs = Math.max(loopStats.maxTickMs, performance.now() - t0);
    loopStats.ticks++;
    next += TICK_MS;
    n++;
  }
  if (now - next > 250) { next = now + TICK_MS; loopStats.resyncs++; }
  setTimeout(loop, Math.max(0, next - performance.now()));
}

server.listen(port, host, () => {
  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  const proto = httpsKey && httpsCert ? 'https' : 'http';
  console.log(`PITSTOP PANIC 伺服器啟動（${dev ? '開發' : '正式'}模式）`);
  console.log(`  本機：     ${proto}://localhost:${actualPort}/`);
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family === 'IPv4' && !a.internal) console.log(`  區域網路： ${proto}://${a.address}:${actualPort}/`);
    }
  }
  if (process.send) process.send({ type: 'listening', port: actualPort });
  loop();
});

function shutdown(): void {
  if (!running) return;
  running = false;
  lobby.shutdown();
  server.close();
  const t = setTimeout(() => process.exit(0), 300) as unknown as { unref?: () => void };
  t.unref?.();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
