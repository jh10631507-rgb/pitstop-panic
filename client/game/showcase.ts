/**
 * 主選單與大廳的背景：本機模擬一台在高架橋上巡航的車（只供展示，不是遊戲流程）。
 * 主選單：三個角色站在車頂，攝影機緩慢環繞。大廳：車停在起跑線，房間裡的玩家站在車前。
 */
import type { Renderer, Camera } from '../render/gl.ts';
import { World } from '../scene/world.ts';
import type { Stage, CarRender, ActorRender } from './stage.ts';
import { createVehicle, stepVehicle, copyVehicle } from '../../shared/vehicle.ts';
import type { VehicleState } from '../../shared/vehicle.ts';
import { roadSample, makeRoadPoint } from '../../shared/road.ts';
import { SIM_DT } from '../../shared/config.ts';
import { quat, qnlerp, qyawPitch, qrotate, v3 } from '../../shared/math.ts';
import type { CharacterId } from '../../shared/protocol.ts';
import { lookAt, makeCamera } from './camera.ts';
import { WHEEL } from '../../shared/carLayout.ts';

const SHOWCASE_SEED = 20261201;

export interface LobbyActor {
  id: number;
  character: CharacterId;
}

export class Showcase {
  readonly world: World;
  readonly cam: Camera = makeCamera();
  mode: 'menu' | 'lobby' = 'menu';
  lobbyActors: LobbyActor[] = [];
  private stage: Stage;
  private cur: VehicleState;
  private prev: VehicleState;
  private acc = 0;
  private t = 0;
  private spin = [0, 0, 0, 0];
  private car: CarRender = { px: 0, py: 0, pz: 0, q: quat(), comp: [0, 0, 0, 0], spin: this.spin, steer: 0, speed: 0 };
  private actors: ActorRender[] = [];
  private pt = makeRoadPoint();
  private reduceMotion: boolean;

  constructor(r: Renderer, stage: Stage, detail: number) {
    this.stage = stage;
    this.world = new World(r, SHOWCASE_SEED, false, detail);
    this.cur = createVehicle(this.world.road, 360);
    this.prev = createVehicle(this.world.road, 360);
    this.world.update(this.cur.s, true);
    this.reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  }

  attach(): void {
    this.stage.world = this.world;
  }

  setMode(mode: 'menu' | 'lobby'): void {
    if (mode === this.mode) return;
    this.mode = mode;
    if (mode === 'lobby') {
      copyVehicle(this.cur, createVehicle(this.world.road, 40));
      copyVehicle(this.prev, this.cur);
    }
  }

  private drive(): void {
    const v = this.cur;
    const road = this.world.road;
    if (this.mode === 'lobby') {
      stepVehicle(v, { mode: 'parked', throttle: 0, brake: 1, steer: 0 }, road, SIM_DT);
      return;
    }
    // 循線駕駛（只用於展示畫面）
    roadSample(road, v.s + 14, this.pt);
    const dx = this.pt.x - v.px, dz = this.pt.z - v.pz;
    const desired = Math.atan2(-dx, -dz);
    const o = { yaw: 0, pitch: 0 };
    qyawPitch(quat(v.qx, v.qy, v.qz, v.qw), o);
    let err = desired - o.yaw;
    while (err > Math.PI) err -= Math.PI * 2;
    while (err < -Math.PI) err += Math.PI * 2;
    const steer = Math.max(-1, Math.min(1, -err * 5 - v.lateral * 0.05));
    const kmh = v.speed * 3.6;
    stepVehicle(v, { mode: 'driver', throttle: kmh < 72 ? 0.7 : 0, brake: 0, steer }, road, SIM_DT);
    if (v.s > road.sMax - 600) {
      copyVehicle(v, createVehicle(road, 360));
      copyVehicle(this.prev, v);
    }
  }

