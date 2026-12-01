import { label } from '../core/keymap.ts';
/** 比賽 HUD（規格第 14 節）：左上路程、上方中央儀表、底部互動提示與姿勢、中央準心與長按進度環。 */
import { h, setText } from './dom.ts';
import { t } from '../core/i18n.ts';
import { settings, isTouchDevice } from '../core/settings.ts';
import type { RaceHud, Prompt } from '../game/race.ts';
import { FAULT_IDS, TIRE_LEAK, TIRE_FLAT, TIRE_LOOSE, WHEEL_SUSP_BROKEN, ENGINE_FIRE, ENGINE_STALL, BODY_HOOD, BODY_MUD, BODY_BATTERY, KITS } from '../../shared/parts.ts';
import type { CarParts, FaultId } from '../../shared/parts.ts';
import { NITRO } from '../../shared/config.ts';
import type { MessageKey } from '../core/i18n.ts';
import type { CharacterId } from '../../shared/protocol.ts';
import { NET, TUTORIAL } from '../../shared/config.ts';
import { TUTORIAL_GOALS } from '../game/tutorial.ts';
import type { TutorialTracker, TutorialGoal } from '../game/tutorial.ts';

export interface PerfInfo {
  fps: number;
  p95: number;
  cpu: number;
  draws: number;
  tris: number;
  scale: number;
  hz: number;
  rtt: number;
  kbps: number;
}

export interface TagInfo { id: number; x: number; y: number; dist: number; visible: boolean }

const RING_C = 2 * Math.PI * 24;

export class Hud {
  readonly root: HTMLElement;
  private route: HTMLElement;
  private routeKm: HTMLElement;
  private routeKmNum: HTMLElement;
  private routeTime: HTMLElement;
  private routeFill: HTMLElement;
  private dash: HTMLElement;
  private speed: HTMLElement;
  private hpNum: HTMLElement;
  private cells: HTMLElement[] = [];
  private perf: HTMLElement;
  private fps: HTMLElement;
  private perfDetail: HTMLElement;
  private banner: HTMLElement;
  private toasts: HTMLElement;
  private crosshair: HTMLElement;
  private ring: SVGSVGElement;
  private ringFg: SVGCircleElement;
  private prompt: HTMLElement;
  private hint: HTMLElement;
  private stance: HTMLElement;
  private stanceLabel: HTMLElement;
  private countdown: HTMLElement;
  private countLabel: HTMLElement;
  private countNum: HTMLElement;
  private tags: HTMLElement;
  private tagEls = new Map<number, HTMLElement>();
  private clickToPlay: HTMLElement;
  private lastCount = -1;
  private lastHp = 100;
  private textTimer = 0;
  private tut: HTMLElement;
  private tutCount: HTMLElement;
  private tutRows = new Map<TutorialGoal, HTMLElement>();
  private tutSig = '';
  private tutDoneShown = false;
  // ── Phase 2 ──
  private heatFill: HTMLElement;
  private heatRow: HTMLElement;
  private nitroPips: HTMLElement[] = [];
  private kitNum: HTMLElement;
  private faults: HTMLElement;
  private faultSig = '';
  private toolBadge: HTMLElement;
  private overboard: HTMLElement;
  private overboardBar: HTMLElement;
  private overboardSec: HTMLElement;
  private overboardKey: HTMLElement;
  private edge: HTMLElement;
  // ── Phase 3、4 ──
  private roleCard: HTMLElement;
  private roleSig = '';
  private badge: HTMLElement;
  private skill: HTMLElement;
  private alert: HTMLElement;
  private collapse: HTMLElement;

