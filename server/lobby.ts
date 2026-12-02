/**
 * 連線、身分（訪客 session）與房間註冊表。負責把訊息轉給房間，並做格式驗證與速率限制。
 */
import { NET, PROTOCOL_VERSION } from '../shared/config.ts';
import { makeRoomCode, normalizeRoomCode, sanitizeName } from '../shared/roomCode.ts';
import { decodeInput, makeInputFrame, CHARACTER_IDS, BIN_INPUT } from '../shared/protocol.ts';
import type { ClientMessage, ServerMessage, ErrorCode, CharacterId } from '../shared/protocol.ts';
import { Room } from './room.ts';
import type { ClientLink, MatchRecord, RoomPlayer, SessionRef } from './room.ts';

export interface LobbyOptions {
  dev: boolean;
  now: () => number;
  randomInt: (maxExclusive: number) => number;
  randomToken: () => string;
  randomSeed: () => number;
  log: (msg: string) => void;
  onMatchEnd?: (record: MatchRecord) => void;
  /** 頁內主機用：別的頁面已經在使用的房號（避免兩個主機用同一個房號） */
  isCodeTaken?: (code: string) => boolean;
}

interface Session extends SessionRef {
  uid: string;
  room: Room | null;
  lastSeen: number;
}

export interface ConnectionHandlers {
  onText(text: string): void;
  onBinary(data: Uint8Array): void;
  onClose(): void;
}

/** 不在房間內的 session 保留多久（毫秒） */
const ORPHAN_SESSION_MS = 5 * 60 * 1000;

export class Lobby {
  readonly sessions = new Map<string, Session>();
  readonly rooms = new Map<string, Room>();
  private readonly opts: LobbyOptions;
  private readonly frame = makeInputFrame();

  constructor(opts: LobbyOptions) {
    this.opts = opts;
  }

  get playerCount(): number {
    let n = 0;
    for (const r of this.rooms.values()) n += r.players.length;
    return n;
  }

