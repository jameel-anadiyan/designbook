import { useCallback, useSyncExternalStore } from 'react';

const STORAGE_KEY = 'db:shortlist';
const listeners = new Set<() => void>();

let cachedRaw = '';
let cachedIds: string[] = [];

function readSnapshot(): string[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY) ?? '[]';
    if (raw !== cachedRaw) {
      cachedRaw = raw;
      const parsed = JSON.parse(raw);
      cachedIds = Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    }
    return cachedIds;
  } catch {
    return cachedIds;
  }
}

function writeIds(next: string[]) {
  try {
    const unique = Array.from(new Set(next));
    const raw = JSON.stringify(unique);
    cachedRaw = raw;
    cachedIds = unique;
    sessionStorage.setItem(STORAGE_KEY, raw);
  } catch {
    /* session storage disabled */
  }
  listeners.forEach((fn) => fn());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useShortlist() {
  const ids = useSyncExternalStore(subscribe, readSnapshot, () => []);

  const toggle = useCallback((id: string) => {
    const current = readSnapshot();
    if (current.includes(id)) {
      writeIds(current.filter((x) => x !== id));
    } else {
      writeIds([...current, id]);
    }
  }, []);

  const clear = useCallback(() => {
    writeIds([]);
  }, []);

  const has = useCallback((id: string) => ids.includes(id), [ids]);

  return { ids, count: ids.length, has, toggle, clear };
}
