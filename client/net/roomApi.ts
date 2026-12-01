/**
 * claude.ai artifact 的 `room` 能力（只列出本遊戲用到的部分）。
 * 規則重點：presence 是每個參與者自己的一個物件（合併後 ≤ 4 KiB、約 30 次/秒合併送出、最新值覆蓋），
 * 誰都能設定自己的 presence，但不能偽造別人的（`peer` 由平台標記）。事件 topic 只有編輯者能送，所以本遊戲只用 presence。
 */

export interface RoomPeer {
  /** 一個開啟中的頁面（同一人開兩個分頁是兩個 peer），所有人看到的標籤相同 */
  readonly peer: string;
  readonly isMe: boolean;
  readonly sameTab: boolean;
  readonly kind: string;
  readonly guest: boolean;
  readonly presence: Readonly<Record<string, unknown>>;
  readonly updatedAt: number;
}

export interface PeersChange {
  readonly peers: readonly RoomPeer[];
  readonly joined: readonly RoomPeer[];
  readonly left: readonly RoomPeer[];
  readonly updated: readonly RoomPeer[];
}

export interface RoomError {
  code: string;
  message: string;
}

export type Unsubscribe = () => void;

export interface RoomChannel {
  presence(patch: Record<string, unknown>): Promise<void>;
  peers(): readonly RoomPeer[];
  onPeers(handler: (change: PeersChange) => void, onError?: (e: RoomError) => void): Unsubscribe;
  connected(): boolean;
  onConnection(handler: (connected: boolean) => void, onError?: (e: RoomError) => void): Unsubscribe;
}

export interface NamedRoom extends RoomChannel {
  readonly name: string;
  leave(): Promise<void>;
}

export interface RoomApi extends RoomChannel {
  join(name: string): Promise<NamedRoom>;
}

/** 一律回傳 Promise；不是在 artifact 裡（沒有 window.claude）就回傳 null */
export function loadRoomApi(): Promise<RoomApi | null> {
  const c = (globalThis as { claude?: { use?: (name: string) => Promise<unknown> } }).claude;
  if (!c || typeof c.use !== 'function') return Promise.resolve(null);
  try {
    return Promise.resolve(c.use('room')).then((ns) => (ns ? (ns as RoomApi) : null), () => null);
  } catch {
    return Promise.resolve(null);
  }
}

/** presence 上限（UTF-8 位元組）。平台上限 4 KiB，保留一點餘裕 */
export const PRESENCE_LIMIT = 4000;

const encoder = new TextEncoder();

export function jsonBytes(v: unknown): number {
  return encoder.encode(JSON.stringify(v)).length;
}

/** 終結錯誤：這次頁面載入再也連不上 */
export function isTerminal(code: string): boolean {
  return code === 'revoked' || code === 'not_granted' || code === 'capability_disabled' || code === 'capability_removed' || code === 'transform_error';
}
