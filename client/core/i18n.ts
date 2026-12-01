import { zhTW } from '../i18n/zh-TW.ts';
import type { MessageKey } from '../i18n/zh-TW.ts';
import { en } from '../i18n/en.ts';
import { settings } from './settings.ts';

const tables: Record<string, Record<MessageKey, string>> = { 'zh-TW': zhTW, en };

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const table = tables[settings.value.lang] ?? zhTW;
  let s: string = table[key] ?? zhTW[key] ?? key;
  if (params) for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

export type { MessageKey };
