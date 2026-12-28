import { android, sqlite, serial } from './androidSales';
import Dexie, { type Table } from 'dexie';
import { completeHistoryDetailUrl } from '../utils/historyOfflineRequests';
import { API_BASE_URL, AUTH_TOKEN_KEY, AUTH_USER_KEY } from './config';
import { cachedRead, OFFLINE_MAX_AGE, type OfflineEntry, type ReadStatus } from '../utils/offlineReadCache';

class SalesOfflineDB extends Dexie {
  entries!: Table<OfflineEntry, string>;
  constructor() {
    super('SodaSalesOfflineV1');
    this.version(1).stores({ entries: 'key, scope, savedAt' });
  }
}
const db = new SalesOfflineDB();
const getEntry = (key: string) => android ? sqlite.get(key) : db.entries.get(key);
const write = (work: () => Promise<void>) => android ? serial(work) : db.transaction('rw', db.entries, work);
type Visitor = (entry: Omit<OfflineEntry, 'data'>) => void;
async function eachEntry(visit: Visitor, scope?: string) {
  if (android) return sqlite.each(visit, scope);
  if (scope !== undefined) return db.entries.where('scope').equals(scope).each(visit);
  return db.entries.orderBy('savedAt').each(visit);
}
export const OFFLINE_SESSION_KEY = 'soda:offline-session';
let generation = 0;
const lastPruneAt = new Map<string, number>();
const additional = new Set([
  '/api/sales','/api/sales/summary','/api/sales/stores','/api/sales/products','/api/sales/compare','/api/sales/dates','/api/sales/hierarchy',
  '/api/motivation/state','/api/motivation/history',
  '/api/laska/calendar','/api/laska/calendar/filters','/api/laska/receivables','/api/laska/equipment/stores',
  '/api/laska/plan-targets','/api/laska/plan-targets/agents','/api/laska/plan-targets/execution',
  '/api/laska/dictionary/price','/api/laska/photo-reports/stores','/api/laska/photo-reports/filters',
  '/api/laska/photo-reports/grouped','/api/laska/photo-reports/stats',
  '/api/admin/dictionaries/routes','/api/admin/dictionaries/products','/api/admin/dictionaries/routes/outside',
  '/api/admin/dictionaries/products/filters','/api/admin/dictionaries/routes/filters'
]);
const extraRead=(path:string)=>additional.has(path)||/^\/api\/laska\/receivables\/invoices\/\d+$/.test(path);
const cacheCategory = (path: string) => extraRead(path) ? 'sections' : path === '/api/sales/route-history' ? 'history' : path.startsWith('/api/laska/route-sales') ? 'analytics' : 'sales';
const PRUNE_INTERVAL_MS = 15 * 60 * 1000;
const statuses = new Map<string, ReadStatus>();
const paths = new Set(['/api/sales/report', '/api/sales/filters', '/api/sales/by-days', '/api/sales/by-days/filters', '/api/sales/route-history', '/api/laska/route-sales', '/api/laska/route-sales/groups', '/api/laska/route-sales/territory', '/api/laska/route-sales/territory/filters']);
export const OFFLINE_STATUS_EVENT = 'soda:offline-sales-status';
const emit = () => window.dispatchEvent(new Event(OFFLINE_STATUS_EVENT));
export type HistorySyncStatus = { completed: number; total: number; running: boolean; savedAt: number };
export function setHistorySyncStatus(value: HistorySyncStatus): void {
  saveSalesSettings('history-sync', value);
  emit();
}
export async function savedSalesResponse<T>(url: string, maxAgeMs = 15 * 60 * 1000): Promise<T | undefined> {
  const scope = salesOfflineScope();
  if (!scope) return;
  const canonical = new URL(url);
  canonical.searchParams.sort();
  const entry = await getEntry(`${scope}\n${canonical}`).catch(() => undefined);
  if (entry && Date.now() - entry.savedAt < maxAgeMs) return entry.data as T;
}


