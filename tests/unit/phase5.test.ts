/** Phase 5、6：金幣、商店、車庫、戰績、車漆同步、按鍵綁定 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { coinsForRace, PAINTS } from '../../shared/cosmetics.ts';
import { loadProgress, recordRace, buyPaint, selectPaint, resetProgress } from '../../client/core/progress.ts';
import { bindKey, keyOf, isKey, resetKeys, label } from '../../client/core/keymap.ts';
import { makeHarness } from '../helpers/lobbyHarness.ts';
import type { RaceResult } from '../../shared/protocol.ts';

const result = (over: Partial<RaceResult> = {}): RaceResult => ({
  reason: 'finish', distance: 5000, timeSec: 240, hp: 50, impacts: 2, winner: 'crew', ejected: 0,
  players: [
    { id: 1, name: 'a', character: 'cone', driveSec: 100, role: 'crew', fixes: 2, rescues: 1 },
    { id: 2, name: 'b', character: 'can', driveSec: 50, role: 'impostor', fixes: 0, rescues: 0 },
  ],
  ...over,
});

describe('金幣與進度', () => {
  it('金幣：距離＋終點＋勝利＋修理＋救援', () => {
    assert.equal(coinsForRace(result(), 1), 50 + 20 + 40 + 10 + 10);
    assert.equal(coinsForRace(result(), 2), 50 + 20);
    const solo = result({ players: [{ id: 1, name: 'a', character: 'cone', driveSec: 1, role: 'none', fixes: 0, rescues: 0 }] });
    assert.equal(coinsForRace(solo, 1), 50 + 20, 'no win bonus in the tutorial');
    assert.equal(coinsForRace(result({ reason: 'misvote', winner: 'impostor', distance: 1000 }), 2), 10 + 40);
  });

  it('記錄戰績、買車漆、選車漆、清除', () => {
    const p = resetProgress();
    assert.equal(recordRace(p, result(), 1), 130);
    assert.equal(p.races, 1); assert.equal(p.crewWins, 1); assert.equal(p.best, 240);
    assert.equal(loadProgress().coins, 130, 'saved');
    assert.equal(recordRace(p, result(), 1, 'k1'), 130);
    assert.equal(recordRace(p, result(), 1, 'k1'), -1, 'same race recorded once');
    p.coins = 130; p.races = 1;
    const red = PAINTS.find((x) => x.id === 'red')!;
    assert.equal(selectPaint(p, 'red'), false, 'not owned');
    assert.equal(buyPaint(p, 'red'), true);
    assert.equal(p.coins, 130 - red.price);
    assert.equal(buyPaint(p, 'gold'), false, 'too expensive');
    assert.equal(selectPaint(p, 'red'), true);
    assert.equal(loadProgress().paint, 'red');
    assert.equal(resetProgress().coins, 0);
  });

  it('房主的車漆會放在開賽資訊裡；不認得的車漆被忽略', () => {
    const h = makeHarness();
    const a = h.client('甲'); a.send({ t: 'create', dev: { straightRoad: true } });
    a.send({ t: 'paint', paint: 'pink' });
    const code = a.room!.code;
    const b = h.client('乙'); b.send({ t: 'join', code });
    b.send({ t: 'paint', paint: 'hacked' });
    const c = h.client('丙'); c.send({ t: 'join', code });
    for (const x of [a, b, c]) x.send({ t: 'ready', ready: true });
    a.send({ t: 'start' });
    for (const x of [a, b, c]) assert.equal(x.last('start')!.info.paint, 'pink');
    const room = [...h.lobby.rooms.values()][0];
    assert.equal(room.players.find((p) => p.id === b.youId)!.paint, 'blue');
  });
});

describe('按鍵綁定', () => {
  it('換鍵、衝突時互換、保留鍵不能綁、恢復預設', () => {
    resetKeys();
    assert.equal(keyOf('interact'), 'KeyE');
    assert.ok(bindKey('interact', 'KeyR'));
    assert.ok(isKey('interact', 'KeyR') && !isKey('interact', 'KeyE'));
    assert.ok(bindKey('repair', 'KeyR'));
    assert.equal(keyOf('interact'), 'KeyF', 'swapped');
    assert.equal(bindKey('crouch', 'KeyW'), false);
    assert.ok(isKey('grip', 'ShiftRight'));
    assert.equal(label('action'), 'Space');
    resetKeys();
    assert.equal(label('interact'), 'E');
  });
});
