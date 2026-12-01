/** 按鍵重新綁定（Phase 6）：動作 → KeyboardEvent.code。移動、視角、Esc 固定。 */
import { settings } from './settings.ts';

export const BINDABLE = ['interact', 'crouch', 'grip', 'repair', 'action', 'sabotage', 'vote'] as const;
export type Bindable = typeof BINDABLE[number];

export const DEFAULT_KEYS: Record<Bindable, string> = {
  interact: 'KeyE', crouch: 'KeyC', grip: 'ShiftLeft', repair: 'KeyF', action: 'Space', sabotage: 'KeyG', vote: 'KeyV',
};

/** 不能綁的按鍵（移動、選單、瀏覽器保留） */
export const RESERVED = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Escape', 'KeyP', 'F3', 'Tab', 'MetaLeft', 'MetaRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight']);

export function keyOf(a: Bindable): string {
  return settings.value.keys?.[a] ?? DEFAULT_KEYS[a];
}

/** 這個實體鍵是不是某個動作（Shift 左右都算） */
export function isKey(a: Bindable, code: string): boolean {
  const k = keyOf(a);
  if (k === code) return true;
  if (k.startsWith('Shift') && code.startsWith('Shift')) return true;
  return false;
}

/** 顯示用名稱：KeyE → E、ShiftLeft → Shift、Space → Space、Digit1 → 1 */
export function keyLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Shift')) return 'Shift';
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  return code;
}

export const label = (a: Bindable): string => keyLabel(keyOf(a));

/** 綁定：跟其他動作衝突時互換 */
export function bindKey(a: Bindable, code: string): boolean {
  if (RESERVED.has(code)) return false;
  const cur = { ...DEFAULT_KEYS, ...(settings.value.keys ?? {}) };
  const other = (Object.keys(cur) as Bindable[]).find((b) => b !== a && cur[b] === code);
  if (other) cur[other] = cur[a];
  cur[a] = code;
  settings.set('keys', cur);
  return true;
}

export function resetKeys(): void {
  settings.set('keys', { ...DEFAULT_KEYS });
}
