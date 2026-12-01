/** 玩家設定（規格第 14 節），存在 localStorage */
import { store } from './storage.ts';
import { SETTINGS_LIMITS } from '../../shared/config.ts';

export type Quality = 'low' | 'medium' | 'high' | 'auto';
export type Shake = 'off' | 'low' | 'medium' | 'high';
export type Lang = 'zh-TW' | 'en';

export interface Settings {
  quality: Quality;
  fov: number;
  shake: Shake;
  comfort: boolean;
  mouseSens: number;
  touchSens: number;
  buttonScale: number;
  master: number;
  sfx: number;
  music: number;
  hudScale: number;
  lang: Lang;
  showFps: boolean;
  haptics: boolean;
  /** 按鍵綁定（Phase 6），見 keymap.ts */
  keys?: Record<string, string>;
}

export const isTouchDevice = (): boolean =>
  typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window);

function defaults(): Settings {
  const touch = isTouchDevice();
  return {
    quality: 'auto',
    fov: SETTINGS_LIMITS.FOV_DEFAULT,
    shake: touch ? 'low' : 'medium',
    comfort: false,
    mouseSens: 1,
    touchSens: 1,
    buttonScale: 1,
    master: 0.8,
    sfx: 0.9,
    music: 0.6,
    hudScale: 1,
    lang: 'zh-TW',
    showFps: true,
    haptics: true,
  };
}

const KEY = 'pp.settings.v1';
type Listener = (s: Settings) => void;

class SettingsStore {
  value: Settings;
  private listeners: Listener[] = [];

  constructor() {
    const d = defaults();
    let saved: Partial<Settings> = {};
    try {
      const raw = store.local.get(KEY);
      if (raw) saved = JSON.parse(raw) as Partial<Settings>;
    } catch { /* 格式錯誤就用預設值 */ }
    this.value = { ...d, ...saved };
    this.value.fov = Math.min(SETTINGS_LIMITS.FOV_MAX, Math.max(SETTINGS_LIMITS.FOV_MIN, this.value.fov));
    this.value.hudScale = Math.min(SETTINGS_LIMITS.HUD_SCALE_MAX, Math.max(SETTINGS_LIMITS.HUD_SCALE_MIN, this.value.hudScale));
  }

  set<K extends keyof Settings>(key: K, v: Settings[K]): void {
    this.value[key] = v;
    store.local.set(KEY, JSON.stringify(this.value));
    for (const l of this.listeners) l(this.value);
  }

  onChange(l: Listener): void {
    this.listeners.push(l);
  }
}

export const settings = new SettingsStore();