  constructor(parent: HTMLElement) {
    this.routeKmNum = h('span', {}, ['5.00']);
    this.routeKm = h('span', { class: 'route-km' }, [this.routeKmNum, h('small', {}, ['km'])]);
    this.routeTime = h('span', { class: 'route-time' });
    this.routeFill = h('div', { class: 'route-fill' });
    this.route = h('div', { class: 'hud-route' }, [
      h('div', { class: 'route-meta' }, [
        h('div', {}, [h('div', { class: 'route-label' }, [t('hud.toFinish')]), this.routeKm]),
        h('div', { style: 'text-align:right' }, [h('div', { class: 'route-label' }, [t('hud.time')]), this.routeTime]),
      ]),
      h('div', { class: 'route-track' }, [this.routeFill, h('div', { class: 'route-flag' })]),
    ]);
    this.speed = h('span', { class: 'num' }, ['0']);
    this.hpNum = h('b', {}, ['100']);
    const cellsWrap = h('div', { class: 'hp-cells', 'aria-hidden': 'true' });
    for (let i = 0; i < 10; i++) { const c = h('i', { class: 'on' }); this.cells.push(c); cellsWrap.append(c); }
    // 車況：引擎熱度、氮氣、修補包
    this.heatFill = h('i', {});
    this.heatRow = h('div', { class: 'car-heat' }, [h('span', {}, [t('hud.heat')]), h('div', { class: 'heat-bar' }, [this.heatFill])]);
    const pips = h('span', { class: 'nitro-pips', 'aria-hidden': 'true' });
    for (let i = 0; i < NITRO.CHARGES; i++) { const pip = h('i', { class: 'on' }); this.nitroPips.push(pip); pips.append(pip); }
    this.kitNum = h('b', {}, [String(KITS.COUNT)]);
    const carCol = h('div', { class: 'dash-car' }, [
      this.heatRow,
      h('div', { class: 'car-row' }, [h('span', {}, [t('hud.nitro')]), pips, h('span', { class: 'car-kits' }, [t('hud.kits'), this.kitNum])]),
    ]);
    this.dash = h('div', { class: 'hud-dash' }, [
      h('div', { class: 'dash-speed' }, [this.speed, h('span', { class: 'unit' }, [t('hud.kmh')])]),
      h('div', { class: 'dash-hp' }, [h('div', { class: 'row' }, [h('span', {}, [t('hud.hp')]), this.hpNum]), cellsWrap]),
      carCol,
    ]);
    this.faults = h('ul', { class: 'hud-faults', 'aria-label': t('hud.faults') });
    this.toolBadge = h('div', { class: 'hud-tool', hidden: true });
    this.overboardBar = h('i', {});
    this.overboardSec = h('span', { class: 'ob-sec' });
    this.overboardKey = h('span', { class: 'keycap' }, ['Space']);
    this.overboard = h('div', { class: 'hud-overboard', hidden: true, role: 'alert' }, [
      h('div', { class: 'ob-title' }, [t('hud.overboard')]),
      h('div', { class: 'ob-how' }, [h('span', {}, [t('hud.mash')]), this.overboardKey, h('span', {}, [t('hud.climbBack')])]),
      h('div', { class: 'ob-bar' }, [this.overboardBar]),
      this.overboardSec,
    ]);
    this.edge = h('div', { class: 'hud-edge', hidden: true });
    this.fps = h('span', { class: 'fps' }, ['--']);
    this.perfDetail = h('div', { class: 'detail' });
    this.perf = h('div', { class: 'hud-perf' }, [this.fps, h('span', {}, [t('perf.fps')]), this.perfDetail]);
    this.banner = h('div', { class: 'hud-banner', hidden: true });
    this.toasts = h('div', { class: 'hud-toasts', 'aria-live': 'polite' });
    this.crosshair = h('div', { class: 'crosshair' });
    this.ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.ring.setAttribute('class', 'hold-ring');
    this.ring.setAttribute('viewBox', '0 0 56 56');
    this.ring.innerHTML = `<circle class="bg" cx="28" cy="28" r="24"/><circle class="fg" cx="28" cy="28" r="24" stroke-dasharray="${RING_C}" stroke-dashoffset="${RING_C}"/>`;
    this.ringFg = this.ring.querySelector('.fg') as SVGCircleElement;
    this.prompt = h('div', { class: 'hud-prompt', hidden: true });
    this.hint = h('div', { class: 'hud-hint', hidden: true });
    this.stanceLabel = h('span', {});
    this.stance = h('div', { class: 'hud-stance' }, [h('span', { class: 'pip' }), this.stanceLabel]);
    this.countLabel = h('div', { class: 'label' }, [t('hud.countdown')]);
    this.countNum = h('div', { class: 'num' });
    this.countdown = h('div', { class: 'countdown', hidden: true }, [this.countLabel, this.countNum]);
    this.tags = h('div', { class: 'nametags' });
    this.clickToPlay = h('div', { class: 'click-to-play', hidden: true }, [t('app.clickToPlay')]);
    // 教學清單
    this.tutCount = h('span', { class: 'tut-count' });
    const tutList = h('ol', { class: 'tut-list' });
    for (const g of TUTORIAL_GOALS) {
      const row = h('li', {}, [h('span', { class: 'tut-box', 'aria-hidden': 'true' }), h('span', { class: 'tut-text' })]);
      this.tutRows.set(g, row);
      tutList.append(row);
    }
    this.tut = h('section', { class: 'hud-tut', hidden: true, 'aria-label': t('tut.title') }, [
      h('div', { class: 'tut-head' }, [h('span', {}, [t('tut.title')]), this.tutCount]),
      tutList,
    ]);
    this.roleCard = h('div', { class: 'hud-role', hidden: true, role: 'status' });
    this.badge = h('div', { class: 'hud-badge', hidden: true });
    this.skill = h('div', { class: 'hud-skill', hidden: true });
    this.alert = h('div', { class: 'hud-alert', hidden: true, role: 'alert' });
    this.collapse = h('div', { class: 'hud-collapse', hidden: true });
    this.root = h('div', { class: 'hud', hidden: true }, [
      this.roleCard, this.badge, this.skill, this.alert, this.collapse,
      this.edge, this.tags, this.route, this.tut, this.dash, this.faults, this.toolBadge, this.overboard, this.perf, this.banner, this.toasts, this.crosshair, this.ring, this.prompt, this.hint,
      this.stance, this.countdown, this.clickToPlay,
    ]);
    parent.append(this.root);
    this.applySettings();
    settings.onChange(() => this.applySettings());
  }

