/**
 * PITSTOP PANIC 客戶端入口：畫面切換（主選單 → 大廳 → 比賽）、訊息路由、每幀迴圈。
 */
import { NET } from '../shared/config.ts';
import { Renderer, FrameGovernor } from './render/gl.ts';
import { Stage } from './game/stage.ts';
import { Showcase } from './game/showcase.ts';
import { RaceSession } from './game/race.ts';
import { Input, makeControls } from './game/input.ts';
import { TouchControls } from './game/touch.ts';
import { Connection } from './net/connection.ts';
import type { ConnStatus, NetLike } from './net/types.ts';
import { MenuScreen } from './ui/menu.ts';
import { LobbyScreen } from './ui/lobby.ts';
import { Hud } from './ui/hud.ts';
import type { TagInfo } from './ui/hud.ts';
import { SettingsPanel, PauseMenu, ResultsPanel, VotePanel, PlayerPanel } from './ui/panels.ts';
import { loadProgress, recordRace, paintById } from './core/progress.ts';
import { h } from './ui/dom.ts';
import { t } from './core/i18n.ts';
import type { MessageKey } from './core/i18n.ts';
import { settings, isTouchDevice } from './core/settings.ts';
import { store } from './core/storage.ts';
import { audio, vibrate } from './core/audio.ts';
import type { ServerMessage, RoomView, CharacterId, RaceStartInfo } from '../shared/protocol.ts';
import { PF } from '../shared/protocol.ts';
import { normalizeRoomCode, sanitizeName } from '../shared/roomCode.ts';

type Screen = 'menu' | 'lobby' | 'game';

// 建置時注入（tools/build-artifact.ts）；開發伺服器下不存在
declare const __PP_TARGET__: string | undefined;
declare const __PP_ARTIFACT_URL__: string | undefined;
declare const __PP_BROKERS__: string[] | undefined;
/**
 * 'server'：連 Node 伺服器；'artifact'：claude.ai artifact（D-028）；
 * 'web'：一般網站、不用登入（D-033）。後兩者的伺服器都跑在建房玩家的頁面裡。
 */
const TARGET = typeof __PP_TARGET__ === 'string' ? __PP_TARGET__ : 'server';
const ARTIFACT_URL = typeof __PP_ARTIFACT_URL__ === 'string' ? __PP_ARTIFACT_URL__ : '';
const IN_PAGE_HOST = TARGET === 'artifact' || TARGET === 'web';

