import { LOBBY } from './config.ts';

/** 產生房號。randomInt 由呼叫端提供（伺服器使用 crypto.randomInt） */
export function makeRoomCode(randomInt: (maxExclusive: number) => number): string {
  let code = '';
  for (let i = 0; i < LOBBY.CODE_LENGTH; i++) code += LOBBY.CODE_ALPHABET[randomInt(LOBBY.CODE_ALPHABET.length)];
  return code;
}

/** 正規化使用者輸入（去空白、轉大寫）；不合法時回傳 null */
export function normalizeRoomCode(input: string): string | null {
  if (typeof input !== 'string') return null;
  const code = input.replace(/[\s-]/g, '').toUpperCase();
  if (code.length !== LOBBY.CODE_LENGTH) return null;
  for (const ch of code) if (!LOBBY.CODE_ALPHABET.includes(ch)) return null;
  return code;
}

// 控制字元、零寬字元、雙向文字控制字元
const CONTROL_CHARS = new RegExp('[\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u2028-\\u202e\\u2066-\\u2069]', 'g');

/** 暱稱清理：移除控制字元、限制長度；空白時回傳 null */
export function sanitizeName(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const cleaned = input.replace(CONTROL_CHARS, '').trim();
  const chars = Array.from(cleaned).slice(0, LOBBY.MAX_NAME_LENGTH).join('');
  return chars.length > 0 ? chars : null;
}
