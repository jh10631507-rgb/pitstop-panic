/**
 * 客戶端看到的「伺服器」介面。兩種實作：
 * - Connection：連到 Node 伺服器的 WebSocket（正式部署）
 * - MeshNet：claude.ai artifact 版，伺服器跑在某位玩家的頁面裡，透過 room 能力的 presence 傳遞（D-028）
 */
import type { ClientMessage, ServerMessage, Snapshot } from '../../shared/protocol.ts';

export type ConnStatus = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed';

/**
 * 多人連線狀態：
 * - server：連的是 Node 伺服器（一律可多人）
 * - pending：artifact 版，正在連線多人大廳
 * - ready：artifact 版，可以建立或加入別人的房間
 * - off：artifact 版，這個檢視無法多人連線（例如未登入或公開連結），只能玩教學
 */
export type MultiplayerState = 'server' | 'pending' | 'ready' | 'off';

export interface NetLike {
  readonly status: ConnStatus;
  /** 往返延遲（毫秒，指數平均） */
  readonly rtt: number;
  /** 每秒下行位元組 */
  readonly bytesInRate: number;
  readonly multiplayer: MultiplayerState;
  onMessage: (m: ServerMessage) => void;
  onSnapshot: (s: Snapshot, arrivalMs: number) => void;
  onStatus: (s: ConnStatus) => void;
  onMultiplayer: (s: MultiplayerState) => void;
  connect(name: string, uid: string): void;
  send(m: ClientMessage): void;
  sendBinary(data: Uint8Array<ArrayBuffer>): void;
  /** 主動離開：清除重連憑證 */
  forget(): void;
  close(): void;
  /** 每個渲染幀呼叫（頁內主機用來準時推進模擬） */
  pump(now: number): void;
  /** 這個房間是不是由本頁面主持 */
  hostsRoom(code: string): boolean;
}