  private applySettings(): void {
    const s = settings.value;
    document.documentElement.style.setProperty('--hud', String(s.hudScale));
    this.perf.hidden = !s.showFps;
  }

  show(v: boolean): void {
    this.root.hidden = !v;
  }

  togglePerfDetail(): void {
    this.perf.hidden = false;
    this.perf.classList.toggle('is-open');
  }

  setClickToPlay(v: boolean): void {
    this.clickToPlay.hidden = !v;
  }

  toast(text: string, kind: 'bad' | 'info' = 'bad', ms = 2600): void {
    const el = h('div', { class: `toast${kind === 'info' ? ' is-info' : ''}` }, [text]);
    this.toasts.append(el);
    while (this.toasts.children.length > 3) this.toasts.firstElementChild?.remove();
    setTimeout(() => el.remove(), ms);
  }

  flashHit(): void {
    this.dash.classList.remove('is-hit');
    void this.dash.offsetWidth;
    this.dash.classList.add('is-hit');
  }

  updatePerf(p: PerfInfo): void {
    setText(this.fps, String(Math.round(p.fps)));
    this.fps.classList.toggle('is-low', p.fps < p.hz * 0.9);
    if (this.perf.classList.contains('is-open')) {
      this.perfDetail.innerHTML = '';
      this.perfDetail.append(
        h('div', {}, [t('perf.target', { hz: p.hz })]),
        h('div', {}, [`p95 ${p.p95.toFixed(1)} ms / CPU ${p.cpu.toFixed(2)} ms`]),
        h('div', {}, [`draw ${p.draws} / tri ${(p.tris / 1000).toFixed(1)}k`]),
        h('div', {}, [t('perf.scale', { p: Math.round(p.scale * 100) })]),
        h('div', {}, [`RTT ${Math.round(p.rtt)} ms / ${p.kbps.toFixed(1)} KB/s`]),
      );
    }
  }