// Read only an exact analytics snapshot, and never publish data across an auth change.
export async function readAnalyticsSnapshot<T>(path: string, signal?: AbortSignal): Promise<{ data: T; savedAt: number } | undefined> {
  const scope = salesOfflineScope();
  const started = generation;
  const url = new URL(path, API_BASE_URL);
  if (!scope || cacheCategory(url.pathname) !== 'analytics' || !paths.has(url.pathname)) return;
  url.searchParams.sort();
  const entry = await getEntry(`${scope}\n${url}`).catch(() => undefined);
  if (signal?.aborted || generation !== started || salesOfflineScope() !== scope || !entry ||
      entry.scope !== scope || entry.savedAt > Date.now() || Date.now() - entry.savedAt > OFFLINE_MAX_AGE) return;
  statuses.set(`${scope}\n${canonicalPath(path)}`, { source: 'device', savedAt: entry.savedAt });
  emit();
  return { data: entry.data as T, savedAt: entry.savedAt };
}

function canonicalPath(path: string): string {
  const url = new URL(path, API_BASE_URL);
  url.searchParams.sort();
  return `${url.pathname}${url.search}`;
}

export function salesOfflineScope(): string | null {
  try {
    if (!localStorage.getItem(AUTH_TOKEN_KEY)) return null;
    const user = JSON.parse(localStorage.getItem(AUTH_USER_KEY) || 'null');
    if (!user?.email || !user.role) return null;
    const tenant = user.role === 'admin' ? localStorage.getItem('activeTenant') : user.tenant;
    if (!['laska', 'olgatorg'].includes(tenant)) return null;
    let session = localStorage.getItem(OFFLINE_SESSION_KEY);
    if (!session) {
      session = crypto.randomUUID();
      localStorage.setItem(OFFLINE_SESSION_KEY, session);
    }
    // Raw role and all backend restrictions are part of the scope; JWT is never stored.
    return JSON.stringify([API_BASE_URL, tenant, session, user]);
  } catch { return null; }
}

export function getSalesReadStatuses(paths: string[]): ReadStatus[] {
  const scope = salesOfflineScope();
  return paths.flatMap(path => {
    const status = statuses.get(`${scope}\n${canonicalPath(path)}`);
    return status ? [status] : [];
  });
}

export function readSalesSettings<T>(name: string): T | null {
  try {
    const scope = salesOfflineScope();
    if (!scope) return null;
    const saved = JSON.parse(localStorage.getItem(`soda:offline-settings:${name}:${scope}`) || 'null');
    return saved && Date.now() - saved.savedAt <= OFFLINE_MAX_AGE ? saved.value as T : null;
  } catch { return null; }
}

export function saveSalesSettings(name: string, value: unknown): void {
  try {
    const scope = salesOfflineScope();
    if (scope) localStorage.setItem(`soda:offline-settings:${name}:${scope}`, JSON.stringify({ savedAt: Date.now(), value }));
  } catch { /* Report fetching still works when browser storage is unavailable. */ }
}

export async function savedSalesRequests(): Promise<Array<{ url: string; savedAt: number }>> {
  const scope = salesOfflineScope();
  if (!scope) return [];
  try {
    const requests: Array<{ url: string; savedAt: number }> = [];
    await eachEntry(entry => {
      try {
        const url = entry.key.slice(scope.length + 1);
        const parsed = new URL(url);
        if (parsed.origin === new URL(API_BASE_URL).origin && paths.has(parsed.pathname)) requests.push({ url, savedAt: entry.savedAt });
      } catch { /* Ignore a damaged cache key without losing valid requests. */ }
    }, scope);
    return requests.sort((a, b) => b.savedAt - a.savedAt);
  } catch { return []; }
}

export async function clearSalesOffline(): Promise<void> {
  generation++;
  statuses.clear();
  emit();
  try {
    localStorage.removeItem(OFFLINE_SESSION_KEY);
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('soda:offline-settings:')) localStorage.removeItem(key);
    }
  } catch { /* IndexedDB cleanup must still run if localStorage is blocked. */ }
  await (android ? serial(() => sqlite.remove()) : db.entries.clear()).catch(() => {});
}

