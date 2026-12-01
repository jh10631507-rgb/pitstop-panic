/**
 * 每位遠端玩家與主機之間的端對端加密（ECDH P-256 → AES-GCM 256）。
 *
 * 為什麼需要：presence 對房間裡的每個人都可見。不加密的話，任何人都能讀到別人的重連憑證（冒用身分）
 * 以及之後階段的秘密身分（誰是內鬼）。公鑰放在各自的 presence：平台會標記每份 presence 的來源 peer，
 * 別人無法偽造，所以公鑰不需要另外驗證。
 *
 * 瀏覽器沒有 SubtleCrypto（非安全環境）時退回明文，雙方任何一邊是明文就整條通道用明文。
 */
import { toB64, fromB64 } from './wire.ts';

const subtle: SubtleCrypto | null = globalThis.crypto?.subtle ?? null;
const enc = new TextEncoder();

export const PLAIN_KEY = 'plain';

export interface KeyBox {
  /** 公鑰（raw，base64）或 'plain' */
  pub: string;
  priv: CryptoKey | null;
}

export interface SealedChannel {
  readonly plain: boolean;
  seal(data: Uint8Array<ArrayBuffer>, aad: string): Promise<string>;
  open(sealed: string, aad: string): Promise<Uint8Array<ArrayBuffer> | null>;
}

export async function makeKeyBox(): Promise<KeyBox> {
  if (!subtle) return { pub: PLAIN_KEY, priv: null };
  try {
    const kp = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey']) as CryptoKeyPair;
    const raw = new Uint8Array(await subtle.exportKey('raw', kp.publicKey));
    return { pub: toB64(raw), priv: kp.privateKey };
  } catch {
    return { pub: PLAIN_KEY, priv: null };
  }
}

const plainChannel: SealedChannel = {
  plain: true,
  seal: (data) => Promise.resolve(toB64(data)),
  open: (sealed) => Promise.resolve(fromB64(sealed)),
};

class AesChannel implements SealedChannel {
  readonly plain = false;
  private key: CryptoKey;
  constructor(key: CryptoKey) {
    this.key = key;
  }
  async seal(data: Uint8Array<ArrayBuffer>, aad: string): Promise<string> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await subtle!.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, this.key, data));
    const out = new Uint8Array(12 + ct.length);
    out.set(iv);
    out.set(ct, 12);
    return toB64(out);
  }
  async open(sealed: string, aad: string): Promise<Uint8Array<ArrayBuffer> | null> {
    const u = fromB64(sealed);
    if (!u || u.length < 12 + 16) return null;
    try {
      const pt = await subtle!.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12), additionalData: enc.encode(aad) }, this.key, u.subarray(12));
      return new Uint8Array(pt);
    } catch {
      return null;
    }
  }
}

/** 用自己的私鑰與對方公鑰導出共用通道；對方公鑰格式不對時回傳 null */
export async function deriveChannel(mine: KeyBox, peerPub: string): Promise<SealedChannel | null> {
  if (typeof peerPub !== 'string') return null;
  if (mine.pub === PLAIN_KEY || peerPub === PLAIN_KEY || !subtle || !mine.priv) return plainChannel;
  const raw = fromB64(peerPub);
  if (!raw || raw.length !== 65) return null;
  try {
    const pk = await subtle.importKey('raw', raw, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const key = await subtle.deriveKey({ name: 'ECDH', public: pk }, mine.priv, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    return new AesChannel(key);
  } catch {
    return null;
  }
}
