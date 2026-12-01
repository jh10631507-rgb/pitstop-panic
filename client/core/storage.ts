/** localStorage / sessionStorage 包裝：所有讀寫都 try/catch（隱私模式、權限不足時不會中斷遊戲） */
function wrap(get: () => Storage | null) {
  const mem = new Map<string, string>();
  return {
    get(key: string): string | null {
      try {
        const s = get();
        if (s) return s.getItem(key);
      } catch { /* 無法存取時退回記憶體 */ }
      return mem.get(key) ?? null;
    },
    set(key: string, value: string): void {
      mem.set(key, value);
      try { get()?.setItem(key, value); } catch { /* 忽略 */ }
    },
    remove(key: string): void {
      mem.delete(key);
      try { get()?.removeItem(key); } catch { /* 忽略 */ }
    },
  };
}

export const store = {
  local: wrap(() => (typeof localStorage !== 'undefined' ? localStorage : null)),
  session: wrap(() => (typeof sessionStorage !== 'undefined' ? sessionStorage : null)),
};
