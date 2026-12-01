/**
 * 靜態檔案伺服器。
 * - 開發模式：直接讀取 client/ 與 shared/，.ts 以 Node 內建 stripTypeScriptTypes 即時轉成 JS（D-004）。
 * - 正式模式：讀取 dist/public（npm run build 產生），優先回傳預壓縮的 .br / .gz。
 */
import { readFile, stat } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { join, normalize, extname, sep } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.ts': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
};

export interface StaticOptions {
  dev: boolean;
  projectRoot: string;
  distRoot: string;
}

interface CacheEntry { mtimeMs: number; body: Buffer }

export function createStaticHandler(opts: StaticOptions) {
  const tsCache = new Map<string, CacheEntry>();

  /** 把 URL 路徑對應到磁碟路徑；不在允許的目錄內時回傳 null */
  function resolvePath(urlPath: string): string | null {
    let p = decodeURIComponent(urlPath);
    if (p === '/' || p === '/index.html') p = '/client/index.html';
    if (p === '/favicon.ico' || p === '/favicon.svg') p = '/client/assets/favicon.svg';
    if (!p.startsWith('/client/') && !p.startsWith('/shared/')) return null;
    const base = opts.dev ? opts.projectRoot : opts.distRoot;
    const full = normalize(join(base, p));
    const allowedA = normalize(join(base, 'client')) + sep;
    const allowedB = normalize(join(base, 'shared')) + sep;
    if (!full.startsWith(allowedA) && !full.startsWith(allowedB)) return null;
    return full;
  }

  async function loadDevTs(full: string): Promise<Buffer> {
    const st = await stat(full);
    const hit = tsCache.get(full);
    if (hit && hit.mtimeMs === st.mtimeMs) return hit.body;
    const src = await readFile(full, 'utf8');
    const js = stripTypeScriptTypes(src, { mode: 'strip' });
    const body = Buffer.from(js, 'utf8');
    tsCache.set(full, { mtimeMs: st.mtimeMs, body });
    return body;
  }

  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    const url = new URL(req.url ?? '/', 'http://localhost');
    const full = resolvePath(url.pathname);
    if (!full) return false;
    const ext = extname(full);
    const type = MIME[ext];
    if (!type) return false;
    try {
      let body: Buffer;
      let encoding: string | null = null;
      if (opts.dev && ext === '.ts') {
        body = await loadDevTs(full);
      } else if (!opts.dev) {
        const accept = String(req.headers['accept-encoding'] ?? '');
        body = await readFile(full);
        if (accept.includes('br')) {
          try { body = await readFile(full + '.br'); encoding = 'br'; } catch { /* 沒有預壓縮檔 */ }
        } else if (accept.includes('gzip')) {
          try { body = await readFile(full + '.gz'); encoding = 'gzip'; } catch { /* 沒有預壓縮檔 */ }
        }
      } else {
        body = await readFile(full);
      }
      const headers: Record<string, string> = {
        'Content-Type': type,
        'Content-Length': String(body.length),
        'X-Content-Type-Options': 'nosniff',
      };
      if (encoding) { headers['Content-Encoding'] = encoding; headers['Vary'] = 'Accept-Encoding'; }
      if (opts.dev || ext === '.html') headers['Cache-Control'] = 'no-cache';
      else headers['Cache-Control'] = 'public, max-age=600';
      res.writeHead(200, headers);
      if (req.method === 'HEAD') res.end();
      else res.end(body);
      return true;
    } catch {
      return false;
    }
  };
}