  update(r: RaceHud, dt: number): void {
    const touch = isTouchDevice();
    this.textTimer -= dt;
    const slowText = this.textTimer <= 0;
    if (slowText) this.textTimer = 1 / 20;

    // 倒數（唯一的大型動畫時刻）
    const showCount = r.phase === 'countdown' || (r.phase === 'race' && r.raceTime < 0.9);
    this.countdown.hidden = !showCount;
    if (showCount) {
      const n = r.phase === 'countdown' ? Math.ceil(r.countdown) : 0;
      if (n !== this.lastCount) {
        this.lastCount = n;
        setText(this.countNum, n > 0 ? String(n) : t('hud.go'));
        this.countNum.classList.toggle('is-go', n <= 0);
        this.countLabel.hidden = n <= 0;
        this.countNum.classList.remove('tick');
        void this.countNum.offsetWidth;
        this.countNum.classList.add('tick');
      }
    }

    if (slowText) {
      const km = r.toFinish / 1000;
      setText(this.routeKmNum, km.toFixed(2));
      const sec = Math.floor(r.raceTime);
      setText(this.routeTime, `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`);
      setText(this.speed, String(Math.round(r.speedKmh)));
      setText(this.hpNum, String(Math.round(r.hp)));
    }
    this.routeFill.style.transform = `scaleX(${r.progress.toFixed(4)})`;
    if (r.hp !== this.lastHp) {
      const on = Math.ceil(r.hp / 10);
      this.cells.forEach((c, i) => c.classList.toggle('on', i < on));
      this.dash.classList.toggle('is-warn', r.hp <= 50 && r.hp > 25);
      this.dash.classList.toggle('is-danger', r.hp <= 25);
      this.lastHp = r.hp;
    }

    // 狀態橫幅
    let banner = '';
    let bad = false;
    if (r.reconnecting) { banner = t('hud.reconnecting'); bad = true; }
    else if (r.rtt > NET.LAG_WARN_MS) { banner = t('hud.lag', { ms: Math.round(r.rtt) }); bad = true; }
    else if (r.edge && !r.tether) { banner = t('hud.edge', { grip: touch ? t('touch.grip') : label('grip') }); bad = true; }
    else if (r.overboard.length && !r.tether) { banner = t('hud.mateOverboard', { name: r.overboard[0], use: touch ? t('touch.interact') : label('interact') }); bad = true; }
    else if (r.launch) banner = t('hud.launch');
    else if (r.noDriver) { banner = t('hud.noDriver'); bad = true; }
    this.banner.hidden = !banner;
    if (banner) { setText(this.banner, banner); this.banner.classList.toggle('is-bad', bad); }

    // 互動提示與長按進度環
    const keys: PromptKeys = touch
      ? { use: t('touch.interact'), fix: t('touch.repair'), grip: t('touch.grip'), action: t('touch.nitro') }
      : { use: label('interact'), fix: label('repair'), grip: label('grip'), action: label('action') };
    const p = r.prompt;
    if (p) {
      const view = promptView(p, keys);
      this.prompt.hidden = false;
      this.prompt.classList.toggle('is-muted', view.muted);
      this.prompt.classList.toggle('is-warn', view.warn);
      if (this.prompt.dataset.sig !== view.sig) {
        this.prompt.dataset.sig = view.sig;
        this.prompt.innerHTML = '';
        for (const seg of view.parts) this.prompt.append(seg.key ? h('span', { class: 'keycap' }, [seg.key]) : h('span', {}, [seg.text ?? '']));
      }
    } else this.prompt.hidden = true;
    const progress = r.tether ? 0 : Math.max(promptProgress(p), r.skill && r.skill.kind !== 'drone' ? r.skill.progress : 0);
    this.ring.style.display = progress > 0 ? '' : 'none';
    this.ringFg.setAttribute('stroke-dashoffset', String(RING_C * (1 - progress)));
    this.crosshair.hidden = r.seated && !settings.value.comfort;

    this.hint.hidden = !r.driverHint || touch;
    if (!this.hint.hidden) setText(this.hint, t('hud.driveKeys', { nitro: label('action') }));

    this.stance.classList.toggle('is-crouch', r.crouch && !r.seated);
    this.stance.classList.toggle('is-drive', r.seated);
    this.stance.classList.toggle('is-grip', r.grip);
    const stanceText = r.seated ? t('hud.driving') : r.grip ? t('hud.gripping') : r.crouch ? t('hud.crouch') : t('hud.stand');
    const gripHint = !r.seated && !r.grip && r.gripAvail && !touch ? t('hud.gripHint', { grip: label('grip') }) : '';
    setText(this.stanceLabel, gripHint ? `${stanceText}　${gripHint}` : stanceText);

    this.updatePhase34(r, slowText, touch);
    // ── Phase 2：車況、故障、工具、甩飛 ──
    this.updateCar(r.parts, slowText);
    this.toolBadge.hidden = !r.tool;
    if (r.tool) setText(this.toolBadge, t('hud.holding', { tool: t(`tool.${r.tool}` as MessageKey) }));
    this.edge.hidden = !r.edge || !!r.tether;
    this.overboard.hidden = !r.tether;
    if (r.tether) {
      this.overboardBar.style.transform = `scaleX(${Math.min(1, r.tether.progress).toFixed(3)})`;
      if (slowText) setText(this.overboardSec, r.ropeCut ? t('hud.cutYou', { n: Math.ceil(r.tether.sec) }) : t('hud.respawnIn', { n: Math.ceil(r.tether.sec) }));
      this.overboard.classList.toggle('is-cut', r.ropeCut);
      setText(this.overboardKey, touch ? t('touch.climb') : 'Space');
    }
  }

