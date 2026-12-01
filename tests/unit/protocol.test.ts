import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  encodeInput, decodeInput, makeInputFrame, quantizeInput, INPUT_BYTES, BTN,
  makeSnapshot, encodeSnapshot, decodeSnapshot, snapshotSize,
} from '../../shared/protocol.ts';
import { makeRoomCode, normalizeRoomCode, sanitizeName } from '../../shared/roomCode.ts';
import { LOBBY } from '../../shared/config.ts';

describe('輸入封包', () => {
  it('編碼／解碼在量化誤差內', () => {
    const f = makeInputFrame();
    Object.assign(f, { seq: 123456, buttons: BTN.CROUCH | BTN.INTERACT, moveX: -0.5, moveY: 1, yaw: 2.9, pitch: -0.7, throttle: 1, brake: 0.25, steer: -0.33 });
    const buf = encodeInput(f);
    assert.equal(buf.byteLength, INPUT_BYTES);
    const g = makeInputFrame();
    assert.ok(decodeInput(buf, g));
    assert.equal(g.seq, 123456);
    assert.equal(g.buttons, BTN.CROUCH | BTN.INTERACT);
    assert.ok(Math.abs(g.moveX + 0.5) < 0.01);
    assert.ok(Math.abs(g.yaw - 2.9) < 0.001);
    assert.ok(Math.abs(g.pitch + 0.7) < 0.001);
    assert.ok(Math.abs(g.brake - 0.25) < 0.01);
    assert.ok(Math.abs(g.steer + 0.33) < 0.01);
  });

  it('量化後再量化不變（預測與伺服器使用相同數值）', () => {
    const f = makeInputFrame();
    Object.assign(f, { seq: 9, moveX: 0.123, moveY: -0.777, yaw: -1.234, pitch: 0.4321, steer: 0.5 });
    quantizeInput(f);
    const copy = { ...f };
    quantizeInput(f);
    assert.deepEqual(f, copy);
  });

  it('拒絕長度或類型錯誤的封包', () => {
    const g = makeInputFrame();
    assert.equal(decodeInput(new Uint8Array(3), g), false);
    const bad = encodeInput(makeInputFrame());
    bad[0] = 99;
    assert.equal(decodeInput(bad, g), false);
  });
});

describe('快照封包', () => {
  it('編碼／解碼', () => {
    const s = makeSnapshot();
    s.tick = 9001; s.ack = 77; s.phase = 2;
    Object.assign(s.car, { px: 1234.5678, py: 14.25, pz: -4321.125, qx: 0, qy: 0.3826834, qz: 0, qw: 0.9238795, vx: 20, vy: 0.1, vz: -25, s: 4000.5, steer: -0.5, hp: 87, gLat: -0.8, gLong: 0.3, flags: 3 });
    s.car.comp = [0.1, 0.12, 0.13, 0.5];
    s.car.spin = [0.1, -2, 3, 1];
    s.playerCount = 3;
    s.players[0] = { id: 1, flags: 1, layer: 0, x: 0.25, y: 0.4, z: -0.25, yaw: 1, pitch: 0.2, hold: 0.5, act: 0, aux: 0, tool: 0 };
    s.players[1] = { id: 2, flags: 5, layer: 1, x: -0.9, y: 2.4, z: 1.2, yaw: -3, pitch: -1.4, hold: 0, act: 0, aux: 0, tool: 0 };
    s.players[2] = { id: 3, flags: 3, layer: 0, x: 0.5, y: 0.95, z: 2.1, yaw: 0, pitch: 0, hold: 1, act: 0, aux: 0, tool: 0 };
    s.drone = { state: 2, x: -0.4, y: 5.1, z: 0.25, timer: 4.3, hits: 2 };
    s.collapseGap = 812; s.skillCd = 17; s.cutCd = 33;
    const buf = new Uint8Array(512);
    const n = encodeSnapshot(s, buf);
    assert.equal(n, snapshotSize(3));
    console.log(`  快照大小 ${n} bytes（20 Hz → ${(n * 20 / 1024).toFixed(2)} KB/s）`);
    const d = makeSnapshot();
    assert.ok(decodeSnapshot(buf.subarray(0, n), d));
    assert.equal(d.tick, 9001);
    assert.equal(d.ack, 77);
    assert.equal(d.playerCount, 3);
    assert.ok(Math.abs(d.car.px - 1234.5678) < 0.001);
    assert.ok(Math.abs(d.car.qy - 0.3826834) < 1e-4);
    assert.equal(d.car.hp, 87);
    assert.ok(Math.abs(d.car.comp[3] - 0.5) < 1e-4);
    assert.deepEqual([d.players[1].id, d.players[1].flags, d.players[1].layer], [2, 5, 1]);
    assert.ok(Math.abs(d.players[1].x + 0.9) < 0.001);
    assert.ok(Math.abs(d.players[1].pitch + 1.4) < 0.001);
    assert.equal(n, 196, 'protocol v4: 3-player snapshot is 196 bytes');
    assert.deepEqual([d.drone.state, d.drone.hits, d.collapseGap, d.skillCd, d.cutCd], [2, 2, 812, 17, 33]);
    assert.ok(Math.abs(d.drone.y - 5.1) < 0.001 && Math.abs(d.drone.timer - 4.3) < 0.051);
  });

  it('拒絕截斷的快照', () => {
    const s = makeSnapshot();
    s.playerCount = 3;
    const buf = new Uint8Array(512);
    const n = encodeSnapshot(s, buf);
    assert.equal(decodeSnapshot(buf.subarray(0, n - 5), makeSnapshot()), false);
  });
});

describe('房號與暱稱', () => {
  it('5 碼、排除容易混淆的字元', () => {
    for (let i = 0; i < 2000; i++) {
      const code = makeRoomCode((n) => Math.floor(Math.random() * n));
      assert.equal(code.length, 5);
      assert.ok(!/[0O1I]/.test(code), code);
      assert.equal(normalizeRoomCode(code), code);
    }
    assert.ok(!/[0O1I]/.test(LOBBY.CODE_ALPHABET));
  });

  it('正規化輸入', () => {
    assert.equal(normalizeRoomCode(' ab-cd e'), 'ABCDE');
    assert.equal(normalizeRoomCode('ABCD'), null);
    assert.equal(normalizeRoomCode('ABCD0'), null);
    assert.equal(normalizeRoomCode('ABCDO'), null);
  });

  it('暱稱清理', () => {
    assert.equal(sanitizeName('  小明  '), '小明');
    assert.equal(sanitizeName('\u0000\u0007'), null);
    assert.equal(sanitizeName('一二三四五六七八九十十一十二十三'), '一二三四五六七八九十十一');
    assert.equal(sanitizeName(42), null);
  });
});