async function pruneCategory(category: 'history' | 'analytics' | 'sales' | 'sections'): Promise<void> {
  // Avoid scanning the entire offline database after every downloaded store.
  // Prune periodically while retaining the existing 200MB history budget.
  if (category === 'analytics' || Date.now() - (lastPruneAt.get(category) ?? 0) >= PRUNE_INTERVAL_MS) {
    if (android) await sqlite.remove('stamp', Date.now() - OFFLINE_MAX_AGE);
    else await db.entries.where('savedAt').below(Date.now() - OFFLINE_MAX_AGE).delete();
    const all: Pick<OfflineEntry, 'key' | 'bytes'>[] = [];
    await eachEntry(item => {
      try {
        if (cacheCategory(new URL(item.key.slice(item.scope.length + 1)).pathname) === category) all.push({ key: item.key, bytes: item.bytes });
      } catch { /* Ignore malformed legacy keys. */ }
    });
    const maxBytes = (category === 'sections' ? 128 : category === 'history' ? 200 : category === 'analytics' ? 160 : 25) * 1024 * 1024;
    const maxEntries = category === "sections" ? 12000 : category === 'history' ? 10000 : category === 'analytics' ? 200 : 50;
    let size = all.reduce((sum, item) => sum + item.bytes, 0);
    let count = all.length;
    for (const item of all) {
      if (size <= maxBytes && count <= maxEntries) break;
      if (android) await sqlite.remove('id', item.key);
      else await db.entries.delete(item.key);
      size -= item.bytes;
      count--;
    }
    lastPruneAt.set(category, Date.now());
  }
}

// Save the same exact per-outlet keys consumed by the existing offline reader.
export async function saveHistoryBatch(
  scope: string, entries: Array<{ url: string; data: unknown }>, signal: AbortSignal,
): Promise<void> {
  const started = generation;
  const current = () => !signal.aborted && generation === started && salesOfflineScope() === scope;
  if (!current()) throw new DOMException('Запит скасовано', 'AbortError');
  const savedAt = Date.now();
  const records = entries.map(({ url, data }) => {
    const parsed = new URL(url);
    if (parsed.origin !== new URL(API_BASE_URL).origin || parsed.pathname !== '/api/sales/route-history' ||
        parsed.searchParams.get('view') !== 'details') throw new Error('Некоректний ключ історії');
    parsed.searchParams.sort();
    const bytes = new Blob([JSON.stringify(data)]).size;
    if (bytes > 8 * 1024 * 1024) throw new Error('Звіт завеликий для збереження');
    return { key: `${scope}\n${parsed}`, scope, savedAt, data, bytes };
  });
  await write(async () => {
    if (!current()) throw new DOMException('Запит скасовано', 'AbortError');
    if (android) await sqlite.save(records);
    else await db.entries.bulkPut(records);
    if (!current()) throw new DOMException('Запит скасовано', 'AbortError');
    await pruneCategory('history');
  });
  if (!current()) throw new DOMException('Запит скасовано', 'AbortError');
}

