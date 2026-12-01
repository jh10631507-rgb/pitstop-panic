/** 疊加面板：設定、暫停選單、結算看板 */
import { h, clear, setText } from './dom.ts';
import { t } from '../core/i18n.ts';
import type { MessageKey } from '../core/i18n.ts';
import { settings } from '../core/settings.ts';
import type { Settings, Quality, Shake, Lang } from '../core/settings.ts';
import { SETTINGS_LIMITS, RACE } from '../../shared/config.ts';
import type { RaceResult, CharacterId } from '../../shared/protocol.ts';

type Tab = 'display' | 'controls' | 'audio' | 'interface';

export class SettingsPanel {
  readonly root: HTMLElement;
  private body: HTMLElement;
  private tabs: HTMLElement;
  private tab: Tab = 'display';
  onClose: () => void = () => {};

  constructor(parent: HTMLElement) {
    this.tabs = h('div', { class: 'tabs', role: 'tablist' });
    this.body = h('div', { role: 'tabpanel' });
    const done = h('button', { class: 'btn btn-primary btn-small', type: 'button' }, [t('settings.done')]);
    done.addEventListener('click', () => this.close());
    this.root = h('div', { class: 'overlay', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-label': t('settings.title') }, [
      h('div', { class: 'sheet' }, [h('div', { class: 'sheet-head' }, [h('h2', {}, [t('settings.title')]), done]), this.tabs, this.body]),
    ]);
    this.root.addEventListener('click', (e) => { if (e.target === this.root) this.close(); });
    this.root.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); this.close(); } });
    parent.append(this.root);
  }

  open(): void {
    this.root.hidden = false;
    this.render();
    (this.root.querySelector('.tab[aria-selected="true"]') as HTMLElement | null)?.focus();
  }

  close(): void {
    this.root.hidden = true;
    this.onClose();
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  private render(): void {
    clear(this.tabs);
    for (const id of ['display', 'controls', 'audio', 'interface'] as Tab[]) {
      const b = h('button', { class: 'tab', type: 'button', role: 'tab', 'aria-selected': this.tab === id ? 'true' : 'false' }, [t(`settings.tab.${id}` as MessageKey)]);
      b.addEventListener('click', () => { this.tab = id; this.render(); });
      this.tabs.append(b);
    }
    clear(this.body);
    const s = settings.value;
    const rows: HTMLElement[] = [];
    if (this.tab === 'display') {
      rows.push(this.seg<Quality>('settings.quality', 'quality', [['low', 'settings.quality.low'], ['medium', 'settings.quality.medium'], ['high', 'settings.quality.high'], ['auto', 'settings.quality.auto']], t('settings.quality.note')));
      rows.push(this.range('settings.fov', 'fov', SETTINGS_LIMITS.FOV_MIN, SETTINGS_LIMITS.FOV_MAX, 1, (v) => `${v}°`));
      rows.push(this.seg<Shake>('settings.shake', 'shake', [['off', 'settings.off'], ['low', 'settings.low'], ['medium', 'settings.medium'], ['high', 'settings.high']]));
      rows.push(this.toggle('settings.comfort', 'comfort', t('settings.comfort.desc')));
    } else if (this.tab === 'controls') {
      rows.push(this.range('settings.mouse', 'mouseSens', 0.2, 3, 0.05, (v) => v.toFixed(2)));
      rows.push(this.range('settings.touch', 'touchSens', 0.2, 3, 0.05, (v) => v.toFixed(2)));
      rows.push(this.range('settings.buttons', 'buttonScale', 0.8, 1.4, 0.05, (v) => `${Math.round(v * 100)}%`));
    } else if (this.tab === 'audio') {
      rows.push(this.range('settings.master', 'master', 0, 1, 0.05, (v) => `${Math.round(v * 100)}`));
      rows.push(this.range('settings.sfx', 'sfx', 0, 1, 0.05, (v) => `${Math.round(v * 100)}`));
      rows.push(this.range('settings.music', 'music', 0, 1, 0.05, (v) => `${Math.round(v * 100)}`));
    } else {
      rows.push(this.range('settings.hud', 'hudScale', SETTINGS_LIMITS.HUD_SCALE_MIN, SETTINGS_LIMITS.HUD_SCALE_MAX, 0.05, (v) => `${Math.round(v * 100)}%`));
      rows.push(this.seg<Lang>('settings.lang', 'lang', [['zh-TW', 'settings.lang'], ['en', 'settings.lang']], undefined, ['繁體中文', 'English']));
      rows.push(this.toggle('settings.fps', 'showFps'));
      rows.push(this.toggle('settings.haptics', 'haptics'));
    }
    void s;
    this.body.append(...rows);
  }

  private seg<T extends string>(label: MessageKey, key: keyof Settings, options: [T, MessageKey][], sub?: string, rawLabels?: string[]): HTMLElement {
    const group = h('div', { class: 'seg', role: 'group', 'aria-label': t(label) });
    options.forEach(([v, lk], i) => {
      const b = h('button', { type: 'button', 'aria-pressed': settings.value[key] === v ? 'true' : 'false' }, [rawLabels ? rawLabels[i] : t(lk)]);
      b.addEventListener('click', () => {
        (settings.set as (k: keyof Settings, v: unknown) => void)(key, v);
        if (key === 'lang') window.location.reload();
        else this.render();
      });
      group.append(b);
    });
    return h('div', { class: 'setting' }, [h('span', { class: 'name' }, [t(label)]), group, sub ? h('span', { class: 'sub' }, [sub]) : null]);
  }

  private range(label: MessageKey, key: keyof Settings, min: number, max: number, step: number, fmt: (v: number) => string): HTMLElement {
    const value = h('span', { class: 'value' }, [fmt(settings.value[key] as number)]);
    const input = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(settings.value[key]), 'aria-label': t(label) });
    input.addEventListener('input', () => {
      const v = Number(input.value);
      (settings.set as (k: keyof Settings, v: unknown) => void)(key, v);
      setText(value, fmt(v));
    });
    return h('div', { class: 'setting' }, [h('span', { class: 'name' }, [t(label)]), value, input]);
  }

  private toggle(label: MessageKey, key: keyof Settings, sub?: string): HTMLElement {
    const on = !!settings.value[key];
    const b = h('button', { class: 'switch', type: 'button', role: 'switch', 'aria-checked': on ? 'true' : 'false', 'aria-label': t(label) });
    b.addEventListener('click', () => {
      (settings.set as (k: keyof Settings, v: unknown) => void)(key, !settings.value[key]);
      b.setAttribute('aria-checked', settings.value[key] ? 'true' : 'false');
    });
    return h('div', { class: 'setting' }, [h('span', { class: 'name' }, [t(label)]), b, sub ? h('span', { class: 'sub' }, [sub]) : null]);
  }
}