  private updatePhase34(r: RaceHud, slow: boolean, touch: boolean): void {
    // 身分卡：倒數期間（與開賽後 4 秒）顯示
    const showRole = r.role !== 'none' && (r.phase === 'countdown' || (r.phase === 'race' && r.raceTime < 4));
    this.roleCard.hidden = !showRole;
    if (showRole && this.roleSig !== r.role) {
      this.roleSig = r.role;
      this.roleCard.innerHTML = '';
      this.roleCard.classList.toggle('is-impostor', r.role === 'impostor');
      this.roleCard.append(
        h('div', { class: 'rl-label' }, [t('role.you')]),
        h('div', { class: 'rl-name' }, [t(`role.${r.role}` as MessageKey)]),
        h('div', { class: 'rl-goal' }, [t(`role.${r.role}.goal` as MessageKey)]),
        h('div', { class: 'rl-secret' }, [t('role.secret')]),
      );
    }
    this.badge.hidden = r.role === 'none' || r.phase === 'results';
    if (!this.badge.hidden && slow) {
      const txt = t(`role.${r.role}` as MessageKey) + (r.hasImpostor && !touch ? `　${t('hud.voteKey', { key: label('vote') })}` : '');
      setText(this.badge, txt);
      this.badge.classList.toggle('is-impostor', r.role === 'impostor');
    }
    // 內鬼技能
    const sk = r.skill;
    this.skill.hidden = !sk || r.phase !== 'race';
    if (sk && slow) {
      const key = touch ? t('touch.sabotage') : label('sabotage');
      let text = '';
      let cd = sk.cd;
      if (sk.kind === 'cut') text = sk.cd > 0 ? t('hud.cutCd', { s: sk.cd }) : `${t('hud.hold')} ${key} ${t('hud.cut', { name: sk.name })}`;
      else if (sk.kind === 'sabotage') text = sk.cd > 0 ? t('hud.skillCd', { s: sk.cd }) : `${t('hud.hold')} ${key} ${t('hud.sabotage', { target: t(`target.${sk.target}` as MessageKey) })}`;
      else { text = sk.cd > 0 ? t('hud.skillCd', { s: sk.cd }) : `${key} ${t('hud.callDrone')}`; cd = sk.cd; }
      setText(this.skill, text);
      this.skill.classList.toggle('is-cd', cd > 0);
    }
    // 無人機警示
    let alert = '';
    if (r.phase === 'race') {
      if (r.drone.state === 2) alert = t('hud.drone', { s: Math.ceil(r.drone.timer), n: r.drone.hits, use: touch ? t('touch.interact') : label('interact') });
      else if (r.drone.state === 1) alert = t('hud.droneFar');
      else if (r.collapseGap !== null && r.collapseGap < 60) alert = t('hud.collapseNear');
    }
    this.alert.hidden = !alert;
    if (alert && slow) setText(this.alert, alert);
    // 崩塌線距離
    this.collapse.hidden = r.collapseGap === null || r.phase !== 'race';
    if (r.collapseGap !== null && slow) {
      setText(this.collapse, `${t('hud.collapse')} −${r.collapseGap} m`);
      this.collapse.classList.toggle('is-near', r.collapseGap < 150);
    }
  }