  update(dt: number): void {
    this.t += dt;
    this.acc += dt;
    let n = 0;
    while (this.acc >= SIM_DT && n < 4) {
      copyVehicle(this.prev, this.cur);
      this.drive();
      this.acc -= SIM_DT;
      n++;
    }
    if (this.acc > SIM_DT) this.acc = 0;
    const a = this.acc / SIM_DT;
    const p = this.prev, c = this.cur;
    this.car.px = p.px + (c.px - p.px) * a;
    this.car.py = p.py + (c.py - p.py) * a;
    this.car.pz = p.pz + (c.pz - p.pz) * a;
    qnlerp(this.car.q, quat(p.qx, p.qy, p.qz, p.qw), quat(c.qx, c.qy, c.qz, c.qw), a);
    for (let i = 0; i < 4; i++) this.car.comp[i] = p.comp[i] + (c.comp[i] - p.comp[i]) * a;
    this.car.steer = c.steer;
    this.car.speed = c.speed;
    for (let i = 0; i < 4; i++) this.spin[i] = (this.spin[i] + (c.speed / WHEEL.radius) * dt) % (Math.PI * 2);
    this.world.update(c.s);
    this.updateActors();
    this.updateCamera();
  }

  private updateActors(): void {
    this.actors.length = 0;
    if (this.mode === 'menu') {
      const crew: [CharacterId, number, number, number][] = [['cone', -0.5, 0.25, -0.35], ['can', 0.48, 0.65, 0.4], ['nut', 0.05, 1.1, 2.9]];
      crew.forEach(([ch, x, z, yaw], i) => {
        this.actors.push({ id: 900 + i, character: ch, x, y: 2.4, z, yaw, pitch: Math.sin(this.t * 0.7 + i) * 0.2, crouch: i === 2, seated: false, hold: 0, connected: true, visible: true });
      });
    } else {
      const n = this.lobbyActors.length;
      this.lobbyActors.forEach((la, i) => {
        // 鏡頭在車前朝後看：車的 +X 在畫面左邊，讓 P1 角色站在 P1 看板上方
        const x = (1 - i) * 1.75;
        this.actors.push({ id: la.id, character: la.character, x, y: 0, z: -3.9, yaw: 0, pitch: -0.1, crouch: false, seated: false, hold: 0, connected: true, visible: true });
      });
      void n;
    }
  }

  private updateCamera(): void {
    const c = this.car;
    const q = c.q;
    const target = v3();
    const eye = v3();
    if (this.mode === 'menu') {
      const speed = this.reduceMotion ? 0.02 : 0.07;
      const ang = this.t * speed + 2.3;
      const local = v3(Math.sin(ang) * 8.5, 3.4 + Math.sin(this.t * 0.11) * 0.6, Math.cos(ang) * 8.5 - 1);
      qrotate(eye, q, local);
      qrotate(target, q, v3(0, 1.5, 0.2));
    } else {
      qrotate(eye, q, v3(0.3, 1.75, -9.2));
      qrotate(target, q, v3(0.05, 0.4, -3.4));
    }
    lookAt(this.cam, c.px + eye.x, c.py + eye.y, c.pz + eye.z, c.px + target.x, c.py + target.y, c.pz + target.z, this.mode === 'menu' ? 62 : 64);
  }

  draw(dt: number): void {
    this.stage.draw(this.cam, this.car, this.actors, null, dt);
  }

  /** 大廳：角色頭頂的螢幕位置（讓名牌對齊） */
  actorScreen(cssW: number, cssH: number): { id: number; x: number; y: number }[] {
    const out: { id: number; x: number; y: number }[] = [];
    const pos = { x: 0, y: 0, depth: 0 };
    const w = v3();
    for (const a of this.actors) {
      qrotate(w, this.car.q, v3(a.x, a.y + this.stage.headOffset(a.character), a.z));
      if (this.stage.r.project(this.car.px + w.x - this.cam.x, this.car.py + w.y - this.cam.y, this.car.pz + w.z - this.cam.z, cssW, cssH, pos)) {
        out.push({ id: a.id, x: pos.x, y: pos.y });
      }
    }
    return out;
  }

  dispose(): void {
    this.world.dispose();
  }
}
