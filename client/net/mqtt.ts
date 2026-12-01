/**
 * 最小的 MQTT 3.1.1 over WebSocket 用戶端（只用 QoS 0）：連線、訂閱、發佈、心跳、斷線自動重連。
 * 網頁版（不用登入）用公開的免費 broker 做找房間、WebRTC 配對與連不上時的備援轉送（D-033）。
 * 瀏覽器與 Node 22（內建 WebSocket）都能用；測試用的本機 broker 共用這裡的封包編碼。
 */

const enc = new TextEncoder();
const dec = new TextDecoder();

export const MQTT = {
  CONNECT: 1, CONNACK: 2, PUBLISH: 3, PUBACK: 4, SUBSCRIBE: 8, SUBACK: 9, UNSUBSCRIBE: 10, UNSUBACK: 11,
  PINGREQ: 12, PINGRESP: 13, DISCONNECT: 14,
} as const;

function varint(n: number): number[] {
  const out: number[] = [];
  do {
    let b = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) b |= 0x80;
    out.push(b);
  } while (n > 0);
  return out;
}

function str(s: string): number[] {
  const b = enc.encode(s);
  return [b.length >> 8, b.length & 0xff, ...b];
}

function packet(first: number, body: ArrayLike<number>): Uint8Array<ArrayBuffer> {
  const len = varint(body.length);
  const out = new Uint8Array(1 + len.length + body.length);
  out[0] = first;
  out.set(len, 1);
  out.set(body as ArrayLike<number>, 1 + len.length);
  return out;
}

export function connectPacket(clientId: string, keepAliveSec: number): Uint8Array<ArrayBuffer> {
  const body = [...str('MQTT'), 4, 0x02, keepAliveSec >> 8, keepAliveSec & 0xff, ...str(clientId)];
  return packet(MQTT.CONNECT << 4, body);
}

export function connackPacket(rc = 0): Uint8Array<ArrayBuffer> {
  return packet(MQTT.CONNACK << 4, [0, rc]);
}

export function subscribePacket(id: number, filter: string): Uint8Array<ArrayBuffer> {
  return packet((MQTT.SUBSCRIBE << 4) | 2, [id >> 8, id & 0xff, ...str(filter), 0]);
}

export function subackPacket(id: number): Uint8Array<ArrayBuffer> {
  return packet(MQTT.SUBACK << 4, [id >> 8, id & 0xff, 0]);
}

export function unsubscribePacket(id: number, filter: string): Uint8Array<ArrayBuffer> {
  return packet((MQTT.UNSUBSCRIBE << 4) | 2, [id >> 8, id & 0xff, ...str(filter)]);
}

export function publishPacket(topic: string, payload: Uint8Array): Uint8Array<ArrayBuffer> {
  const t = str(topic);
  const body = new Uint8Array(t.length + payload.length);
  body.set(t);
  body.set(payload, t.length);
  return packet(MQTT.PUBLISH << 4, body);
}

export const PINGREQ = new Uint8Array([MQTT.PINGREQ << 4, 0]);
export const PINGRESP = new Uint8Array([MQTT.PINGRESP << 4, 0]);
export const DISCONNECT = new Uint8Array([MQTT.DISCONNECT << 4, 0]);

export interface MqttPacket {
  type: number;
  flags: number;
  body: Uint8Array;
}

/** 串流解析：把收到的位元組接起來，切出完整封包 */
export class MqttParser {
  private buf = new Uint8Array(0);
  /** 單一封包上限：超過視為錯誤 */
  maxPacket = 512 * 1024;

  push(chunk: Uint8Array, out: (p: MqttPacket) => void): boolean {
    const merged = new Uint8Array(this.buf.length + chunk.length);
    merged.set(this.buf);
    merged.set(chunk, this.buf.length);
    let o = 0;
    for (;;) {
      if (merged.length - o < 2) break;
      let len = 0;
      let mul = 1;
      let i = o + 1;
      let ok = false;
      for (let k = 0; k < 4 && i < merged.length; k++, i++) {
        const b = merged[i];
        len += (b & 0x7f) * mul;
        mul *= 128;
        if ((b & 0x80) === 0) { ok = true; i++; break; }
      }
      if (!ok) { if (i - o > 4) return false; break; }
      if (len > this.maxPacket) return false;
      if (merged.length - i < len) break;
      out({ type: merged[o] >> 4, flags: merged[o] & 0x0f, body: merged.subarray(i, i + len) });
      o = i + len;
    }
    this.buf = merged.slice(o);
    return true;
  }
}

/** 解析 PUBLISH 封包的主題與內容（QoS 0/1/2 都能讀，回應只用 QoS 0） */
export function readPublish(p: MqttPacket): { topic: string; payload: Uint8Array } | null {
  const b = p.body;
  if (b.length < 2) return null;
  const tl = (b[0] << 8) | b[1];
  if (b.length < 2 + tl) return null;
  const topic = dec.decode(b.subarray(2, 2 + tl));
  let o = 2 + tl;
  const qos = (p.flags >> 1) & 3;
  if (qos > 0) o += 2;
  if (o > b.length) return null;
  return { topic, payload: b.subarray(o) };
}

