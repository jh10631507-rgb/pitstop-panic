/** 大廳：車牌房號、三塊維修站看板、角色選擇、準備／開始 */
import { h, clear, setText } from './dom.ts';
import { t } from '../core/i18n.ts';
import type { RoomView, CharacterId, LobbyPlayerView } from '../../shared/protocol.ts';
import { CHARACTER_IDS } from '../../shared/protocol.ts';
import { ROSTER } from '../../shared/config.ts';

export interface LobbyHandlers {
  onReady(ready: boolean): void;
  onStart(): void;
  onLeave(): void;
  onKick(id: number): void;
  onAddBot(): void;
  onCharacter(c: CharacterId): void;
  onCopyLink(): void;
}

const TILTS = ['-1.4deg', '0.9deg', '-0.6deg'];
const charColor = (c: CharacterId) => `var(--${c})`;

export class LobbyScreen {
  readonly root: HTMLElement;
  private plate: HTMLElement;
  private boards: HTMLElement;
  private picker: HTMLElement;
  private hint: HTMLElement;
  private readyBtn: HTMLButtonElement;
  private startBtn: HTMLButtonElement;
  private devFlag: HTMLElement;
  private handlers: LobbyHandlers;
  private ready = false;

  constructor(parent: HTMLElement, handlers: LobbyHandlers) {
    this.handlers = handlers;
    this.plate = h('div', { class: 'plate', role: 'text' }, ['-----']);
    const copy = h('button', { class: 'btn btn-quiet btn-small', type: 'button' }, [t('lobby.copyLink')]);
    copy.addEventListener('click', () => handlers.onCopyLink());
    const leave = h('button', { class: 'btn btn-quiet btn-small', type: 'button' }, [t('lobby.leave')]);
    leave.addEventListener('click', () => handlers.onLeave());
    this.devFlag = h('span', { class: 'dev-flag', hidden: true }, [t('lobby.dev')]);
    this.boards = h('div', { class: 'boards' });
    this.picker = h('div', { class: 'picker', role: 'radiogroup', 'aria-label': t('lobby.pickCharacter') });
    this.hint = h('span', { class: 'lobby-hint', 'aria-live': 'polite' });
    this.readyBtn = h('button', { class: 'btn btn-primary', type: 'button' }, [t('lobby.btnReady')]);
    this.readyBtn.addEventListener('click', () => handlers.onReady(!this.ready));
    this.startBtn = h('button', { class: 'btn btn-go', type: 'button', hidden: true }, [t('lobby.btnStart')]);
    this.startBtn.addEventListener('click', () => handlers.onStart());
    this.root = h('div', { class: 'lobby', hidden: true }, [
      h('div', { class: 'lobby-top' }, [
        h('div', { class: 'lobby-code' }, [h('span', { class: 'field-label' }, [t('lobby.code')]), this.plate]),
        h('div', { class: 'lobby-actions' }, [copy, leave, this.devFlag]),
      ]),
      h('div', {}),
      this.boards,
      h('div', { class: 'lobby-bottom' }, [
        this.picker,
        h('div', { class: 'lobby-cta' }, [this.hint, this.readyBtn, this.startBtn]),
      ]),
    ]);
    parent.append(this.root);
  }

