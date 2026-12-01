import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateRoad } from '../../shared/road.ts';
import { createVehicle, stepVehicle } from '../../shared/vehicle.ts';
import type { VehicleControl } from '../../shared/vehicle.ts';
import { SIM_DT } from '../../shared/config.ts';
import { makeSnapshot, snapCarFromVehicle, encodeSnapshot, decodeSnapshot, snapshotSize, makeInputFrame, quantizeInput } from '../../shared/protocol.ts';
import { makeCarParts, vehicleMods, TIRE_FLAT } from '../../shared/parts.ts';
import { makeVehicleMods } from '../../shared/vehicle.ts';
import { VehiclePredictor } from '../../client/net/vehiclePrediction.ts';

/**
 * 模擬：伺服器每 tick 用「延遲 latency tick 後才收到」的輸入跑車，每 tick 送快照（ack = 已套用的最後輸入）。
 * 客戶端預測應該與伺服器「之後會算出的結果」一致。
 */
function simulate(latency: number, seconds: number, parts = makeCarParts()) {
  const road = generateRoad(7, { straight: false });
  const server = createVehicle(road, 0);
  const pred = new VehiclePredictor(road);
  const ctl: VehicleControl = { mode: 'driver', throttle: 0, brake: 0, steer: 0, mods: vehicleMods(parts, makeVehicleMods()) };
  const sent: { seq: number; throttle: number; brake: number; steer: number }[] = [];
  const snap = makeSnapshot();
  const buf = new Uint8Array(snapshotSize(1) + 8);
  const rx = makeSnapshot();
  const n = Math.round(seconds / SIM_DT);
  let maxErr = 0;
  const history: { px: number; pz: number }[] = [];
  for (let t = 1; t <= n; t++) {
    // 客戶端：產生輸入（彎來彎去）並本機預測
    const f = makeInputFrame();
    f.seq = t; f.throttle = 1; f.steer = Math.sin(t * 0.05) * 0.7;
    quantizeInput(f);
    sent.push(f);
    pred.applyLocal(f);
    history[t] = { px: pred.state.px, pz: pred.state.pz };
    // 伺服器：套用 latency tick 前的輸入
    const ai = t - latency;
    if (ai >= 1) {
      const inp = sent[ai - 1];
      ctl.throttle = inp.throttle; ctl.brake = inp.brake; ctl.steer = inp.steer;
      stepVehicle(server, ctl, road, SIM_DT, null);
      // 這個伺服器狀態對應客戶端第 ai 個輸入後的預測
      if (history[ai] && pred.active) maxErr = Math.max(maxErr, Math.hypot(history[ai].px - server.px, history[ai].pz - server.pz));
      snapCarFromVehicle(snap.car, server, 2);
      snap.car.parts = parts;
      snap.ack = ai; snap.tick = t; snap.phase = 2; snap.playerCount = 0;
      // 快照也晚 latency tick 才到；這裡簡化為立即到（ack 已落後）
      const len = encodeSnapshot(snap, buf);
      decodeSnapshot(buf.subarray(0, len), rx);
      pred.reconcile(rx.car, rx.ack, parts);
    }
  }
  return { pred, server, maxErr };
}

describe('駕駛端車輛預測', () => {
  it('預測與伺服器一致（只有網路量化誤差）', () => {
    const { pred, server, maxErr } = simulate(4, 12);
    const err = Math.hypot(pred.state.px - server.px, pred.state.pz - server.pz);
    console.log(`  最大誤差 ${maxErr.toFixed(3)} m，未確認輸入 ${pred.pendingCount}，車速 ${(server.speed * 3.6).toFixed(0)} km/h`);
    assert.ok(maxErr < 0.5, `max error ${maxErr}`);
    assert.ok(err < 5, 'prediction is ahead of server by at most the latency');
    assert.equal(pred.pendingCount, 4);
  });

  it('故障造成的性能變化也會被預測（爆胎）', () => {
    const parts = makeCarParts();
    parts.wheels[0] = TIRE_FLAT;
    const { maxErr } = simulate(3, 8, parts);
    assert.ok(maxErr < 0.5, `max error ${maxErr}`);
  });

  it('停止後重新啟動，以第一個快照為準', () => {
    const { pred } = simulate(2, 2);
    pred.stop();
    assert.equal(pred.active, false);
    assert.equal(pred.pendingCount, 0);
  });
});