/** MQTT 主題比對（支援 + 與 #） */
export function topicMatches(filter: string, topic: string): boolean {
  const f = filter.split('/');
  const t = topic.split('/');
  for (let i = 0; i < f.length; i++) {
    if (f[i] === '#') return true;
    if (i >= t.length) return false;
    if (f[i] !== '+' && f[i] !== t[i]) return false;
  }
  return f.length === t.length;
}

export interface MqttClientOptions {
  url: string;
  clientId: string;
  keepAliveSec?: number;
  log?: (msg: string) => void;
}

export class MqttClient {
  onMessage: (topic: string, payload: Uint8Array) => void = () => {};
  onStatus: (connected: boolean) => void = () => {};
  connected = false;
  readonly url: string;
  bytesOut = 0;
  bytesIn = 0;
  private clientId: string;
  private keepAlive: number;
  private log: (msg: string) => void;
  private ws: WebSocket | null = null;
  private parser = new MqttParser();
  private subs = new Set<string>();
  private nextId = 1;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryDelay = 1000;
  private lastRx = 0;
  private closed = false;

  constructor(opts: MqttClientOptions) {
    this.url = opts.url;
    this.clientId = opts.clientId;
    this.keepAlive = opts.keepAliveSec ?? 20;
    this.log = opts.log ?? (() => {});
    this.open();
  }

  private open(): void {
    if (this.closed) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url, ['mqtt']);
    } catch (e) {
      this.log(`mqtt ${this.url}: ${e}`);
      this.scheduleRetry();
      return;
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.parser = new MqttParser();
    ws.onopen = () => this.send(connectPacket(this.clientId, this.keepAlive));
    ws.onmessage = (ev: MessageEvent) => {
      if (typeof ev.data === 'string') return;
      const chunk = new Uint8Array(ev.data as ArrayBuffer);
      this.bytesIn += chunk.length;
      this.lastRx = Date.now();
      const ok = this.parser.push(chunk, (p) => this.onPacket(p));
      if (!ok) { this.log(`mqtt ${this.url}: bad stream`); ws.close(); }
    };
    ws.onclose = () => {
      if (this.ws === ws) this.ws = null;
      this.stopPing();
      this.setConnected(false);
      this.scheduleRetry();
    };
    ws.onerror = () => { /* onclose 接手 */ };
  }

  private onPacket(p: MqttPacket): void {
    switch (p.type) {
      case MQTT.CONNACK:
        if (p.body.length >= 2 && p.body[1] === 0) {
          this.retryDelay = 1000;
          this.setConnected(true);
          for (const f of this.subs) this.send(subscribePacket(this.packetId(), f));
          this.startPing();
        } else {
          this.log(`mqtt ${this.url}: refused (${p.body[1]})`);
          this.ws?.close();
        }
        break;
      case MQTT.PUBLISH: {
        const m = readPublish(p);
        if (m) this.onMessage(m.topic, m.payload);
        break;
      }
      default:
        break;
    }
  }

  private packetId(): number {
    const id = this.nextId;
    this.nextId = this.nextId >= 65535 ? 1 : this.nextId + 1;
    return id;
  }

  private setConnected(v: boolean): void {
    if (this.connected === v) return;
    this.connected = v;
    this.onStatus(v);
  }

  private startPing(): void {
    this.stopPing();
    this.lastRx = Date.now();
    this.pingTimer = setInterval(() => {
      if (Date.now() - this.lastRx > this.keepAlive * 2000) { this.ws?.close(); return; }
      this.send(PINGREQ);
    }, (this.keepAlive * 1000) / 2);
  }

  private stopPing(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  private scheduleRetry(): void {
    if (this.closed || this.retryTimer) return;
    const d = this.retryDelay;
    this.retryDelay = Math.min(15_000, this.retryDelay * 1.7);
    this.retryTimer = setTimeout(() => { this.retryTimer = null; this.open(); }, d);
  }

  private send(data: Uint8Array<ArrayBuffer>): boolean {
    const ws = this.ws;
    if (!ws || ws.readyState !== 1) return false;
    if (ws.bufferedAmount > 512 * 1024) return false;
    ws.send(data);
    this.bytesOut += data.length;
    return true;
  }

  subscribe(filter: string): void {
    if (this.subs.has(filter)) return;
    this.subs.add(filter);
    if (this.connected) this.send(subscribePacket(this.packetId(), filter));
  }

  unsubscribe(filter: string): void {
    if (!this.subs.delete(filter)) return;
    if (this.connected) this.send(unsubscribePacket(this.packetId(), filter));
  }

  publish(topic: string, payload: string | Uint8Array): boolean {
    if (!this.connected) return false;
    return this.send(publishPacket(topic, typeof payload === 'string' ? enc.encode(payload) : payload));
  }

  close(): void {
    this.closed = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.stopPing();
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      try { if (ws.readyState === 1) ws.send(DISCONNECT); } catch { /* 忽略 */ }
      try { ws.close(); } catch { /* 忽略 */ }
    }
    this.setConnected(false);
  }
}