  update(room: RoomView, youId: number): void {
    setText(this.plate, room.code);
    this.plate.setAttribute('aria-label', `${t('lobby.code')} ${room.code.split('').join(' ')}`);
    this.devFlag.hidden = !room.dev;
    const me = room.players.find((p) => p.id === youId);
    const isHost = room.hostId === youId;
    this.ready = !!me?.ready;

    clear(this.boards);
    for (let i = 0; i < ROSTER.total; i++) {
      const p = room.players[i];
      this.boards.append(p ? this.board(p, i, youId, isHost) : this.emptyBoard(i, isHost && !room.tutorial));
    }

    clear(this.picker);
    this.picker.append(h('span', { class: 'field-label' }, [t('lobby.pickCharacter')]));
    for (const c of CHARACTER_IDS) {
      const owner = room.players.find((p) => p.character === c);
      const mine = owner?.id === youId;
      const b = h('button', {
        class: `pick${mine ? ' is-mine' : ''}`, type: 'button', role: 'radio', 'aria-checked': mine ? 'true' : 'false',
        disabled: !!owner && !mine, title: t(`char.${c}.desc` as const), style: `--char: ${charColor(c)}`,
      }, [h('span', { class: 'swatch' }), t(`char.${c}` as const)]);
      b.addEventListener('click', () => { if (!mine) this.handlers.onCharacter(c); });
      this.picker.append(b);
    }

    setText(this.readyBtn, this.ready ? t('lobby.btnUnready') : t('lobby.btnReady'));
    this.readyBtn.className = this.ready ? 'btn btn-quiet' : 'btn btn-primary';
    const full = room.players.length === ROSTER.total;
    const allReady = full && room.players.every((p) => p.ready && p.connected);
    this.startBtn.hidden = !isHost;
    this.startBtn.disabled = !allReady;
    let hint: string;
    if (!full) hint = t('lobby.needThree', { n: ROSTER.total - room.players.length });
    else if (!allReady) hint = t('lobby.needReady');
    else hint = isHost ? t('lobby.youStart') : t('lobby.hostStarts');
    setText(this.hint, hint);
  }

  private board(p: LobbyPlayerView, i: number, youId: number, isHost: boolean): HTMLElement {
    const tags = h('div', { class: 'pb-tags' }, [
      p.host ? h('span', { class: 'pb-tag' }, [t('lobby.host')]) : null,
      p.id === youId ? h('span', { class: 'pb-tag is-you' }, [t('lobby.you')]) : null,
      p.bot ? h('span', { class: 'pb-tag is-bot' }, [t('lobby.bot')]) : null,
    ]);
    const state = !p.connected
      ? h('span', { class: 'state is-offline' }, [t('lobby.offline')])
      : h('span', { class: `state${p.ready ? ' is-ready' : ''}` }, [p.ready ? t('lobby.ready') : t('lobby.notReady')]);
    const kick = isHost && p.id !== youId
      ? h('button', { class: 'btn btn-quiet btn-small pb-kick', type: 'button' }, [t(p.bot ? 'lobby.removeBot' : 'lobby.kick')])
      : null;
    kick?.addEventListener('click', () => this.handlers.onKick(p.id));
    return h('article', { class: 'pitboard', style: `--tilt: ${TILTS[i]}; --char: ${charColor(p.character)}`, 'aria-label': p.name }, [
      h('div', { class: 'pb-head' }, [h('span', { class: 'pb-slot' }, [t('lobby.slot', { n: i + 1 })]), tags]),
      h('div', { class: 'pb-name' }, [p.name]),
      h('div', { class: 'pb-char' }, [t(`char.${p.character}` as const)]),
      h('div', { class: 'pb-status' }, [state, h('span', { class: 'pb-ping' }, [p.connected && p.ping > 0 ? `${p.ping} ms` : ''])]),
      kick,
    ]);
  }

  private emptyBoard(i: number, canAddBot: boolean): HTMLElement {
    const add = canAddBot ? h('button', { class: 'btn btn-small pb-addbot', type: 'button', title: t('lobby.addBotDesc') }, [t('lobby.addBot')]) : null;
    add?.addEventListener('click', () => this.handlers.onAddBot());
    return h('article', { class: 'pitboard is-empty', style: `--tilt: ${TILTS[i]}` }, [
      h('span', { class: 'pb-slot' }, [t('lobby.slot', { n: i + 1 })]),
      h('span', { class: 'waiting' }, [t('lobby.waiting')]),
      h('span', {}, [t('lobby.share')]),
      add,
    ]);
  }

  show(v: boolean): void {
    this.root.hidden = !v;
  }
}