const params = new URLSearchParams(window.location.search);
/** artifact 只允許純 #名稱（字母、數字、連字號），用連字號分隔的標記：#join-ABCDE、#test、#test-straight */
const hashTokens = window.location.hash.replace(/^#/, '').split('-').filter(Boolean);
const TEST_MODE = params.get('test') === '1' || hashTokens.includes('test');
const STRAIGHT = params.get('straight') === '1' || hashTokens.includes('straight');
/** artifact：#dev 讓頁內主機建立開發房間（快速加入不會配對到；可搭配 #straight 用直線道路） */
const DEV_ROOMS = hashTokens.includes('dev');
function hashJoinCode(hash: string): string | null {
  const m = /(?:^#?|-)join-([A-Za-z0-9]{5})(?:-|$)/.exec(hash);
  return m ? normalizeRoomCode(m[1]) : null;
}

/** 網頁版的 MQTT broker：建置時指定；測試模式在本機時可用 #broker-<port> 換成本機 broker */
function webBrokers(): string[] {
  const local = /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
  const i = hashTokens.indexOf('broker');
  if (TEST_MODE && local && i >= 0 && /^\d{2,5}$/.test(hashTokens[i + 1] ?? '')) return [`ws://127.0.0.1:${hashTokens[i + 1]}/mqtt`];
  return typeof __PP_BROKERS__ !== 'undefined' && Array.isArray(__PP_BROKERS__) ? __PP_BROKERS__ : [];
}

async function createNet(): Promise<NetLike> {
  if (!IN_PAGE_HOST) return new Connection();
  const [{ MeshNet }, { attachMultiplayer }] = await Promise.all([import('./net/meshNet.ts'), import('./net/meshRemote.ts')]);
  const log = TEST_MODE ? (msg: string) => console.log(`[mesh] ${msg}`) : () => {};
  const net = new MeshNet({ dev: DEV_ROOMS, log });
  if (TARGET === 'web') {
    const { createWebRoomApi, siteNamespace } = await import('./net/webRoom.ts');
    const api = createWebRoomApi({ brokers: webBrokers(), namespace: siteNamespace(window.location.origin, window.location.pathname), log });
    if (TEST_MODE) (window as unknown as Record<string, unknown>).__ppWeb = api;
    attachMultiplayer(net, { log, tokens: store.session, api: Promise.resolve(api) });
  } else {
    attachMultiplayer(net, { log, tokens: store.session });
  }
  return net;
}

function randomId(): string {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

function qualityProfile() {
  const q = settings.value.quality;
  const touch = isTouchDevice();
  if (q === 'low') return { antialias: false, maxDpr: 1, detail: 0.5, dynamic: false };
  if (q === 'medium') return { antialias: true, maxDpr: 1.5, detail: 0.8, dynamic: false };
  if (q === 'high') return { antialias: true, maxDpr: 2, detail: 1, dynamic: false };
  return { antialias: true, maxDpr: touch ? 2 : 2, detail: touch ? 0.7 : 1, dynamic: true };
}

async function loadFonts(): Promise<void> {
  if (!document.fonts) return;
  const loads = [
    document.fonts.load('400 32px "PP Display"'),
    document.fonts.load('900 32px "PP CJK Black"', '終點起'),
    document.fonts.load('500 16px "PP CJK"', '開始'),
  ];
  await Promise.race([Promise.allSettled(loads), new Promise((r) => setTimeout(r, 2500))]);
}

class App {
  private canvas: HTMLCanvasElement;
  private ui: HTMLElement;
  private renderer!: Renderer;
  private governor = new FrameGovernor();
  private stage!: Stage;
  private showcase: Showcase | null = null;
  private race: RaceSession | null = null;
  private conn!: NetLike;
  private input: Input;
  private touch: TouchControls | null = null;
  private menu!: MenuScreen;
  private lobby!: LobbyScreen;
  private hud!: Hud;
  private settingsPanel!: SettingsPanel;
  private pause!: PauseMenu;
  private results!: ResultsPanel;
  private vote!: VotePanel;
  private playerPanel!: PlayerPanel;
  private wakeLock: { release(): Promise<void> } | null = null;
  private readonly progress = loadProgress();
  private screen: Screen = 'menu';
  private room: RoomView | null = null;
  private youId = 0;
  private last = 0;
  private controls = makeControls();
  private profile = qualityProfile();
  private tags: TagInfo[] = [];
  private pendingJoin: string | null = normalizeRoomCode(params.get('room') ?? '') ?? hashJoinCode(window.location.hash);
  private hostNoteFor = '';
  private wantRoom = false;
  private probe: { active: boolean; id: number; samples: { t: number; x: number; y: number; cx: number; cz: number }[] } = { active: false, id: 0, samples: [] };
  private cpuSamples: number[] = [];
  /** 測試用：暫停繪製（網路、預測、輸入照常），減少共用 CPU 的測試環境負擔 */
  private renderEnabled = true;
  private uid: string;
  private name: string;

  constructor() {
    this.canvas = document.getElementById('gl') as HTMLCanvasElement;
    this.ui = document.getElementById('ui') as HTMLElement;
    this.input = new Input(this.canvas);
    this.uid = store.local.get('pp.uid') ?? randomId();
    store.local.set('pp.uid', this.uid);
    this.name = store.local.get('pp.name') ?? `車手${Math.floor(100 + Math.random() * 900)}`;
  }

  async start(): Promise<void> {
    const boot = h('div', { class: 'boot' }, [t('app.loading')]);
    this.ui.append(boot);
    const [net] = await Promise.all([createNet(), loadFonts()]);
    this.conn = net;
    try {
      this.renderer = new Renderer(this.canvas, { antialias: this.profile.antialias });
    } catch {
      boot.classList.add('is-error');
      boot.textContent = t('app.webgl');
      return;
    }
    this.renderer.maxDpr = this.profile.maxDpr;
    this.renderer.outlinesEnabled = settings.value.quality !== 'low';
    this.renderer.resize();
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); window.location.reload(); });
    this.stage = new Stage(this.renderer);
    this.stage.setPaint(paintById(this.progress.paint));
    this.showcase = new Showcase(this.renderer, this.stage, this.profile.detail);
    this.showcase.attach();
    boot.remove();
    this.buildUi();
    this.wireConnection();
    this.conn.connect(this.name, this.uid);
    if (this.pendingJoin) { this.menu.toggleJoin(true); this.menu.setCode(this.pendingJoin); }
    // artifact：網址的 #join-XXXXX 改變時（例如在已開啟的頁面點了邀請連結）直接加入
    window.addEventListener('hashchange', () => {
      const code = hashJoinCode(window.location.hash);
      if (code && this.screen === 'menu' && !this.wantRoom) {
        this.wantRoom = true;
        this.searching();
        this.conn.send({ t: 'join', code });
      }
    });
    if (TEST_MODE) this.installTestHooks();
    this.last = performance.now();
    requestAnimationFrame((now) => this.frame(now));
    // 分頁在背景時瀏覽器會暫停 requestAnimationFrame：比賽中改用計時器維持約 10 Hz 的輸入與網路（不繪圖）
    setInterval(() => {
      const now = performance.now();
      if (this.screen === 'game' && this.race && now - this.lastFrameWall > 200) this.backgroundStep(now);
    }, 100);
  }

  // ───────────────────────────── UI ─────────────────────────────

  private buildUi(): void {
    const unlock = () => audio.unlock();
    window.addEventListener('pointerdown', unlock, { once: false, passive: true });
    window.addEventListener('keydown', unlock, { passive: true });

    this.menu = new MenuScreen(this.ui, this.name, {
      onQuick: () => { audio.confirm(); this.wantRoom = true; this.searching(); this.conn.send({ t: 'quick' }); },
      onCreate: () => { audio.confirm(); this.wantRoom = true; this.conn.send({ t: 'create', dev: TEST_MODE && STRAIGHT ? { straightRoad: true } : undefined }); },
      onJoin: (code) => { audio.confirm(); this.wantRoom = true; this.searching(); this.conn.send({ t: 'join', code }); },
      onTutorial: () => { audio.confirm(); this.wantRoom = true; this.conn.send({ t: 'create', tutorial: true }); },
      onSettings: () => { audio.click(); this.settingsPanel.open(); },
      onPlayer: (tab) => { audio.click(); this.playerPanel.open(tab); },
      onName: (n) => {
        const clean = sanitizeName(n);
        if (!clean) return;
        this.name = clean;
        store.local.set('pp.name', clean);
        this.conn.send({ t: 'name', name: clean });
      },
    });
    this.lobby = new LobbyScreen(this.ui, {
      onReady: (r) => { audio.click(); this.conn.send({ t: 'ready', ready: r }); },
      onStart: () => { audio.confirm(); this.conn.send({ t: 'start' }); },
      onLeave: () => { audio.click(); this.conn.send({ t: 'leave' }); },
      onKick: (id) => this.conn.send({ t: 'kick', id }),
      onAddBot: () => { audio.click(); this.conn.send({ t: 'addBot' }); },
      onCharacter: (c) => { audio.click(); this.conn.send({ t: 'char', character: c }); },
      onCopyLink: () => this.copyInvite(),
    });
    this.hud = new Hud(this.ui);
    if (isTouchDevice()) {
      this.touch = new TouchControls(this.ui, this.input);
      this.touch.show(false);
    }
    this.pause = new PauseMenu(this.ui);
    this.results = new ResultsPanel(this.ui);
    this.vote = new VotePanel(this.ui);
    this.playerPanel = new PlayerPanel(this.ui, this.progress);
    this.playerPanel.onPaint = (id) => { this.stage.setPaint(paintById(id)); this.conn.send({ t: 'paint', paint: id }); };
    this.vote.onVote = (target) => this.conn.send({ t: 'vote', target });
    this.settingsPanel = new SettingsPanel(this.ui);
    const rotate = h('div', { class: 'rotate-prompt' }, [t('app.rotate')]);
    rotate.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="2" width="10" height="20" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 12a9 9 0 0 1 9-9" fill="none" stroke="currentColor" stroke-width="2"/></svg>');
    this.ui.append(rotate);

    this.pause.onResume = () => this.resume();
    this.pause.onSettings = () => { this.pause.show(false); this.settingsPanel.open(); };
    this.pause.onLeave = () => { this.pause.show(false); this.conn.send({ t: 'leave' }); };
    this.settingsPanel.onClose = () => { if (this.screen === 'game' && this.race) this.resume(); };
    this.results.onAgain = () => this.conn.send({ t: 'again' });
    this.results.onLobby = () => this.conn.send(this.race?.info.tutorial ? { t: 'leave' } : { t: 'tolobby' });

    this.canvas.addEventListener('click', () => {
      if (this.screen === 'game' && !isTouchDevice() && !this.input.pointerLocked && !this.anyPanelOpen()) this.input.requestPointerLock();
    });
    this.input.onPointerLockChange = (locked) => {
      this.hud.setClickToPlay(this.screen === 'game' && !locked && !isTouchDevice() && !this.anyPanelOpen());
      if (!locked && this.screen === 'game' && this.race && this.race.phase !== 'results' && !this.anyPanelOpen() && !TEST_MODE) this.openPause();
    };
    settings.onChange(() => { this.renderer.outlinesEnabled = settings.value.quality !== 'low'; });
  }

  private anyPanelOpen(): boolean {
    return this.pause.isOpen || this.settingsPanel.isOpen || !this.results.root.hidden || this.vote.isOpen || this.playerPanel.isOpen;
  }

  private openPause(): void {
    this.pause.show(true);
    this.input.enabled = false;
    this.input.reset();
    this.hud.setClickToPlay(false);
  }

  private resume(): void {
    this.pause.show(false);
    this.input.enabled = true;
    if (!isTouchDevice() && !TEST_MODE) this.input.requestPointerLock();
  }

  private setScreen(s: Screen): void {
    this.screen = s;
    this.menu.show(s === 'menu');
    this.lobby.show(s === 'lobby');
    this.hud.show(s === 'game');
    this.touch?.show(s === 'game');
    this.ui.classList.toggle('is-game', s === 'game');
    this.input.enabled = s === 'game' && !this.anyPanelOpen();
    if (s !== 'game') {
      this.input.exitPointerLock();
      this.results.hide();
      this.pause.show(false);
      this.hud.setClickToPlay(false);
    } else {
      this.hud.setClickToPlay(!isTouchDevice() && !this.input.pointerLocked);
    }
    if (this.showcase) this.showcase.setMode(s === 'lobby' ? 'lobby' : 'menu');
  }

  /** artifact 版：加入與快速加入要先在多人大廳找房間 */
  private searching(): void {
    if (this.conn.multiplayer === 'pending' || this.conn.multiplayer === 'ready') this.toast(t('mesh.searching'), 'info');
  }

  /** 把房號放進網址，讓瀏覽器網址列／分享連結直接就是邀請連結 */
  private setUrlRoom(code: string | null): void {
    try {
      if (IN_PAGE_HOST) {
        const want = code ? `#join-${code}` : '';
        if (window.location.hash !== want && (code || window.location.hash)) window.location.replace(want || '#');
        return;
      }
      const url = new URL(window.location.href);
      if (code) url.searchParams.set('room', code); else url.searchParams.delete('room');
      if (url.toString() !== window.location.href) window.history.replaceState(null, '', url.toString());
    } catch { /* 有些內嵌環境不允許改網址 */ }
  }

  private async copyInvite(): Promise<void> {
    if (!this.room) return;
    const code = this.room.code;
    if (TARGET === 'artifact' && !ARTIFACT_URL) {
      // 還不知道分享網址：複製房號就好
      let ok = false;
      try { await navigator.clipboard.writeText(code); ok = true; } catch { ok = false; }
      this.toast(ok ? t('lobby.copiedCode', { code }) : t('lobby.copyFail'), ok ? 'info' : 'bad');
      return;
    }
    const url = TARGET === 'artifact' ? `${ARTIFACT_URL}#join-${code}`
      : TARGET === 'web' ? `${window.location.origin}${window.location.pathname}#join-${code}`
        : `${window.location.origin}/?room=${code}`;
    let ok = false;
    try {
      await navigator.clipboard.writeText(url);
      ok = true;
    } catch {
      const ta = h('textarea', {}, [url]);
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.append(ta);
      ta.select();
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      ta.remove();
    }
    this.toast(ok ? t('lobby.copied') : t('lobby.copyFail'), ok ? 'info' : 'bad');
  }

  /** Phase 2 的比賽事件 → 提示訊息與音效 */
  private onRaceEvent(m: Extract<ServerMessage, { t: 'evt' }>): void {
    const race = this.race!;
    const who = (id: number) => (id === race.youId ? t('evt.you') : race.names.get(id) ?? '?');
    const fault = (f: string) => t(`fault.${f}` as MessageKey);
    switch (m.e) {
      case 'fault': this.hud.toast(t('evt.fault', { fault: fault(m.fault) })); audio.impact(0.25); break;
      case 'fixed': this.hud.toast(t('evt.fixed', { name: who(m.by), fault: fault(m.fault) }), 'info'); break;
      case 'nitro': this.hud.toast(t('evt.nitro', { n: m.left }), 'info'); race.onNitro(); break;
      case 'fling': this.hud.toast(t('evt.fling', { name: who(m.id) })); if (m.id === race.youId) race.onFlung(); break;
      case 'back':
        this.hud.toast(
          m.how === 'climb' ? t('evt.backClimb', { name: who(m.id) })
            : m.how === 'rescue' ? t('evt.backRescue', { name: who(m.id), by: who(m.by ?? 0) })
              : t('evt.backRespawn', { name: who(m.id) }),
          m.how === 'respawn' ? 'bad' : 'info',
        );
        break;
      case 'kit': this.hud.toast(t('evt.kit', { name: who(m.by) }), 'info'); break;
      case 'seatReq': if (m.id !== race.youId) this.hud.toast(t('evt.seatReq', { name: who(m.id) }), 'info'); break;
      case 'grab': this.hud.toast(t('evt.grab', { name: who(m.id) })); break;
      case 'cut': this.hud.toast(t('evt.cut', { name: who(m.id) }), 'bad', 4000); audio.snap(); vibrate([80, 40, 80]); break;
      case 'trap': this.hud.toast(t(`evt.trap.${m.kind}` as MessageKey)); audio.impact(0.4); vibrate(50); break;
      case 'drone':
        if (m.state === 'incoming') { this.hud.toast(t('evt.droneIn'), 'bad', 3500); audio.alarm(); }
        else if (m.state === 'down') { this.hud.toast(t('evt.droneDown', { name: who(m.by ?? 0) }), 'info'); audio.swat(); }
        else this.hud.toast(t('evt.droneBomb'));
        break;
      case 'collapse': this.hud.toast(t('evt.collapse')); vibrate(80); break;
      default: break;
    }
  }

  private toast(text: string, kind: 'bad' | 'info' = 'bad'): void {
    this.hud.toast(text, kind);
    if (this.screen !== 'game') {
      const el = h('div', { class: `toast${kind === 'info' ? ' is-info' : ''}`, style: 'position:absolute;right:20px;top:20px;pointer-events:none' }, [text]);
      this.ui.append(el);
      setTimeout(() => el.remove(), 2600);
    }
  }

  // ───────────────────────────── 網路 ─────────────────────────────

  private wireConnection(): void {
    this.conn.onStatus = (s: ConnStatus) => {
      this.menu.setStatus(s);
      if (s === 'closed' && this.screen !== 'menu') {
        this.endRace();
        this.room = null;
        this.setScreen('menu');
        this.toast(t('conn.lost'));
        this.conn.connect(this.name, this.uid);
      }
    };
    this.conn.onSnapshot = (s, arrival) => this.race?.onSnapshot(s, arrival);
    this.conn.onMessage = (m) => this.onMessage(m);
    this.conn.onMultiplayer = (mp) => this.menu.setMultiplayer(mp);
    this.menu.setMultiplayer(this.conn.multiplayer);
  }

  private onMessage(m: ServerMessage): void {
    switch (m.t) {
      case 'welcome':
        // 邀請連結：不論是否沿用舊的 session 都要加入（同一個房間會被伺服器當成重連處理）
        if (this.pendingJoin) {
          this.wantRoom = true;
          this.conn.send({ t: 'join', code: this.pendingJoin });
          this.pendingJoin = null;
        }
        if (this.name) this.conn.send({ t: 'name', name: this.name });
        break;
      case 'room': {
        if (this.room?.code !== m.room.code) this.conn.send({ t: 'paint', paint: this.progress.paint });
        this.room = m.room;
        this.youId = m.youId;
        // 教學關卡沒有大廳畫面：直接進遊戲
        if (m.room.phase === 'lobby' && !m.room.tutorial) {
          if (this.race) this.endRace();
          if (this.screen !== 'lobby') this.setScreen('lobby');
          this.lobby.update(m.room, m.youId);
          if (this.showcase) {
            this.showcase.lobbyActors = m.room.players.map((p) => ({ id: p.id, character: p.character }));
          }
          this.setUrlRoom(m.room.code);
          if (IN_PAGE_HOST && this.hostNoteFor !== m.room.code && this.conn.hostsRoom(m.room.code)) {
            this.hostNoteFor = m.room.code;
            this.toast(this.conn.multiplayer === 'ready' || this.conn.multiplayer === 'pending' ? t('mesh.hostNote') : t('mesh.noJoin'), 'info');
          }
        }
        break;
      }
      case 'left': {
        this.endRace();
        this.room = null;
        this.setScreen('menu');
        this.setUrlRoom(null);
        if (m.reason !== 'left') this.toast(t(`left.${m.reason}` as MessageKey));
        break;
      }
      case 'start':
        this.beginRace(m.info);
        break;
      case 'phase':
        this.race?.onPhase(m.phase);
        break;
      case 'meeting':
        if (this.race) {
          const race = this.race;
          const caller = m.by === race.youId ? t('evt.you') : race.names.get(m.by) ?? '?';
          const opts = race.info.players.filter((p) => p.id !== race.youId).map((p) => ({ id: p.id, name: p.name }));
          const left = (m.endsTick - race.buffer.serverTick(performance.now())) / NET.SIM_HZ;
          this.input.exitPointerLock();
          this.vote.open(caller, opts, Math.max(1, left), race.info.players.length);
          audio.alarm();
          vibrate([40, 60, 40]);
        }
        break;
      case 'ballots':
        this.vote.setBallots(m.voted.length, !!this.race && m.voted.includes(this.race.youId));
        break;
      case 'verdict':
        this.vote.close();
        if (this.race) {
          if (m.ejected) this.hud.toast(t('vote.ejected', { name: this.race.names.get(m.ejected) ?? '?' }), 'bad', 4000);
          else this.hud.toast(t('vote.none'), 'info', 4000);
        }
        break;
      case 'results':
        this.vote.close();
        if (this.race) {
          this.race.phase = 'results';
          this.race.result = m.result;
          this.input.exitPointerLock();
          this.pause.show(false);
          this.results.show(m.result, m.votes, this.race.characters, this.race.info.tutorial);
          // 重連時伺服器會重送結算：每局只記錄一次
          const rec = recordRace(this.progress, m.result, this.race.youId, `${this.race.info.seed}:${this.race.info.raceTick}:${this.race.youId}`);
          const first = rec >= 0;
          const coins = Math.max(0, rec);
          this.results.setCoins(coins);
          const me = m.result.players.find((p) => p.id === this.race!.youId);
          const team = me?.role === 'impostor' ? 'impostor' : 'crew';
          if (!first) { /* 已播過 */ } else if (m.result.winner === team || (m.result.winner === 'none' && m.result.reason === 'finish')) audio.win(); else audio.lose();
          if (coins > 0) setTimeout(() => audio.coin(), 700);
          this.input.enabled = false;
        }
        break;
      case 'votes':
        this.results.setVotes(m.votes);
        break;
      case 'evt':
        if (m.e === 'impact' && this.race) {
          this.race.onImpact(m.damage, m.speed);
          this.hud.flashHit();
          this.hud.toast(t('hud.impact', { n: m.damage }));
        } else if (this.race) this.onRaceEvent(m);
        break;
      case 'err':
        if (m.code === 'ROOM_NOT_FOUND' || m.code === 'ROOM_FULL' || m.code === 'ROOM_IN_PROGRESS' || m.code === 'OFFLINE') this.wantRoom = false;
        this.toast(t(`error.${m.code}` as MessageKey));
        break;
      default:
        break;
    }
  }

  private beginRace(info: RaceStartInfo): void {
    if (this.race) this.endRace();
    this.results.hide();
    this.showcase?.dispose();
    this.showcase = null;
    this.stage.setPaint(paintById(info.paint));
    // Phase 6：比賽中不要讓手機螢幕自動關掉
    try {
      const wl = (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock;
      wl?.request('screen').then((l) => { this.wakeLock = l; }).catch(() => {});
    } catch { /* 不支援 */ }
    this.race = new RaceSession(info, this.renderer, this.stage, this.conn, this.input, this.profile.detail);
    this.hud.reset();
    this.hud.setTutorial(info.tutorial);
    this.setScreen('game');
    audio.unlock();
    audio.startDriving();
    audio.countdown(false);
  }

  private endRace(): void {
    this.vote.close();
    this.wakeLock?.release().catch(() => {});
    this.wakeLock = null;
    if (!this.race) return;
    audio.stopDriving();
    this.race.dispose();
    this.race = null;
    this.results.hide();
    this.stage.setPaint(paintById(this.progress.paint));
    if (!this.showcase) {
      this.showcase = new Showcase(this.renderer, this.stage, this.profile.detail);
    }
    this.showcase.attach();
  }

  // ───────────────────────────── 每幀 ─────────────────────────────

  private lastFrameWall = 0;

  private backgroundStep(now: number): void {
    this.conn.pump(now);
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    const c = this.input.read(this.controls);
    this.race!.update(now, dt, c);
  }

  private frame(now: number): void {
    requestAnimationFrame((n) => this.frame(n));
    this.lastFrameWall = performance.now();
    // 頁內主機（artifact 版）：先把到期的模擬 tick 跑完
    this.conn.pump(performance.now());
    const cpu0 = performance.now();
    const interval = now - this.last;
    const dt = Math.min(0.1, Math.max(0, interval / 1000));
    this.last = now;
    const c = this.input.read(this.controls);
    if (c.perfToggled) this.hud.togglePerfDetail();

    if (this.screen === 'game' && this.race) {
      if (c.menuPressed && this.race.phase !== 'results') {
        if (this.pause.isOpen) this.resume(); else { this.input.exitPointerLock(); this.openPause(); }
      }
      this.race.update(now, dt, c);
      this.touch?.setMode(this.race.hud.seated);
      this.touch?.setRole(this.race.info.role === 'impostor', !!this.race.info.hasImpostor && this.race.phase === 'race');
      if (c.votePressed && this.race.info.hasImpostor && this.race.phase === 'race' && !this.vote.isOpen) this.conn.send({ t: 'callVote' });
      this.vote.tick();
      this.touch?.setTethered(!!this.race.hud.tether);
      if (this.renderEnabled) this.race.draw(dt);
      this.hud.update(this.race.hud, dt);
      if (this.race.tutorial) this.hud.updateTutorial(this.race.tutorial);
      const cssW = this.canvas.clientWidth, cssH = this.canvas.clientHeight;
      this.race.nameTags(this.tags, cssW, cssH);
      const offline = new Set<number>();
      for (let i = 0; i < this.race.interp.count; i++) {
        const p = this.race.interp.players[i];
        if ((p.flags & PF.CONNECTED) === 0) offline.add(p.id);
      }
      this.hud.updateTags(this.tags, this.race.names, this.race.characters, offline);
      this.results.tick();
      if (this.probe.active) {
        const tag = this.tags.find((tg) => tg.id === this.probe.id);
        const st = this.race.debugState();
        if (tag) this.probe.samples.push({ t: now, x: tag.x, y: tag.y, cx: st.car.x, cz: st.car.z, rt: this.race.buffer.lastRenderTick, newest: this.race.buffer.latest?.tick ?? 0, oldest: this.race.buffer.oldestTick } as never);
      }
    } else if (this.showcase) {
      this.showcase.update(dt);
      if (this.renderEnabled) this.showcase.draw(dt);
    }

    // 動態解析度與統計
    const cpu = performance.now() - cpu0;
    this.cpuSamples.push(cpu);
    if (this.cpuSamples.length > 600) this.cpuSamples.shift();
    const next = this.governor.frame(interval, cpu, this.renderer.scale, this.profile.dynamic);
    if (next !== null) this.renderer.scale = next;
    this.renderer.resize();
    if ((Math.floor(now / 250) !== Math.floor((now - interval) / 250))) {
      const st = this.renderer.stats;
      this.hud.updatePerf({
        fps: this.governor.fps, p95: this.governor.p95Ms, cpu: this.governor.cpuMs, draws: st.drawCalls, tris: st.triangles,
        scale: this.renderer.scale, hz: this.governor.displayHz, rtt: this.conn.rtt, kbps: this.conn.bytesInRate / 1024,
      });
    }
  }

  // ───────────────────────────── 測試鉤子（只在 ?test=1） ─────────────────────────────

  private installTestHooks(): void {
    const w = window as unknown as Record<string, unknown>;
    w.__pp = {
      screen: () => this.screen,
      room: () => this.room,
      youId: () => this.youId,
      race: () => this.race?.debugState() ?? null,
      setLook: (yaw: number, pitch: number) => { this.input.lookYaw = yaw; this.input.lookPitch = pitch; },
      setRender: (on: boolean) => { this.renderEnabled = on; },
      startProbe: (id: number) => { this.probe = { active: true, id, samples: [] }; },
      stopProbe: () => { this.probe.active = false; return this.probe.samples; },
      perf: () => ({
        fps: this.governor.fps, displayHz: this.governor.displayHz, p95: this.governor.p95Ms, scale: this.renderer.scale,
        cpu: [...this.cpuSamples], draws: this.renderer.stats.drawCalls, tris: this.renderer.stats.triangles,
        kbps: this.conn.bytesInRate / 1024,
      }),
      characters: () => (this.race ? Object.fromEntries(this.race.characters) as Record<number, CharacterId> : null),
      net: () => ({ status: this.conn.status, multiplayer: this.conn.multiplayer, rtt: this.conn.rtt, kbps: this.conn.bytesInRate / 1024 }),
      /** 本機當主機時（網頁版、artifact）：直接取得房間，用來在測試中觸發故障 */
      hostRoom: () => {
        const host = (this.conn as unknown as { host?: { lobby: { rooms: Map<string, unknown> } } }).host;
        return host ? [...host.lobby.rooms.values()][0] ?? null : null;
      },
      startFault: (f: string, wheel = 0) => {
        const host = (this.conn as unknown as { host?: { lobby: { rooms: Map<string, unknown> } } }).host;
        const room = host ? [...host.lobby.rooms.values()][0] : null;
        return room ? (room as { debugFault(f: string, w: number): boolean }).debugFault(f, wheel) : false;
      },
    };
  }
}

void new App().start();
