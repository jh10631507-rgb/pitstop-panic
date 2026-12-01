/**
 * 測試用的最小 MQTT broker（over WebSocket，QoS 0）：讓網頁版的連線層在本機測試，不必連公開 broker。
 * 支援 CONNECT、SUBSCRIBE（+、# 萬用字元）、UNSUBSCRIBE、PUBLISH 轉發、PING、DISCONNECT。
 */
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { acceptUpgrade } from '../../server/ws.ts';
import type { WsConnection } from '../../server/ws.ts';
import {
  MQTT, MqttParser, readPublish, topicMatches, connackPacket, subackPacket, publishPacket, PINGRESP,
} from '../../client/net/mqtt.ts';

interface Client {
  conn: WsConnection;
  subs: Set<string>;
  parser: MqttParser;
  connected: boolean;
}

export interface TestBroker {
  url: string;
  server: Server;
  stats: { published: number; delivered: number; bytes: number; clients: number };
  /** 模擬 broker 延遲（毫秒，單程） */
  delayMs: number;
  close(): Promise<void>;
}

export async function startMqttBroker(delayMs = 0): Promise<TestBroker> {
  const clients = new Set<Client>();
  const stats = { published: 0, delivered: 0, bytes: 0, clients: 0 };
  const server = createServer((_req, res) => { res.writeHead(404).end(); });
  const broker: TestBroker = { url: '', server, stats, delayMs, close: async () => {} };
  const send = (c: Client, data: Uint8Array) => {
    if (broker.delayMs > 0) setTimeout(() => { if (!c.conn.closed) c.conn.sendBinary(data); }, broker.delayMs);
    else c.conn.sendBinary(data);
  };
  server.on('upgrade', (req, socket, head) => {
    acceptUpgrade(req, socket, head, 1024 * 1024, (conn) => {
      const c: Client = { conn, subs: new Set(), parser: new MqttParser(), connected: false };
      clients.add(c);
      stats.clients = clients.size;
      conn.handlers = {
        onText: () => conn.close(1003),
        onBinary: (data) => {
          const ok = c.parser.push(data, (p) => {
            switch (p.type) {
              case MQTT.CONNECT: c.connected = true; send(c, connackPacket(0)); break;
              case MQTT.SUBSCRIBE: {
                const b = p.body;
                const id = (b[0] << 8) | b[1];
                let o = 2;
                while (o + 2 <= b.length) {
                  const len = (b[o] << 8) | b[o + 1];
                  c.subs.add(new TextDecoder().decode(b.subarray(o + 2, o + 2 + len)));
                  o += 2 + len + 1;
                }
                send(c, subackPacket(id));
                break;
              }
              case MQTT.UNSUBSCRIBE: {
                const b = p.body;
                let o = 2;
                while (o + 2 <= b.length) {
                  const len = (b[o] << 8) | b[o + 1];
                  c.subs.delete(new TextDecoder().decode(b.subarray(o + 2, o + 2 + len)));
                  o += 2 + len;
                }
                break;
              }
              case MQTT.PUBLISH: {
                const m = readPublish(p);
                if (!m) break;
                stats.published++;
                const out = publishPacket(m.topic, m.payload);
                for (const other of clients) {
                  if (!other.connected) continue;
                  for (const f of other.subs) {
                    if (topicMatches(f, m.topic)) { send(other, out); stats.delivered++; stats.bytes += out.length; break; }
                  }
                }
                break;
              }
              case MQTT.PINGREQ: send(c, PINGRESP); break;
              case MQTT.DISCONNECT: conn.close(1000); break;
              default: break;
            }
          });
          if (!ok) conn.close(1002);
        },
        onClose: () => { clients.delete(c); stats.clients = clients.size; },
      };
    }, ['mqtt']);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  broker.url = `ws://127.0.0.1:${port}/mqtt`;
  broker.close = () => new Promise<void>((r) => {
    for (const c of clients) c.conn.close(1001);
    server.close(() => r());
    setTimeout(r, 500);
  });
  return broker;
}
