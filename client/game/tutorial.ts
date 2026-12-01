/**
 * 教學關卡的目標清單（純客戶端顯示；比賽本身仍由頁內主機權威模擬）。
 * 目標可以任意順序完成，清單會標出下一個還沒完成的目標。
 */
import { TUTORIAL } from '../../shared/config.ts';
import { standZone } from '../../shared/carLayout.ts';

export const TUTORIAL_GOALS = ['seat', 'speed', 'exit', 'roof', 'crouch', 'finish'] as const;
export type TutorialGoal = typeof TUTORIAL_GOALS[number];

export interface TutorialInput {
  seated: boolean;
  speedKmh: number;
  toFinish: number;
  layer: number;
  x: number;
  z: number;
  crouch: boolean;
}

export class TutorialTracker {
  readonly done = new Set<TutorialGoal>();
  /** 這一幀剛完成的目標（給 HUD 做提示） */
  justCompleted: TutorialGoal | null = null;
  private wasSeated = false;

  update(s: TutorialInput): void {
    this.justCompleted = null;
    const mark = (g: TutorialGoal) => {
      if (this.done.has(g)) return;
      this.done.add(g);
      this.justCompleted = g;
    };
    if (s.seated) mark('seat');
    if (s.seated && s.speedKmh >= TUTORIAL.TARGET_KMH) mark('speed');
    if (this.wasSeated && !s.seated) mark('exit');
    this.wasSeated = s.seated;
    const onRoof = !s.seated && standZone(s.layer, s.x, s.z)?.name === 'roof';
    if (onRoof) mark('roof');
    if (onRoof && s.crouch) mark('crouch');
    if (s.toFinish <= 0.5) mark('finish');
  }

  get next(): TutorialGoal | null {
    return TUTORIAL_GOALS.find((g) => !this.done.has(g)) ?? null;
  }

  get complete(): boolean {
    return this.done.size === TUTORIAL_GOALS.length;
  }
}
