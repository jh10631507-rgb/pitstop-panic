/** artifact 傳輸層共用常數與小工具 */

/** presence 內 `pp` 欄位的格式版本（與遊戲協定版本 PROTOCOL_VERSION 分開） */
export const TRANSPORT_V = 1;

/** 每個遊戲房間各自使用一個 named room，只有加入者聽得到 */
export function namedRoomFor(code: string): string {
  return `pp-${code.toLowerCase()}`;
}

/** AES-GCM 附加資料：綁定方向與握手編號，舊握手的封包解不開 */
export function aadHostToClient(cn: number): string {
  return `pp1:h2c:${cn}`;
}
export function aadClientToHost(cn: number): string {
  return `pp1:c2h:${cn}`;
}

/** 主機端：玩家離開房間 presence 後保留連線多久（平台短暫重連不算斷線） */
export const LINK_GRACE_MS = 10_000;
/** 每個房間最多同時處理幾條遠端連線（3 人房 + 1 條給被拒絕的第 4 人） */
export const MAX_LINKS = 4;
/** 未確認的可靠訊息超過這個量就放棄這條連線 */
export const MAX_OUTBOX_BYTES = 256 * 1024;
/** 玩家端：每次附上最近幾筆輸入 */
export const INPUT_WINDOW = 8;
/** 玩家端：多久沒收到主機的新封包就顯示「重新連線中」、多久就重新握手 */
export const STALE_MS = 3_000;
export const REHANDSHAKE_MS = 6_000;
/** 玩家端：主機從房間消失多久就放棄 */
export const HOST_LOST_MS = 15_000;
/** 玩家端：加入後多久還看不到主機就放棄 */
export const HOST_FIRST_SEEN_MS = 10_000;

export function randomU31(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return (a[0] >>> 1) || 1;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** 只接受純物件 */
export function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** 主機在大廳 presence 公告的房間 */
export interface RoomAd {
  code: string;
  players: number;
  max: number;
  phase: string;
  dev: boolean;
  hostPeer: string;
  epoch: number;
  pk: string;
  protocol: number;
}
