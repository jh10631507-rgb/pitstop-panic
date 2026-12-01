import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MqttParser, publishPacket, readPublish, topicMatches, connectPacket, MQTT } from '../../client/net/mqtt.ts';
import { siteNamespace } from '../../client/net/webRoom.ts';

describe('MQTT 封包', () => {
  it('主題萬用字元比對', () => {
    assert.ok(topicMatches('a/+/c', 'a/b/c'));
    assert.ok(topicMatches('a/#', 'a/b/c'));
    assert.ok(!topicMatches('a/+', 'a/b/c'));
    assert.ok(!topicMatches('a/b', 'a/c'));
    assert.ok(topicMatches('ppanic/w1/x/r/pp-abcde', 'ppanic/w1/x/r/pp-abcde'));
  });

  it('發佈封包可以被切成任意片段後重組', () => {
    const payload = new TextEncoder().encode('{"k":"p","s":1,"p":{"pp":"' + 'x'.repeat(3000) + '"}}');
    const pkt = publishPacket('ppanic/w1/abc/r/lobby', payload);
    const conn = connectPacket('client-1', 20);
    const all = new Uint8Array(conn.length + pkt.length * 2);
    all.set(conn); all.set(pkt, conn.length); all.set(pkt, conn.length + pkt.length);
    const parser = new MqttParser();
    const got: { type: number; len: number }[] = [];
    const topics: string[] = [];
    for (let o = 0; o < all.length; o += 7) {
      assert.ok(parser.push(all.subarray(o, Math.min(all.length, o + 7)), (p) => {
        got.push({ type: p.type, len: p.body.length });
        if (p.type === MQTT.PUBLISH) {
          const m = readPublish(p)!;
          topics.push(m.topic);
          assert.equal(m.payload.length, payload.length);
        }
      }));
    }
    assert.deepEqual(got.map((g) => g.type), [MQTT.CONNECT, MQTT.PUBLISH, MQTT.PUBLISH]);
    assert.deepEqual(topics, ['ppanic/w1/abc/r/lobby', 'ppanic/w1/abc/r/lobby']);
  });

  it('剩餘長度超過 4 個位元組視為錯誤', () => {
    const parser = new MqttParser();
    assert.equal(parser.push(new Uint8Array([0x30, 0xff, 0xff, 0xff, 0xff, 0x01]), () => {}), false);
  });

  it('不同網站部署的主題前綴不同', () => {
    const a = siteNamespace('https://example.github.io', '/pitstop-panic/index.html');
    const b = siteNamespace('https://example.github.io', '/pitstop-panic/');
    const c = siteNamespace('http://127.0.0.1:8080', '/');
    assert.equal(a, b);
    assert.notEqual(a, c);
    assert.match(a, /^ppanic\/w1\/[a-z0-9]+$/);
  });
});