export class PauseMenu {
  readonly root: HTMLElement;
  onResume: () => void = () => {};
  onSettings: () => void = () => {};
  onLeave: () => void = () => {};

  constructor(parent: HTMLElement) {
    const resume = h('button', { class: 'btn btn-primary', type: 'button' }, [t('pause.resume')]);
    const set = h('button', { class: 'btn btn-quiet', type: 'button' }, [t('pause.settings')]);
    const leave = h('button', { class: 'btn btn-quiet', type: 'button' }, [t('pause.leave')]);
    resume.addEventListener('click', () => this.onResume());
    set.addEventListener('click', () => this.onSettings());
    leave.addEventListener('click', () => this.onLeave());
    this.root = h('div', { class: 'overlay', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-label': t('pause.title') }, [
      h('div', { class: 'sheet', style: 'width:min(400px,100%)' }, [
        h('div', { class: 'sheet-head' }, [h('h2', {}, [t('pause.title')])]),
        h('p', { class: 'note' }, [t('pause.note')]),
        h('div', { class: 'stack' }, [resume, set, leave]),
      ]),
    ]);
    parent.append(this.root);
  }

  show(v: boolean): void {
    this.root.hidden = !v;
    if (v) (this.root.querySelector('.btn') as HTMLElement | null)?.focus();
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }
}

