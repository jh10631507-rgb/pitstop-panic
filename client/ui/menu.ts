/** 主選單：標題、名牌、主要動作、尚未開放的功能（明確標示，不是假按鈕） */
import { h, setText } from './dom.ts';
import { t } from '../core/i18n.ts';
import type { ConnStatus, MultiplayerState } from '../net/types.ts';
import { LOBBY } from '../../shared/config.ts';
import { normalizeRoomCode } from '../../shared/roomCode.ts';

export interface MenuHandlers {
  onQuick(): void;
  onCreate(): void;
  onJoin(code: string): void;
  onTutorial(): void;
  onSettings(): void;
  onName(name: string): void;
}

const LOCK_SVG = '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="5" width="8" height="6" rx="1" fill="currentColor"/><path d="M4 5V3.5a2 2 0 0 1 4 0V5" stroke="currentColor" stroke-width="1.4" fill="none"/></svg>';

export class MenuScreen {
  readonly root: HTMLElement;
  private status: HTMLElement;
  private joinRow: HTMLElement;
  private joinItem: HTMLButtonElement;
  private codeInput: HTMLInputElement;
  private nameInput: HTMLInputElement;
  private actionButtons: HTMLButtonElement[] = [];
  private tutorialButton: HTMLButtonElement;
  private footer: HTMLElement;
  private connStatus: ConnStatus = 'idle';
  private mp: MultiplayerState = 'server';

  constructor(parent: HTMLElement, name: string, handlers: MenuHandlers) {
    const item = (label: string, desc: string, onClick: () => void): HTMLButtonElement => {
      const b = h('button', { class: 'menu-item', type: 'button' }, [
        h('span', { class: 'bar' }),
        h('span', { class: 'copy' }, [h('span', { class: 'label' }, [label]), h('span', { class: 'desc' }, [desc])]),
      ]);
      b.addEventListener('click', onClick);
      return b;
    };

    this.nameInput = h('input', {
      type: 'text', maxlength: String(LOBBY.MAX_NAME_LENGTH), value: name, 'aria-label': t('menu.name'),
      placeholder: t('menu.name.placeholder'), autocomplete: 'nickname', spellcheck: 'false',
    });
    this.nameInput.addEventListener('change', () => handlers.onName(this.nameInput.value));
    this.nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.nameInput.blur(); });

    this.codeInput = h('input', {
      type: 'text', maxlength: String(LOBBY.CODE_LENGTH), placeholder: 'XXXXX', 'aria-label': t('menu.join.desc'),
      autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false', inputmode: 'text',
    });
    const joinGo = h('button', { class: 'btn btn-primary btn-small', type: 'button', disabled: true }, [t('menu.join.go')]);
    const submitJoin = () => {
      const code = normalizeRoomCode(this.codeInput.value);
      if (code) handlers.onJoin(code);
    };
    this.codeInput.addEventListener('input', () => {
      this.codeInput.value = this.codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      joinGo.disabled = !normalizeRoomCode(this.codeInput.value);
    });
    this.codeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') submitJoin(); });
    joinGo.addEventListener('click', submitJoin);
    this.joinRow = h('div', { class: 'join-row', hidden: true }, [h('label', { class: 'plate' }, [this.codeInput]), joinGo]);

    const quick = item(t('menu.quick'), t('menu.quick.desc'), handlers.onQuick);
    const create = item(t('menu.create'), t('menu.create.desc'), handlers.onCreate);
    this.joinItem = item(t('menu.join'), t('menu.join.desc'), () => this.toggleJoin());
    this.tutorialButton = item(t('menu.tutorial'), t('menu.tutorial.desc'), handlers.onTutorial);
    const settingsItem = item(t('menu.settings'), t('menu.settings.desc'), handlers.onSettings);
    this.actionButtons = [quick, create, this.joinItem];

    const locked = ['menu.garage', 'menu.shop', 'menu.profile'] as const;
    const lockedGrid = h('div', { class: 'locked-grid' }, locked.map((k) => {
      const chip = h('div', { class: 'locked-chip', role: 'note', 'aria-label': `${t(k)}：${t('menu.locked')}` }, [t(k)]);
      chip.insertAdjacentHTML('afterbegin', LOCK_SVG);
      return chip;
    }));

    this.status = h('span', { class: 'status-dot' }, [t('menu.server.connecting')]);

    const panel = h('div', { class: 'menu-panel' }, [
      h('div', {}, [
        h('h1', { class: 'title' }, [h('span', {}, ['PITSTOP']), h('span', {}, ['PANIC'])]),
        h('div', { class: 'title-rule', 'aria-hidden': 'true' }),
      ]),
      h('p', { class: 'tagline' }, [t('app.tagline')]),
      h('div', { class: 'nametag-row' }, [h('span', { class: 'field-label' }, [t('menu.name')]), h('label', { class: 'nametag' }, [this.nameInput])]),
      h('nav', { class: 'menu-list', 'aria-label': 'main' }, [quick, create, this.joinItem, this.joinRow, this.tutorialButton, settingsItem]),
      h('div', { class: 'locked' }, [lockedGrid, h('span', { class: 'locked-note' }, [t('menu.locked')])]),
      h('div', { class: 'menu-footer' }, [this.status, this.footer = h('span', {}, [t('menu.footer')])]),
    ]);
    this.root = h('div', { class: 'menu' }, [panel]);
    parent.append(this.root);
  }

  toggleJoin(open?: boolean): void {
    const show = open ?? this.joinRow.hidden !== false;
    this.joinRow.hidden = !show;
    this.joinItem.classList.toggle('is-open', show);
    if (show) setTimeout(() => this.codeInput.focus(), 0);
  }

  setCode(code: string): void {
    this.codeInput.value = code;
    this.codeInput.dispatchEvent(new Event('input'));
  }

  setStatus(s: ConnStatus): void {
    this.connStatus = s;
    this.render();
  }

  /** artifact 版：多人大廳狀態（Node 伺服器版固定是 'server'） */
  setMultiplayer(mp: MultiplayerState): void {
    this.mp = mp;
    this.render();
  }

  private render(): void {
    const s = this.connStatus;
    const ok = s === 'open';
    if (this.mp === 'server') {
      this.status.classList.toggle('is-ok', ok);
      this.status.classList.toggle('is-bad', s === 'reconnecting' || s === 'closed');
      setText(this.status, ok ? t('menu.server.ok') : s === 'connecting' || s === 'idle' ? t('menu.server.connecting') : t('menu.server.down'));
      for (const b of this.actionButtons) b.disabled = !ok;
      this.tutorialButton.disabled = !ok;
      return;
    }
    const mpOk = this.mp === 'ready';
    this.status.classList.toggle('is-ok', ok && mpOk);
    this.status.classList.toggle('is-bad', this.mp === 'off');
    setText(this.status, this.mp === 'ready' ? t('menu.mp.ready') : this.mp === 'pending' ? t('menu.mp.pending') : t('menu.mp.off'));
    setText(this.footer, this.mp === 'off' ? t('menu.footer') : t('menu.mp.footer'));
    // 多人大廳還在連線時也能按：加入會等連線完成
    for (const b of this.actionButtons) b.disabled = !ok || this.mp === 'off';
    this.tutorialButton.disabled = !ok;
  }

  get name(): string {
    return this.nameInput.value;
  }

  show(v: boolean): void {
    this.root.hidden = !v;
  }
}
