/**
 * artifact 版頁內主機 ↔ 遠端玩家的封包格式（加密前的明文，小端序）。詳見 docs/PROTOCOL.md「artifact 傳輸」。
 *
 * - 可靠訊息（JSON 控制訊息）：帶序號，一直重送到對方在 ack 欄位確認為止。
 * - 快照：只送最新一筆（遺失無妨，插值會補）。
 * - 輸入：每次附上最近幾筆，任何一次 presence 被平台合併掉也不會漏掉輸入；主機依傳輸層編號去重。
 *
 * 主機封包：u8 版本 | u8 種類=1 | u32 握手編號 | u32 已收序號 | u32 首筆序號 | u8 訊息數 | u16 快照長度 | 快照 | 訊息×(u16 長度 + UTF-8)
 * 玩家封包：u8 版本 | u8 種類=2 | u32 已收序號 | u32 首筆序號 | u8 訊息數 | u32 首筆輸入編號 | u8 輸入數 | 輸入×15 | 訊息×(u16 長度 + UTF-8)
 */
import { INPUT_BYTES } from '../../shared/protocol.ts';

export const WIRE_VERSION = 1;
const KIND_HOST = 1;
const KIND_CLIENT = 2;
const MAX_ITEMS = 255;

export interface HostPacket {
  /** 客戶端握手編號（回聲，讓客戶端確認主機在跟這一次握手說話） */
  cn: number;
  /** 主機已處理到的客戶端可靠訊息序號 */
  ackIn: number;
  /** msgs[0] 的序號（沒有訊息時為 0） */
  firstSeq: number;
  msgs: string[];
  snap: Uint8Array | null;
}

export interface ClientPacket {
  /** 客戶端已處理到的主機可靠訊息序號 */
  ackIn: number;
  firstSeq: number;
  msgs: string[];
  /** inputs[0] 的傳輸層編號（從 1 起算，每次握手重新起算） */
  firstInput: number;
  inputs: Uint8Array[];
}

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true });

class Writer {
  buf: Uint8Array<ArrayBuffer> = new Uint8Array(512);
  dv = new DataView(this.buf.buffer);
  n = 0;
  private need(k: number): void {
    if (this.n + k <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.n + k) size *= 2;
    const nb = new Uint8Array(size);
    nb.set(this.buf.subarray(0, this.n));
    this.buf = nb;
    this.dv = new DataView(nb.buffer);
  }
  u8(v: number): void { this.need(1); this.dv.setUint8(this.n, v); this.n += 1; }
  u16(v: number): void { this.need(2); this.dv.setUint16(this.n, v, true); this.n += 2; }
  u32(v: number): void { this.need(4); this.dv.setUint32(this.n, v >>> 0, true); this.n += 4; }
  bytes(b: Uint8Array): void { this.need(b.length); this.buf.set(b, this.n); this.n += b.length; }
  done(): Uint8Array<ArrayBuffer> { return this.buf.slice(0, this.n); }
}

class Reader {
  private dv: DataView;
  private buf: Uint8Array;
  n = 0;
  ok = true;
  constructor(buf: Uint8Array) {
    this.buf = buf;
    this.dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  private has(k: number): boolean {
    if (this.n + k > this.buf.length) this.ok = false;
    return this.ok;
  }
  u8(): number { if (!this.has(1)) return 0; const v = this.dv.getUint8(this.n); this.n += 1; return v; }
  u16(): number { if (!this.has(2)) return 0; const v = this.dv.getUint16(this.n, true); this.n += 2; return v; }
  u32(): number { if (!this.has(4)) return 0; const v = this.dv.getUint32(this.n, true); this.n += 4; return v; }
  bytes(k: number): Uint8Array { if (!this.has(k)) return new Uint8Array(0); const v = this.buf.slice(this.n, this.n + k); this.n += k; return v; }
  get atEnd(): boolean { return this.n === this.buf.length; }
}

function writeMsgs(w: Writer, msgs: string[]): void {
  for (const m of msgs) {
    const b = enc.encode(m);
    if (b.length > 0xffff) throw new Error('wire: message too large');
    w.u16(b.length);
    w.bytes(b);
  }
}

function readMsgs(r: Reader, count: number): string[] | null {
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const len = r.u16();
    const b = r.bytes(len);
    if (!r.ok) return null;
    try { out.push(dec.decode(b)); } catch { return null; }
  }
  return out;
}