export class ResultsPanel {
  readonly root: HTMLElement;
  private reason: HTMLElement;
  private winner: HTMLElement;
  private stats: HTMLElement;
  private drivers: HTMLElement;
  private meta: HTMLElement;
  private againBtn: HTMLButtonElement;
  private lobbyBtn: HTMLButtonElement;
  private shownAt = 0;
  private votes = 0;
  private tutorial = false;
  onAgain: () => void = () => {};
  onLobby: () => void = () => {};

  constructor(parent: HTMLElement) {
    this.reason = h('div', { class: 'result-reason' });
    this.winner = h('div', { class: 'res-winner', hidden: true });
    this.stats = h('div', { class: 'result-stats' });
    this.drivers = h('div', { class: 'result-drivers' });
    this.meta = h('span', { class: 'meta', 'aria-live': 'polite' });
    this.againBtn = h('button', { class: 'btn btn-primary', type: 'button' }, [t('results.again')]);
    const lobby = h('button', { class: 'btn btn-quiet', type: 'button' }, [t('results.toLobby')]);
    this.lobbyBtn = lobby;
    this.againBtn.addEventListener('click', () => { this.againBtn.disabled = true; this.onAgain(); });
    lobby.addEventListener('click', () => this.onLobby());
    this.root = h('div', { class: 'overlay', hidden: true, role: 'dialog', 'aria-modal': 'true' }, [
      h('div', { class: 'result-board' }, [
        this.winner, this.reason, this.stats, h('div', { class: 'field-label', style: 'margin-bottom:8px' }, [t('results.drivers')]), this.drivers,
        h('div', { class: 'result-actions' }, [this.againBtn, lobby, this.meta]),
      ]),
    ]);
    parent.append(this.root);
  }

  /** tutorial：教學關卡（按鈕改成「再試一次／回到主選單」，沒有投票與自動回大廳） */
  show(r: RaceResult, votes: number[], chars: Map<number, CharacterId>, tutorial = false): void {
    this.root.hidden = false;
    this.shownAt = performance.now();
    this.againBtn.disabled = false;
    this.tutorial = tutorial;
    setText(this.againBtn, tutorial ? t('results.retry') : t('results.again'));
    setText(this.lobbyBtn, tutorial ? t('results.toMenu') : t('results.toLobby'));
    const good = r.winner ? r.winner === 'crew' : r.reason === 'finish';
    const hasRoles = r.players.some((p) => p.role === 'impostor');
    this.winner.hidden = !hasRoles || r.winner === 'none' || !r.winner;
    if (!this.winner.hidden) {
      setText(this.winner, t(r.winner === 'crew' ? 'results.winCrew' : 'results.winImpostor'));
      this.winner.className = `res-winner is-${r.winner}`;
    }
    const imp = r.players.find((p) => p.role === 'impostor');
    const reasonText = t(`results.${r.reason}` as MessageKey) + (imp ? `・${t('results.impostorWas', { name: imp.name })}` : '');
    setText(this.reason, reasonText);
    this.reason.className = `result-reason ${good ? 'is-good' : 'is-bad'}`;
    clear(this.stats);
    const mm = Math.floor(r.timeSec / 60), ss = Math.floor(r.timeSec % 60);
    const stat = (k: MessageKey, v: string) => h('div', { class: 'stat' }, [h('div', { class: 'k' }, [t(k)]), h('div', { class: 'v' }, [v])]);
    this.stats.append(
      stat('results.distance', `${(r.distance / 1000).toFixed(2)} km`),
      stat('results.time', `${mm}:${String(ss).padStart(2, '0')}`),
      stat('results.hp', String(Math.round(r.hp))),
      stat('results.impacts', String(r.impacts)),
    );
    clear(this.drivers);
    for (const p of r.players) {
      this.drivers.append(h('div', { class: 'driver-row', style: `--char: var(--${chars.get(p.id) ?? p.character})` }, [
        h('span', { class: 'sw' }),
        h('span', {}, [p.name, p.role && p.role !== 'none' ? h('span', { class: `res-role is-${p.role}` }, [t(`role.${p.role}` as MessageKey)]) : null]),
        h('span', { class: 't' }, [`${p.driveSec.toFixed(1)} s・${t('results.fixes')} ${p.fixes ?? 0}・${t('results.rescues')} ${p.rescues ?? 0}`]),
      ]));
    }
    this.setVotes(votes);
  }