  /** 新連線。回傳給傳輸層呼叫的處理函式 */
  connect(link: ClientLink): ConnectionHandlers {
    let session: Session | null = null;
    let windowStart = this.opts.now();
    let count = 0;
    let closed = false;

    const send = (msg: ServerMessage) => link.sendJson(msg);
    const err = (code: ErrorCode) => send({ t: 'err', code });

    const rateOk = (): boolean => {
      const now = this.opts.now();
      if (now - windowStart >= 1000) { windowStart = now; count = 0; }
      count++;
      if (count > NET.MAX_MESSAGES_PER_SEC * 3) { link.close(1008, 'rate'); return false; }
      return count <= NET.MAX_MESSAGES_PER_SEC;
    };

    const playerOf = (s: Session): RoomPlayer | undefined => s.room?.findBySession(s.token);

    const handleHello = (m: Extract<ClientMessage, { t: 'hello' }>) => {
      if (m.v !== PROTOCOL_VERSION) { err('VERSION'); link.close(1008, 'version'); return; }
      const name = sanitizeName(m.name) ?? `玩家${this.opts.randomInt(900) + 100}`;
      const uid = typeof m.uid === 'string' ? m.uid.slice(0, 64) : '';
      let s = typeof m.token === 'string' ? this.sessions.get(m.token) : undefined;
      if (s) {
        // 重連：取代舊連線
        const old = s.link;
        s.link = link;
        s.lastSeen = this.opts.now();
        if (old && old !== link) old.close(4000, 'replaced');
        session = s;
        send({ t: 'welcome', token: s.token, resumed: true });
        const p = playerOf(s);
        if (s.room && p) s.room.onReconnect(p, link);
        else s.room = null;
        return;
      }
      s = { token: this.opts.randomToken(), uid, name, link, rtt: 0, room: null, lastSeen: this.opts.now() };
      this.sessions.set(s.token, s);
      session = s;
      send({ t: 'welcome', token: s.token, resumed: false });
    };

    const joinRoom = (s: Session, room: Room) => {
      if (s.room && s.room !== room) leaveRoom(s);
      const existing = room.findBySession(s.token);
      if (existing) { room.onReconnect(existing, link); return; }
      const r = room.addPlayer(s);
      if (typeof r === 'string') { err(r); return; }
      s.room = room;
    };

    const leaveRoom = (s: Session) => {
      const room = s.room;
      if (!room) return;
      const p = room.findBySession(s.token);
      if (p) room.removePlayer(p.id, 'left');
      s.room = null;
      if (room.closed) this.rooms.delete(room.code);
    };

    const createRoom = (s: Session, dev?: { straightRoad?: boolean }, tutorial = false) => {
      if (s.room) leaveRoom(s);
      let code = '';
      for (let i = 0; i < 50; i++) {
        code = makeRoomCode(this.opts.randomInt);
        if (!this.rooms.has(code) && !this.opts.isCodeTaken?.(code)) break;
      }
      const room = new Room({
        code,
        dev: this.opts.dev,
        straightRoad: this.opts.dev && !!dev?.straightRoad,
        tutorial,
        now: this.opts.now,
        randomSeed: this.opts.randomSeed,
        log: this.opts.log,
        onMatchEnd: this.opts.onMatchEnd,
      });
      this.rooms.set(code, room);
      this.opts.log(`room ${code}: created by ${s.name}${tutorial ? ' (tutorial)' : ''}`);
      joinRoom(s, room);
      if (tutorial) room.autoStart();
    };

    const handle = (m: ClientMessage) => {
      if (m.t === 'hello') { handleHello(m); return; }
      if (!session) { err('BAD_REQUEST'); return; }
      const s = session;
      s.lastSeen = this.opts.now();
      switch (m.t) {
        case 'ping':
          if (typeof m.rtt === 'number' && Number.isFinite(m.rtt)) s.rtt = Math.max(0, Math.min(9999, m.rtt));
          send({ t: 'pong', ct: m.ct, tick: s.room?.tick ?? 0 });
          return;
        case 'create':
          createRoom(s, m.dev, m.tutorial === true);
          return;
        case 'join': {
          const code = normalizeRoomCode(m.code);
          const room = code ? this.rooms.get(code) : undefined;
          // 教學關卡是私人的：別人看不到也加入不了
          if (!room || room.closed || (room.tutorial && room !== s.room)) { err('ROOM_NOT_FOUND'); return; }
          joinRoom(s, room);
          return;
        }
        case 'quick': {
          const open = [...this.rooms.values()].find((r) => !r.closed && !r.dev && !r.tutorial && r.phase === 'lobby' && !r.isFull && r !== s.room);
          if (open) joinRoom(s, open);
          else createRoom(s);
          return;
        }
        case 'leave':
          if (s.room) leaveRoom(s);
          else send({ t: 'left', reason: 'left' });
          return;
        case 'name': {
          const n = sanitizeName(m.name);
          if (!n) { err('NAME_INVALID'); return; }
          s.name = n;
          const p = playerOf(s);
          if (p && s.room) s.room.setName(p, n);
          return;
        }
        default: break;
      }
      const room = s.room;
      const p = playerOf(s);
      if (!room || !p) { err('NOT_IN_ROOM'); return; }
      let e: ErrorCode | null = null;
      switch (m.t) {
        case 'ready': room.setReady(p, !!m.ready); break;
        case 'char':
          e = CHARACTER_IDS.includes(m.character as CharacterId) ? room.setCharacter(p, m.character) : 'BAD_REQUEST';
          break;
        case 'kick': e = room.kick(p, Number(m.id)); break;
        case 'start': e = room.start(p); break;
        case 'again': room.voteAgain(p); break;
        case 'tolobby': room.backToLobby(); break;
        case 'callVote': e = room.callVote(p); break;
        case 'addBot': e = room.addBot(p); break;
        case 'paint': room.setPaint(p, String(m.paint ?? '')); break;
        case 'vote': e = room.castVote(p, Number(m.target)); break;
        default: e = 'BAD_REQUEST';
      }
      if (e) err(e);
    };

    return {
      onText: (text: string) => {
        if (closed || !rateOk()) return;
        if (text.length > 4096) { err('BAD_REQUEST'); return; }
        let m: ClientMessage;
        try {
          m = JSON.parse(text) as ClientMessage;
        } catch {
          err('BAD_REQUEST');
          return;
        }
        if (!m || typeof m !== 'object' || typeof (m as { t?: unknown }).t !== 'string') { err('BAD_REQUEST'); return; }
        handle(m);
      },
      onBinary: (data: Uint8Array) => {
        if (closed || !rateOk() || !session) return;
        const room = session.room;
        const p = room?.findBySession(session.token);
        if (!room || !p) return;
        if (data.byteLength < 1 || data[0] !== BIN_INPUT || !decodeInput(data, this.frame)) {
          p.badInputs++;
          room.inputRejected++;
          if (p.badInputs <= 5) this.opts.log(`room ${room.code}: malformed binary from ${p.name}`);
          return;
        }
        room.pushInput(p, this.frame);
      },
      onClose: () => {
        if (closed) return;
        closed = true;
        const s = session;
        if (!s || s.link !== link) return;
        s.link = null;
        s.lastSeen = this.opts.now();
        const p = playerOf(s);
        if (s.room && p) s.room.onDisconnect(p);
      },
    };
  }

  tick(): void {
    for (const [code, room] of this.rooms) {
      room.tickOnce();
      if (room.closed) {
        for (const s of this.sessions.values()) if (s.room === room) s.room = null;
        this.rooms.delete(code);
      }
    }
    // 清除閒置的孤兒 session
    const now = this.opts.now();
    if (Math.random() < 0.01) {
      for (const [token, s] of this.sessions) {
        if (!s.link && !s.room && now - s.lastSeen > ORPHAN_SESSION_MS) this.sessions.delete(token);
      }
    }
  }

  shutdown(): void {
    for (const room of this.rooms.values()) room.close('shutdown');
    this.rooms.clear();
  }
}
