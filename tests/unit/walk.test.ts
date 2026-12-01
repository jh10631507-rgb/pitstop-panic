import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  standZone, standableCellCount, LAYER_INTERIOR, LAYER_EXTERIOR, SPAWN_POINTS, CAR, DRIVER_SEAT,
} from '../../shared/carLayout.ts';
import { makePlayerMotion, stepPlayerMotion, copyMotion, placeInSeat, leaveSeat, separatePlayers, inSeatRange } from '../../shared/player.ts';
import type { PlayerMotion, MoveIntent } from '../../shared/player.ts';
import { SIM_DT, PLAYER } from '../../shared/config.ts';

/** 朝某個車輛本地方向走 seconds 秒 */
function walk(p: PlayerMotion, dirX: number, dirZ: number, seconds: number, crouch = false): void {
  // yaw 使前方 = (-sin, -cos) 指向 (dirX, dirZ)
  const yaw = Math.atan2(-dirX, -dirZ);
  const input: MoveIntent = { moveX: 0, moveY: 1, yaw, pitch: 0, crouch };
  const ticks = Math.round(seconds / SIM_DT);
  for (let i = 0; i < ticks; i++) stepPlayerMotion(p, input, SIM_DT);
}

describe('車上可行走區域', () => {
  it('兩層都有可站立區域，出生點都可站立', () => {
    assert.ok(standableCellCount(LAYER_INTERIOR) > 300);
    assert.ok(standableCellCount(LAYER_EXTERIOR) > 300);
    for (const sp of SPAWN_POINTS) assert.ok(standZone(LAYER_INTERIOR, sp.x, sp.z), `spawn ${sp.x},${sp.z}`);
  });

  it('從車廂經後車廂、梯子、車頂、擋風玻璃走到引擎蓋', () => {
    const p = makePlayerMotion(1);
    assert.equal(p.layer, LAYER_INTERIOR);
    // 走到後車廂右側
    walk(p, 0, 1, 1.5);
    assert.ok(p.z > 1.6, `in trunk z=${p.z}`);
    assert.ok(Math.abs(p.y - CAR.trunkFloorY) < 0.01);
    // 走到後端，再往中間（梯子底部平台）
    walk(p, 0, 1, 1);
    walk(p, -1, 0, 1);
    assert.equal(p.layer, LAYER_EXTERIOR, 'switched to exterior layer at ladder landing');
    // 往前爬梯子、越過車頂、走下擋風玻璃，記錄途中最高點
    let maxY = p.y;
    const yaw = Math.atan2(0, 1);
    for (let i = 0; i < Math.round(4 / SIM_DT); i++) {
      stepPlayerMotion(p, { moveX: 0, moveY: 1, yaw, pitch: 0, crouch: false }, SIM_DT);
      maxY = Math.max(maxY, p.y);
    }
    assert.ok(Math.abs(maxY - CAR.roofY) < 0.01, `crossed the roof, max y=${maxY}`);
    assert.ok(p.z < CAR.windshieldBottomZ, `on hood z=${p.z}`);
    assert.ok(Math.abs(p.y - CAR.hoodY) < 0.01, `hood height y=${p.y}`);
  });

  it('不會走出車外（四個方向各走 6 秒）', () => {
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const p = makePlayerMotion(0);
      walk(p, dx, dz, 6);
      assert.ok(Math.abs(p.x) <= CAR.halfWidth, `x=${p.x}`);
      assert.ok(p.z >= CAR.frontZ && p.z <= CAR.rearZ, `z=${p.z}`);
      assert.ok(standZone(p.layer, p.x, p.z), 'still standable');
    }
  });

  it('不能從車廂直接走到車頂（高度差太大）', () => {
    const p = makePlayerMotion(0);
    walk(p, 0, -1, 4);
    assert.equal(p.layer, LAYER_INTERIOR);
    assert.ok(Math.abs(p.y - CAR.floorY) < 0.01);
  });

  it('蹲下移動比較慢', () => {
    const a = makePlayerMotion(0), b = makePlayerMotion(0);
    walk(a, 0, 1, 0.3, false);
    walk(b, 0, 1, 0.3, true);
    const da = Math.abs(a.z - SPAWN_POINTS[0].z), db = Math.abs(b.z - SPAWN_POINTS[0].z);
    assert.ok(Math.abs(da - PLAYER.WALK_SPEED * 0.3) < 0.05, `walk ${da}`);
    assert.ok(Math.abs(db - PLAYER.CROUCH_SPEED * 0.3) < 0.05, `crouch ${db}`);
  });

  it('相同輸入得到完全相同的結果（預測與伺服器一致）', () => {
    const a = makePlayerMotion(2), b = makePlayerMotion(2);
    const inputs: MoveIntent[] = [];
    let seed = 7;
    for (let i = 0; i < 400; i++) {
      seed = (seed * 1103515245 + 12345) >>> 0;
      inputs.push({ moveX: ((seed >> 8) % 3) - 1, moveY: ((seed >> 12) % 3) - 1, yaw: (seed % 628) / 100, pitch: 0, crouch: (seed & 64) === 0 });
    }
    for (const inp of inputs) stepPlayerMotion(a, inp, SIM_DT);
    for (const inp of inputs) stepPlayerMotion(b, inp, SIM_DT);
    assert.deepEqual(copyMotion(makePlayerMotion(), a), copyMotion(makePlayerMotion(), b));
  });

  it('坐上駕駛座、離座回到走道', () => {
    const p = makePlayerMotion(0);
    assert.ok(inSeatRange(p, 1.0));
    placeInSeat(p);
    assert.ok(p.seated);
    assert.equal(p.x, DRIVER_SEAT.x);
    stepPlayerMotion(p, { moveX: 1, moveY: 1, yaw: 0, pitch: 0, crouch: false }, SIM_DT);
    assert.equal(p.x, DRIVER_SEAT.x, 'seated players do not walk');
    leaveSeat(p);
    assert.ok(!p.seated);
    assert.ok(standZone(p.layer, p.x, p.z));
  });

  it('同層玩家會互相推開', () => {
    const a = makePlayerMotion(0), b = makePlayerMotion(0);
    separatePlayers([a, b]);
    for (let i = 0; i < 10; i++) separatePlayers([a, b]);
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= PLAYER.RADIUS * 2 - 0.02);
  });
});
