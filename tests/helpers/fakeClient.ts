/** 測試用：不經網路，直接連到 Lobby 的假客戶端 */
import type { Lobby, ConnectionHandlers } from '../../server/lobby.ts';
import type { ClientLink } from '../../server/room.ts';
import type { ClientMessage, ServerMessage, Snapshot, RoomView, InputFrame, ErrorCode } from '../../shared/protocol.ts';
import { decodeSnapshot, makeSnapshot, encodeInput, makeInputFrame, PROTOCOL_VERSION_CHECK } from './protoShim.ts';

export class FakeClient {
  msgs: ServerMessage[] = [];
  snaps: Snapshot[] = [];
  closed = false;
  closeCode = 0;
  handlers!: ConnectionHandlers;
  link: ClientLink;
  token = '';
  youId = 0;
  room: RoomView | null = null;
  seq = 0;
  buffered = 0;

  private lobby: Lobby;
  name: string;

  constructor(lobby: Lobby, name: string) {
    this.lobby = lobby;
    this.name = name;
    this.link = {
      sendJson: (m) => {
        this.msgs.push(m);
        if (m.t === 'welcome') this.token = m.token;
        if (m.t === 'room') { this.room = m.room; this.youId = m.youId; }
        if (m.t === 'left') this.room = null;
      },
      sendBinary: (d) => {
        const s = makeSnapshot();
        if (decodeSnapshot(d, s)) this.snaps.push(s);
      },
      bufferedAmount: () => this.buffered,
      close: (code) => { this.closed = true; this.closeCode = code ?? 1000; },
    };
    this.connect();
  }

  connect(): void {
    this.closed = false;
    this.handlers = this.lobby.connect(this.link);
  }

  hello(token?: string): this {
    this.send({ t: 'hello', v: PROTOCOL_VERSION_CHECK, name: this.name, uid: 'uid-' + this.name, token });
    return this;
  }

  send(m: ClientMessage): void {
    this.handlers.onText(JSON.stringify(m));
  }

  input(partial: Partial<InputFrame> = {}): InputFrame {
    this.seq++;
    const f = { ...makeInputFrame(), ...partial, seq: this.seq };
    this.handlers.onBinary(encodeInput(f));
    return f;
  }

  disconnect(): void {
    this.handlers.onClose();
  }

  errors(): ErrorCode[] {
    return this.msgs.filter((m): m is Extract<ServerMessage, { t: 'err' }> => m.t === 'err').map((m) => m.code);
  }

  last<T extends ServerMessage['t']>(t: T): Extract<ServerMessage, { t: T }> | undefined {
    for (let i = this.msgs.length - 1; i >= 0; i--) if (this.msgs[i].t === t) return this.msgs[i] as Extract<ServerMessage, { t: T }>;
    return undefined;
  }

  lastSnap(): Snapshot | undefined {
    return this.snaps[this.snaps.length - 1];
  }

  me(): Snapshot['players'][number] | undefined {
    const s = this.lastSnap();
    if (!s) return undefined;
    for (let i = 0; i < s.playerCount; i++) if (s.players[i].id === this.youId) return s.players[i];
    return undefined;
  }
}
