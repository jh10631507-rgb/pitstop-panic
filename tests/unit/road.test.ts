import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateRoad, roadSample, roadProject, makeRoadPoint, makeProjection, segmentAt } from '../../shared/road.ts';
import { ROAD, RACE } from '../../shared/config.ts';

describe('道路生成', () => {
  it('同一個種子產生完全相同的道路', () => {
    const a = generateRoad(12345);
    const b = generateRoad(12345);
    assert.deepEqual(a.segments, b.segments);
    assert.deepEqual(Array.from(a.px), Array.from(b.px));
    assert.deepEqual(Array.from(a.py), Array.from(b.py));
  });

  it('不同種子產生不同道路', () => {
    const a = generateRoad(1);
    const b = generateRoad(2);
    assert.notDeepEqual(a.segments.map((s) => s.type), b.segments.map((s) => s.type));
  });

  it('50 段主線，起點前 300 m 與終點前 200 m 是直路', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const road = generateRoad(seed);
      const main = road.segments.filter((s) => s.s0 >= 0 && s.s0 < RACE.FINISH_DISTANCE);
      assert.equal(main.length, ROAD.SEGMENT_COUNT);
      for (let s = 0; s < ROAD.START_STRAIGHT; s += 50) assert.equal(segmentAt(road, s).type, 'straight');
      for (let s = RACE.FINISH_DISTANCE - ROAD.FINISH_STRAIGHT; s < RACE.FINISH_DISTANCE; s += 50) assert.equal(segmentAt(road, s).type, 'straight');
    }
  });

  it('起跑線在世界原點、朝 -Z', () => {
    const road = generateRoad(77);
    const p = roadSample(road, 0, makeRoadPoint());
    assert.ok(Math.abs(p.x) < 1e-9 && Math.abs(p.z) < 1e-9);
    assert.ok(Math.abs(p.heading) < 1e-9);
    const ahead = roadSample(road, 100, makeRoadPoint());
    assert.ok(ahead.z < -99, 'forward is -Z');
  });

  it('高架橋高度維持在範圍內', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const road = generateRoad(seed);
      for (let i = 0; i < road.count; i++) {
        assert.ok(road.py[i] >= ROAD.MIN_ELEVATION - 1 && road.py[i] <= ROAD.MAX_ELEVATION + 1, `seed ${seed} y=${road.py[i]}`);
      }
    }
  });

  it('投影可還原弧長與橫向偏移', () => {
    const road = generateRoad(99);
    const pt = makeRoadPoint();
    const pr = makeProjection();
    for (const s of [10, 437.5, 1888, 3333.3, 4999]) {
      for (const lat of [-5, -1, 0, 2.5, 5.5]) {
        roadSample(road, s, pt);
        const x = pt.x + pt.rx * lat, z = pt.z + pt.rz * lat;
        roadProject(road, x, z, s + 7, pr);
        assert.ok(Math.abs(pr.s - s) < 0.25, `s ${pr.s} vs ${s}`);
        assert.ok(Math.abs(pr.lateral - lat) < 0.05, `lat ${pr.lateral} vs ${lat}`);
      }
    }
  });

  it('提示值錯誤時仍能找到正確位置', () => {
    const road = generateRoad(5);
    const pt = roadSample(road, 2500, makeRoadPoint());
    const pr = roadProject(road, pt.x, pt.z, 0, makeProjection());
    assert.ok(Math.abs(pr.s - 2500) < 0.5, `got ${pr.s}`);
  });

  it('直線選項（開發測試用）', () => {
    const road = generateRoad(5, { straight: true });
    for (let i = 0; i < road.count; i += 10) assert.ok(Math.abs(road.heading[i]) < 1e-12);
  });
});