  private updateCar(pt: CarParts, slow: boolean): void {
    this.heatFill.style.transform = `scaleX(${pt.heat.toFixed(3)})`;
    this.heatRow.classList.toggle('is-hot', pt.heat > 0.75);
    this.heatRow.classList.toggle('is-fire', (pt.engine & ENGINE_FIRE) !== 0);
    this.nitroPips.forEach((pip, i) => pip.classList.toggle('on', i < pt.nitro));
    this.dash.classList.toggle('is-nitro', pt.nitroActive);
    if (!slow) return;
    setText(this.kitNum, String(pt.kits));
    const list = activeFaults(pt);
    const sig = list.join(',');
    if (sig === this.faultSig) return;
    this.faultSig = sig;
    this.faults.innerHTML = '';
    for (const f of list) {
      const [id, where] = f.split('@') as [FaultId, string | undefined];
      const label = t(`fault.${id}` as MessageKey) + (where !== undefined ? `・${t(`wheel.${where}` as MessageKey)}` : '');
      this.faults.append(h('li', { class: `fault fault-${id}` }, [label]));
    }
  }

  /** 遠端玩家名牌 */
  updateTags(tags: TagInfo[], names: Map<number, string>, chars: Map<number, CharacterId>, offline: Set<number>): void {
    const seen = new Set<number>();
    for (const tg of tags) {
      seen.add(tg.id);
      let el = this.tagEls.get(tg.id);
      if (!el) {
        el = h('div', { class: 'tag', style: `--char: var(--${chars.get(tg.id) ?? 'cone'})` }, [names.get(tg.id) ?? '?']);
        this.tags.append(el);
        this.tagEls.set(tg.id, el);
      }
      const show = tg.visible && tg.dist < 40;
      el.hidden = !show;
      if (show) {
        const s = Math.max(0.7, Math.min(1, 6 / Math.max(1, tg.dist)));
        el.style.transform = `translate(${tg.x.toFixed(1)}px, ${tg.y.toFixed(1)}px) translate(-50%, -100%) scale(${s.toFixed(2)})`;
        el.classList.toggle('is-offline', offline.has(tg.id));
      }
    }
    for (const [id, el] of this.tagEls) if (!seen.has(id)) { el.remove(); this.tagEls.delete(id); }
  }

  /** 教學關卡：顯示或隱藏目標清單 */
  setTutorial(on: boolean): void {
    this.tut.hidden = !on;
    this.tutSig = '';
    this.tutDoneShown = false;
  }

  updateTutorial(tr: TutorialTracker): void {
    if (tr.justCompleted) this.toast(t('tut.ok', { goal: this.goalText(tr.justCompleted) }), 'info');
    if (tr.complete && !this.tutDoneShown) {
      this.tutDoneShown = true;
      this.toast(t('tut.done'), 'info', 6000);
    }
    const sig = `${[...tr.done].join(',')}|${tr.next}|${isTouchDevice()}`;
    if (sig === this.tutSig) return;
    this.tutSig = sig;
    for (const [g, row] of this.tutRows) {
      row.classList.toggle('is-done', tr.done.has(g));
      row.classList.toggle('is-next', tr.next === g);
      setText(row.lastElementChild as HTMLElement, this.goalText(g));
    }
    setText(this.tutCount, t('tut.progress', { n: tr.done.size, total: TUTORIAL_GOALS.length }));
  }

  private goalText(g: TutorialGoal): string {
    const touch = isTouchDevice();
    switch (g) {
      case 'seat': return t('tut.seat', { key: touch ? t('touch.interact') : label('interact') });
      case 'speed': return t('tut.speed', { kmh: TUTORIAL.TARGET_KMH });
      case 'exit': return t('tut.exit', { key: touch ? t('touch.exit') : label('interact') });
      case 'roof': return t('tut.roof');
      case 'crouch': return t('tut.crouch', { key: touch ? t('touch.crouch') : label('crouch') });
      case 'finish': return t('tut.finish');
    }
  }

  reset(): void {
    this.lastCount = -1;
    this.lastHp = -1;
    this.roleSig = '';
    for (const el of this.tagEls.values()) el.remove();
    this.tagEls.clear();
  }
}

interface PromptKeys { use: string; fix: string; grip: string; action: string }
interface PromptSeg { text?: string; key?: string }