  setVotes(votes: number[]): void {
    this.votes = votes.length;
    this.tick();
  }

  tick(): void {
    if (this.root.hidden) return;
    if (this.tutorial) { setText(this.meta, t('results.tutorial')); return; }
    const left = Math.max(0, Math.ceil(RACE.RESULTS_SEC - (performance.now() - this.shownAt) / 1000));
    setText(this.meta, `${t('results.votes', { n: this.votes })}　${t('results.auto', { s: left })}`);
  }

  hide(): void {
    this.root.hidden = true;
  }
}

/** 緊急投票（Phase 3）：比賽不停，20 秒內選一個人或跳過。數字鍵 1～4 也能投。 */
export class VotePanel {
  readonly root: HTMLElement;
  private sub: HTMLElement;
  private list: HTMLElement;
  private left: HTMLElement;
  private count: HTMLElement;
  private endsAt = 0;
  private voted = false;
  private options: { id: number; btn: HTMLButtonElement }[] = [];
  private total = 3;
  onVote: (target: number) => void = () => {};

  constructor(parent: HTMLElement) {
    this.sub = h('div', { class: 'vp-sub' });
    this.list = h('div', { class: 'vp-list' });
    this.left = h('span', {});
    this.count = h('span', {});
    this.root = h('div', { class: 'vote-panel', hidden: true, role: 'dialog', 'aria-label': t('vote.title') }, [
      h('h2', {}, [t('vote.title')]), this.sub, this.list, h('div', { class: 'vp-meta' }, [this.count, this.left]),
    ]);
    parent.append(this.root);
    window.addEventListener('keydown', (e) => {
      if (this.root.hidden || this.voted) return;
      const n = /^Digit([1-4])$/.exec(e.code);
      if (!n) return;
      const opt = this.options[Number(n[1]) - 1];
      if (opt) { e.preventDefault(); this.cast(opt.id); }
    });
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** players：可以投的人（不含自己）；secondsLeft：剩餘秒數 */
  open(caller: string, players: { id: number; name: string }[], secondsLeft: number, total: number): void {
    this.root.hidden = false;
    this.voted = false;
    this.total = total;
    this.endsAt = performance.now() + secondsLeft * 1000;
    setText(this.sub, t('vote.calledBy', { name: caller }));
    clear(this.list);
    this.options = [];
    const add = (id: number, label: string, i: number) => {
      const btn = h('button', { class: id === 0 ? 'btn btn-quiet' : 'btn', type: 'button' }, [`${i}. ${label}`]);
      btn.addEventListener('click', () => this.cast(id));
      this.list.append(btn);
      this.options.push({ id, btn });
    };
    players.forEach((p, i) => add(p.id, p.name, i + 1));
    add(0, t('vote.skip'), players.length + 1);
    this.setBallots(0);
    this.tick();
  }

  private cast(id: number): void {
    if (this.voted) return;
    this.voted = true;
    for (const o of this.options) { o.btn.disabled = true; o.btn.classList.toggle('btn-primary', o.id === id); }
    setText(this.sub, t('vote.done'));
    this.onVote(id);
  }

  setBallots(n: number): void {
    setText(this.count, t('vote.voted', { n, total: this.total }));
  }

  tick(): void {
    if (this.root.hidden) return;
    const s = Math.max(0, Math.ceil((this.endsAt - performance.now()) / 1000));
    setText(this.left, t('vote.left', { s }));
  }

  close(): void {
    this.root.hidden = true;
  }
}