export async function offlineSalesGet<T>(
  path: string, url: string, headers: Headers, signal: AbortSignal | undefined,
  parse: (response: Response) => Promise<T>, forceRefresh = false,
): Promise<T> {
  const scope = salesOfflineScope();
  const pathname = new URL(path, API_BASE_URL).pathname;
  if (!scope || (!paths.has(pathname) && !(android && extraRead(pathname)))) return parse(await fetch(url, { headers, signal }));
  const category = cacheCategory(pathname);
  const requestGeneration = generation;
  const isCurrent = () => generation === requestGeneration && salesOfflineScope() === scope;
  const canonicalUrl = new URL(url);
  canonicalUrl.searchParams.sort();
  if (pathname.startsWith('/api/laska/')) {
    for (const [k,v] of canonicalUrl.searchParams) if(v==='') canonicalUrl.searchParams.delete(k);
  }
  const key = `${scope}\n${canonicalUrl}`;
  // History is imported at most daily. Reuse today's IndexedDB snapshot for
  // identical parameters instead of issuing repeat online requests.
  if (!forceRefresh && pathname === '/api/sales/route-history' && navigator.onLine && !signal?.aborted) {
    const exact = await getEntry(key).catch(() => undefined);
    const completeUrl = completeHistoryDetailUrl(url);
    const complete = completeUrl ? await getEntry(`${scope}\n${completeUrl}`).catch(() => undefined) : undefined;
    const existing = complete && (!exact || complete.savedAt > exact.savedAt) ? complete : exact;
    const kyivDay = (time: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit' }).format(time);
    const minSavedAt = readSalesSettings<{ since: number }>('history-batch-revision')?.since ?? 0;
    if (isCurrent() && !signal?.aborted && existing?.scope === scope && existing.savedAt >= minSavedAt &&
        existing.savedAt <= Date.now() && kyivDay(existing.savedAt) === kyivDay(Date.now())) {
      statuses.set(`${scope}\n${canonicalPath(url)}`, { source: 'device', savedAt: existing.savedAt });
      emit();
      return existing.data as T;
    }
  }
  // Analytics use a short exact-request cache, isolated by session and permissions.
  if (!forceRefresh && pathname.startsWith('/api/laska/route-sales') && navigator.onLine && !signal?.aborted) {
    const existing = await getEntry(key).catch(() => undefined);
    const now = Date.now();
    const day = (time: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit' }).format(time);
    if (isCurrent() && !signal?.aborted && existing?.scope === scope &&
        existing.savedAt <= now && now - existing.savedAt < 5 * 60_000 && day(existing.savedAt) === day(now)) {
      statuses.set(`${scope}\n${canonicalPath(url)}`, { source: 'device', savedAt: existing.savedAt });
      emit();
      return existing.data as T;
    }
  }
  return cachedRead<T>({
    key, scope, signal, isCurrent,
    isOffline: () => navigator.onLine === false,
    storage: {
      get: async key => {
        const exact = await getEntry(key);
        if (extraRead(pathname)) {
          if (pathname.startsWith('/api/laska/plan-targets') && exact &&
              new Date(exact.savedAt).toLocaleDateString('uk-UA',{year:'numeric',month:'numeric',timeZone:'Europe/Kyiv'}) !==
              new Date().toLocaleDateString('uk-UA',{year:'numeric',month:'numeric',timeZone:'Europe/Kyiv'})) return;
          return exact;
        }
        const completeUrl = completeHistoryDetailUrl(url);
        const complete = completeUrl ? await getEntry(`${scope}\n${completeUrl}`) : undefined;
        // Same scope, date, store and filters; only grouping fields differ.
        return complete && (!exact || complete.savedAt > exact.savedAt) ? { ...complete, key } : exact;
      },
      removeScope: async scope => {
        generation++;
        statuses.clear();
        emit();
        if (android) await serial(() => sqlite.remove('scope', scope));
        else await db.entries.where('scope').equals(scope).delete();
      },
      put: async entry => {
        if (category==='sections' && !isCurrent()) return;
        if (entry.bytes > (category === 'analytics' ? 96 : category === 'sections' ? 24 : 8) * 1024 * 1024) throw new Error('Звіт завеликий для збереження');
        await write(async () => {
          if (!isCurrent()) return;
          if (android) await sqlite.save([entry]);
          else await db.entries.put(entry);
          await pruneCategory(category);
        });
      },
    },
    load: async hasCopy => {
      const controller = new AbortController();
      const abort = () => controller.abort();
      signal?.addEventListener('abort', abort, { once: true });
      const timer = window.setTimeout(() => controller.abort(new DOMException('Повільне з’єднання', 'TimeoutError')), category === 'analytics' ? 90_000 : hasCopy ? 8000 : 30000);
      try {
        const response = await fetch(url, { headers, signal: controller.signal });
        const data = await parse(response);
        if (data && typeof data === 'object' && 'success' in data && data.success === false) {
          throw Object.assign(new Error('Сервер не сформував звіт'), { status: 422 });
        }
        return data;
      } finally {
        window.clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
      }
    },
    onStatus: status => {
      statuses.set(`${scope}\n${canonicalPath(url)}`, status);
      statuses.set(`${scope}\n${pathname}`, status);
      if (statuses.size > 100) statuses.delete(statuses.keys().next().value!);
      emit();
    },
  });
}