/** 把提示轉成「文字＋按鍵」片段（sig 不變就不重畫 DOM） */
function promptView(p: NonNullable<Prompt>, k: PromptKeys): { parts: PromptSeg[]; sig: string; muted: boolean; warn: boolean } {
  const parts: PromptSeg[] = [];
  let muted = false, warn = false;
  const txt = (text: string) => parts.push({ text });
  const key = (key: string) => parts.push({ key });
  switch (p.kind) {
    case 'seat': txt(t('hud.hold')); key(k.use); txt(t('hud.seat')); break;
    case 'seatBusy':
      if (p.requested) { muted = true; txt(t('hud.requested')); break; }
      if (p.cooldown) { muted = true; txt(t('hud.grabCooldown')); break; }
      txt(t('hud.tap')); key(k.use); txt(t('hud.requestSeat')); txt('・'); txt(t('hud.hold3')); key(k.use); txt(t('hud.grab'));
      warn = p.progress > 0;
      break;
    case 'exit':
      if (p.request) { txt(t('hud.wantsSeat', { name: p.request })); key(k.use); txt(t('hud.giveSeat')); warn = true; }
      else { txt(t('hud.press')); key(k.use); txt(t('hud.exitSeat')); }
      break;
    case 'tool': {
      const name = t(`tool.${p.tool}` as MessageKey);
      if (p.action === 'busy') { muted = true; txt(t('hud.toolBusy', { tool: name })); break; }
      txt(t('hud.press')); key(k.use); txt(p.action === 'take' ? t('hud.takeTool', { tool: name }) : t('hud.returnTool', { tool: name }));
      break;
    }
    case 'kit':
      if (p.left <= 0) { muted = true; txt(t('hud.noKits')); break; }
      if (p.full) { muted = true; txt(t('hud.hpFull')); break; }
      txt(t('hud.hold')); key(k.use); txt(t('hud.useKit', { n: p.left }));
      break;
    case 'repair': {
      const fault = t(`fault.${p.fault}` as MessageKey);
      if (!p.ok && p.tool) { warn = true; txt(t('hud.needTool', { fault, tool: t(`tool.${p.tool}` as MessageKey) })); break; }
      txt(t('hud.hold')); key(k.fix); txt(t('hud.repair', { fault }));
      break;
    }
    case 'rescue': txt(t('hud.hold')); key(k.use); txt(t('hud.rescue', { name: p.name })); break;
    case 'swat': txt(t('hud.press')); key(k.use); txt(`${t('hud.swat')} ${p.hits}/3`); warn = true; break;
  }
  const sig = `${p.kind}|${parts.map((x) => x.key ?? x.text).join('|')}|${muted}|${warn}`;
  return { parts, sig, muted, warn };
}

function promptProgress(p: Prompt): number {
  if (!p) return 0;
  switch (p.kind) {
    case 'seat': case 'seatBusy': case 'kit': case 'repair': case 'rescue': return p.progress;
    case 'swat': return p.hits / 3;
    default: return 0;
  }
}

const WHEEL_KEYS = ['fl', 'fr', 'rl', 'rr'];

/** 目前所有故障（車輪故障帶位置），最嚴重的在前 */
export function activeFaults(pt: CarParts): string[] {
  const out: string[] = [];
  if (pt.engine & ENGINE_FIRE) out.push('fire');
  if (pt.engine & ENGINE_STALL) out.push('stall');
  for (let i = 0; i < 4; i++) {
    const tire = pt.wheels[i] & 7;
    if (tire === TIRE_FLAT) out.push(`flat@${WHEEL_KEYS[i]}`);
    else if (tire === TIRE_LOOSE) out.push(`loose@${WHEEL_KEYS[i]}`);
    else if (tire === TIRE_LEAK) out.push(`leak@${WHEEL_KEYS[i]}`);
    if (pt.wheels[i] & WHEEL_SUSP_BROKEN) out.push(`susp@${WHEEL_KEYS[i]}`);
  }
  if (pt.body & BODY_BATTERY) out.push('battery');
  if (pt.body & BODY_HOOD) out.push('hood');
  if (pt.body & BODY_MUD) out.push('mud');
  void FAULT_IDS;
  return out;
}
