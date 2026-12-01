/**
 * 最小 WebSocket 伺服器實作（RFC 6455）：握手、遮罩、分段、ping/pong、關閉、訊息大小上限。
 * 不支援壓縮擴充（訊息都很小）。見 DECISIONS D-003。
 */
import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const EMPTY = Buffer.alloc(0);

export interface WsHandlers {
  onText(text: string): void;
  onBinary(data: Uint8Array): void;
  onClose(code: number): void;
}

export class WsConnection {
  readonly socket: Duplex;
  readonly remoteAddress: string;
  closed = false;
  lastPong = Date.now();
  handlers: WsHandlers = { onText() {}, onBinary() {}, onClose() {} };
  private buf: Buffer = EMPTY;
  private frags: Buffer[] = [];
  private fragOpcode = 0;
  private fragBytes = 0;
  private readonly maxMessage: number;

  constructor(socket: Duplex, maxMessage: number, remoteAddress: string) {
    this.socket = socket;
    this.maxMessage = maxMessage;
    this.remoteAddress = remoteAddress;
    socket.on('data', (d: Buffer) => this.feed(d));
    socket.on('close', () => this.finish(1006));
    socket.on('error', () => this.finish(1006));
  }

  feed(chunk: Buffer): void {
    if (this.closed) return;
    this.buf = this.buf.length === 0 ? chunk : Buffer.concat([this.buf, chunk]);
    try {
      this.parse();
    } catch {
      this.close(1002);
    }
  }

  private parse(): void {
    while (!this.closed) {
      const b = this.buf;
      if (b.length < 2) return;
      const fin = (b[0] & 0x80) !== 0;
      const rsv = b[0] & 0x70;
      const opcode = b[0] & 0x0f;
      const masked = (b[1] & 0x80) !== 0;
      let len = b[1] & 0x7f;
      let off = 2;
      if (rsv !== 0 || !masked) { this.close(1002); return; }
      if (len === 126) {
        if (b.length < 4) return;
        len = b.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (b.length < 10) return;
        if (b.readUInt32BE(2) !== 0) { this.close(1009); return; }
        len = b.readUInt32BE(6);
        off = 10;
      }
      if (len > this.maxMessage) { this.close(1009); return; }
      if (b.length < off + 4 + len) return;
      const m0 = b[off], m1 = b[off + 1], m2 = b[off + 2], m3 = b[off + 3];
      off += 4;
      const payload = Buffer.allocUnsafe(len);
      for (let i = 0; i < len; i++) {
        const m = (i & 3) === 0 ? m0 : (i & 3) === 1 ? m1 : (i & 3) === 2 ? m2 : m3;
        payload[i] = b[off + i] ^ m;
      }
      this.buf = b.length === off + len ? EMPTY : b.subarray(off + len);
      this.onFrame(fin, opcode, payload);
    }
  }

  private onFrame(fin: boolean, opcode: number, payload: Buffer): void {
    if (opcode >= 0x8) {
      if (!fin || payload.length > 125) { this.close(1002); return; }
      if (opcode === 0x8) {
        const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1005;
        this.close(code === 1005 ? 1000 : code);
        return;
      }
      if (opcode === 0x9) { this.sendFrame(0xa, payload); return; }
      if (opcode === 0xa) { this.lastPong = Date.now(); return; }
      this.close(1002);
      return;
    }
    if (opcode === 0x0) {
      if (this.fragOpcode === 0) { this.close(1002); return; }
      this.frags.push(payload);
      this.fragBytes += payload.length;
      if (this.fragBytes > this.maxMessage) { this.close(1009); return; }
      if (fin) {
        const all = Buffer.concat(this.frags);
        const op = this.fragOpcode;
        this.frags = [];
        this.fragOpcode = 0;
        this.fragBytes = 0;
        this.deliver(op, all);
      }
      return;
    }
    if (opcode === 0x1 || opcode === 0x2) {
      if (this.fragOpcode !== 0) { this.close(1002); return; }
      if (fin) this.deliver(opcode, payload);
      else {
        this.fragOpcode = opcode;
        this.frags = [payload];
        this.fragBytes = payload.length;
      }
      return;
    }
    this.close(1002);
  }

  private deliver(opcode: number, data: Buffer): void {
    this.lastPong = Date.now();
    if (opcode === 0x1) this.handlers.onText(data.toString('utf8'));
    else this.handlers.onBinary(new Uint8Array(data.buffer, data.byteOffset, data.length));
  }

  private sendFrame(opcode: number, payload: Buffer): void {
    if (this.closed || this.socket.destroyed) return;
    const len = payload.length;
    let header: Buffer;
    if (len < 126) {
      header = Buffer.allocUnsafe(2);
      header[1] = len;
    } else if (len < 65536) {
      header = Buffer.allocUnsafe(4);
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.allocUnsafe(10);
      header[1] = 127;
      header.writeUInt32BE(0, 2);
      header.writeUInt32BE(len, 6);
    }
    header[0] = 0x80 | opcode;
    this.socket.write(Buffer.concat([header, payload], header.length + len));
  }

  sendText(text: string): void {
    this.sendFrame(0x1, Buffer.from(text, 'utf8'));
  }

  /** 會複製資料，呼叫端可以立即重複使用自己的緩衝區 */
  sendBinary(data: Uint8Array): void {
    this.sendFrame(0x2, Buffer.from(data));
  }

  ping(): void {
    this.sendFrame(0x9, EMPTY);
  }

  get bufferedAmount(): number {
    return (this.socket as unknown as { writableLength?: number }).writableLength ?? 0;
  }

  close(code = 1000, reason = ''): void {
    if (this.closed) return;
    const r = Buffer.from(reason, 'utf8').subarray(0, 120);
    const p = Buffer.allocUnsafe(2 + r.length);
    p.writeUInt16BE(code, 0);
    r.copy(p, 2);
    this.sendFrame(0x8, p);
    this.finish(code);
    this.socket.end();
    const t = setTimeout(() => this.socket.destroy(), 1000) as unknown as { unref?: () => void };
    t.unref?.();
  }

  private finish(code: number): void {
    if (this.closed) return;
    this.closed = true;
    this.handlers.onClose(code);
  }
}

/**
 * 完成 WebSocket 握手。onOpen 會在處理 head 中可能夾帶的資料之前被呼叫，讓呼叫端先設定 handlers。
 */
export function acceptUpgrade(
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer,
  maxMessage: number,
  onOpen: (conn: WsConnection) => void,
  /** 可接受的子協定（例如測試用 MQTT broker 的 'mqtt'）；客戶端有要求時回覆第一個相符的 */
  protocols: string[] = [],
): void {
  const key = req.headers['sec-websocket-key'];
  const upgrade = String(req.headers['upgrade'] ?? '').toLowerCase();
  const version = req.headers['sec-websocket-version'];
  if (upgrade !== 'websocket' || typeof key !== 'string' || version !== '13') {
    socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }
  const accept = createHash('sha1').update(key + GUID).digest('base64');
  const requested = String(req.headers['sec-websocket-protocol'] ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const proto = requested.find((x) => protocols.includes(x));
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n` + (proto ? `Sec-WebSocket-Protocol: ${proto}\r\n` : '') + '\r\n',
  );
  const s = socket as unknown as { setNoDelay?: (v: boolean) => void };
  s.setNoDelay?.(true);
  const conn = new WsConnection(socket, maxMessage, req.socket.remoteAddress ?? '');
  onOpen(conn);
  if (head && head.length) conn.feed(head);
}