export function encodeHostPacket(p: HostPacket): Uint8Array<ArrayBuffer> {
  if (p.msgs.length > MAX_ITEMS) throw new Error('wire: too many messages');
  const w = new Writer();
  w.u8(WIRE_VERSION);
  w.u8(KIND_HOST);
  w.u32(p.cn);
  w.u32(p.ackIn);
  w.u32(p.msgs.length ? p.firstSeq : 0);
  w.u8(p.msgs.length);
  const snap = p.snap ?? new Uint8Array(0);
  w.u16(snap.length);
  w.bytes(snap);
  writeMsgs(w, p.msgs);
  return w.done();
}

export function decodeHostPacket(buf: Uint8Array): HostPacket | null {
  const r = new Reader(buf);
  if (r.u8() !== WIRE_VERSION || r.u8() !== KIND_HOST) return null;
  const cn = r.u32();
  const ackIn = r.u32();
  const firstSeq = r.u32();
  const count = r.u8();
  const snapLen = r.u16();
  const snap = snapLen ? r.bytes(snapLen) : null;
  if (!r.ok) return null;
  const msgs = readMsgs(r, count);
  if (!msgs || !r.atEnd) return null;
  if (count > 0 && firstSeq === 0) return null;
  return { cn, ackIn, firstSeq, msgs, snap };
}

export function encodeClientPacket(p: ClientPacket): Uint8Array<ArrayBuffer> {
  if (p.msgs.length > MAX_ITEMS || p.inputs.length > MAX_ITEMS) throw new Error('wire: too many items');
  const w = new Writer();
  w.u8(WIRE_VERSION);
  w.u8(KIND_CLIENT);
  w.u32(p.ackIn);
  w.u32(p.msgs.length ? p.firstSeq : 0);
  w.u8(p.msgs.length);
  w.u32(p.inputs.length ? p.firstInput : 0);
  w.u8(p.inputs.length);
  for (const i of p.inputs) {
    if (i.length !== INPUT_BYTES) throw new Error('wire: bad input length');
    w.bytes(i);
  }
  writeMsgs(w, p.msgs);
  return w.done();
}

export function decodeClientPacket(buf: Uint8Array): ClientPacket | null {
  const r = new Reader(buf);
  if (r.u8() !== WIRE_VERSION || r.u8() !== KIND_CLIENT) return null;
  const ackIn = r.u32();
  const firstSeq = r.u32();
  const count = r.u8();
  const firstInput = r.u32();
  const inputCount = r.u8();
  const inputs: Uint8Array[] = [];
  for (let i = 0; i < inputCount; i++) inputs.push(r.bytes(INPUT_BYTES));
  if (!r.ok) return null;
  const msgs = readMsgs(r, count);
  if (!msgs || !r.atEnd) return null;
  if ((count > 0 && firstSeq === 0) || (inputCount > 0 && firstInput === 0)) return null;
  return { ackIn, firstSeq, msgs, firstInput, inputs };
}

// ───────────────────────────── base64 ─────────────────────────────

export function toB64(u8: Uint8Array): string {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x4000) {
    s += String.fromCharCode.apply(null, Array.from(u8.subarray(i, i + 0x4000)));
  }
  return btoa(s);
}

export function fromB64(b64: string): Uint8Array<ArrayBuffer> | null {
  if (typeof b64 !== 'string' || b64.length > 8192) return null;
  let s: string;
  try { s = atob(b64); } catch { return null; }
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}

/** UTF-8 位元組數（打包前估算 presence 大小用） */
export function utf8Len(s: string): number {
  return enc.encode(s).length;
}
