import {readHistoryCheckpoint,matchesHistoryWindow} from '../utils/historyDelta';
import { android, sqlite, serial } from './androidSales';
import Dexie, { type Table } from 'dexie';
import { completeHistoryDetailUrl, historyWindowUrls, withHistoryCatalog, type HistoryItem, type BatchStore } from '../utils/historyOfflineRequests';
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
const rawEntry = (key: string) => android ? sqlite.get(key) : db.entries.get(key);
const catalogMemory = new Map<string, HistoryItem[]>();
async function getEntry(key: string): Promise<OfflineEntry | undefined> {
  return hydrateEntry(await rawEntry(key));
}
async function hydrateEntry(entry: OfflineEntry | undefined): Promise<OfflineEntry | undefined> {
  if (!entry || !entry.data || typeof entry.data !== 'object' || !('goCatalogKey' in entry.data)) return entry;
  const { goCatalogKey, ...data } = entry.data as {goCatalogKey:string; stores: BatchStore[]};
  if (!goCatalogKey.startsWith(entry.scope+'\n')) return;
  // Read the shared catalog from SQLite, not duplicate zero rows in every TT.
  const catalog = await rawEntry(goCatalogKey);
  if (!catalog || catalog.scope !== entry.scope || catalog.savedAt !== entry.savedAt || !Array.isArray(catalog.data)) return;
  let items = catalogMemory.get(goCatalogKey);
  if (!items) {
    items = catalog.data as HistoryItem[];
    catalogMemory.set(goCatalogKey,items);
    if(catalogMemory.size>4)catalogMemory.delete(catalogMemory.keys().next().value!);
  }
  return { ...entry, data: { ...data, stores: data.stores.map(store => ({ ...store, items:withHistoryCatalog(store.items,items!) })) } };
}
// Read both the exact and all-dimensions history snapshot in a single SQLite
// query. Same-window legacy entries remain useful after a calendar date change.
async function historyEntry(scope:string, value:string, key:string):Promise<OfflineEntry|undefined> {
  const complete=completeHistoryDetailUrl(value);
  if (android && JSON.parse(scope)[1]==='laska') {
    const urls=[...historyWindowUrls(value),...(complete?historyWindowUrls(complete):[])];
    const keys=[...new Set(urls.map(url=>`${scope}\n${url}`))];
    const stored=await hydrateEntry(await sqlite.newest(keys));
    if(stored?.scope===scope)return {...stored,key};
  }
  const exact=await getEntry(key);
  const full=complete?await getEntry(`${scope}\n${complete}`):undefined;
  return full&&(!exact||full.savedAt>exact.savedAt)?{...full,key}:exact;
}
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
const refreshing = new Map<string, Promise<unknown>>();
const attempted = new Map<string, number>();
let refreshTail = Promise.resolve();
let bulkSync = 0;
// Serialize bulk sync with opportunistic cache updates. Foreground cache hits
// never wait on this queue; explicit uncached user queries are still allowed.
export async function beginBulkSync(): Promise<() => void> {
  bulkSync++;
  await refreshTail;
  return () => {bulkSync=Math.max(0,bulkSync-1)};
}
export const CACHE_REFRESH_EVENT = 'go:cache-refreshed';
// These reports depend on import/dictionary revisions, not on elapsed minutes.
// Other sections (debt, photos, plans, equipment) can change independently.
const freshFor = (path: string) =>
  path.startsWith('/api/sales') || path.startsWith('/api/laska/route-sales') || path.startsWith('/api/admin/dictionaries/products')
    ? OFFLINE_MAX_AGE : 60 * 60_000;
// Local mutations must not be masked by a cached GET.
export function markSalesChanged() {
  if (android) saveSalesSettings('go-local-change', Date.now());
}
function minimumSavedAt() {
  return Math.max(readSalesSettings<number>('go-local-change') ?? 0,
    readSalesSettings<{ since: number }>('history-batch-revision')?.since ?? 0);
}
export function isFreshSnapshot(path: string, savedAt: number) {
  const url=new URL(path,API_BASE_URL);
  let minimum=minimumSavedAt();
  if (android && /^\/api\/admin\/dictionaries\/(products|routes)$/.test(url.pathname)) {
    // A sales-only import does not invalidate a separately versioned catalog.
    const section = url.pathname.endsWith('/products') ? 'products' : 'routes';
    const pack = readSalesSettings<{versions?: Record<string, string>; saved: string[]}>('go-pack');
    const label = section === 'products' ? 'Товари' : 'Маршрути';
    if (pack?.versions?.[section] && pack.saved.includes(label)) {
      minimum = readSalesSettings<number>('go-local-change') ?? 0;
      return savedAt >= minimum && savedAt <= Date.now() && Date.now() - savedAt < 7 * 86400000;
    }
  }
  if (android && url.pathname==='/api/sales/route-history' &&
      url.searchParams.get('view')==='details' &&
      url.searchParams.get('groupingFields')==='group,subgroup,tm,packing') {
    const checkpoint=readHistoryCheckpoint(readSalesSettings<string>('history-batch-complete'));
    const revision=readSalesSettings<{revision:number}>('history-batch-revision')?.revision;
    // The completed delta validated the old SQLite rows for this window.
    if (checkpoint?.revision===revision && matchesHistoryWindow(url.toString(),checkpoint))
      minimum=readSalesSettings<number>('go-local-change')??0;
  }
  return savedAt >= minimum && savedAt <= Date.now() && Date.now() - savedAt < freshFor(url.pathname);
}
export function snapshotKey(scope: string, url: string) {
  const canonicalUrl = new URL(url, API_BASE_URL);
  canonicalUrl.searchParams.sort();
  if (canonicalUrl.pathname.startsWith('/api/laska/')) {
    for (const [k,v] of canonicalUrl.searchParams) if(v==='') canonicalUrl.searchParams.delete(k);
  }
  return `${scope}\n${canonicalUrl}`;
}

const additional = new Set([
  '/api/sales','/api/sales/summary','/api/sales/stores','/api/sales/products','/api/sales/compare','/api/sales/dates','/api/sales/hierarchy',
  '/api/motivation/state','/api/motivation/history',
  '/api/laska/calendar','/api/laska/calendar/filters','/api/laska/receivables','/api/laska/equipment/stores',
  '/api/laska/plan-targets','/api/laska/plan-targets/agents','/api/laska/plan-targets/execution','/api/laska/plan-targets/dashboard',
  '/api/laska/dictionary/price',
  '/api/admin/dictionaries/routes','/api/admin/dictionaries/products','/api/admin/dictionaries/routes/outside',
  '/api/admin/dictionaries/products/filters','/api/admin/dictionaries/routes/filters'
]);
const extraRead=(path:string)=>additional.has(path)||/^\/api\/laska\/receivables\/invoices\/\d+$/.test(path);
const cacheCategory = (path: string) => extraRead(path) ? 'sections' : path.startsWith('/api/sales/route-history') ? 'history' : path.startsWith('/api/laska/route-sales') ? 'analytics' : 'sales';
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
  catalogMemory.clear();
  attempted.clear();
  refreshing.clear();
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
  if (Date.now() - (lastPruneAt.get(category) ?? 0) >= PRUNE_INTERVAL_MS) {
    if (android) await sqlite.remove('stamp', Date.now() - OFFLINE_MAX_AGE);
    else await db.entries.where('savedAt').below(Date.now() - OFFLINE_MAX_AGE).delete();
    const all: Pick<OfflineEntry, 'key' | 'bytes'>[] = [];
    await eachEntry(item => {
      try {
        if (cacheCategory(new URL(item.key.slice(item.scope.length + 1)).pathname) === category) all.push({ key: item.key, bytes: item.bytes });
      } catch { /* Ignore malformed legacy keys. */ }
    });
    if(category==='history') all.sort((a,b)=>Number(a.key.includes('/route-history/catalog/'))-Number(b.key.includes('/route-history/catalog/')));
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
  scope: string, entries: Array<{ url: string; data: unknown }>, signal: AbortSignal, catalogItems?: HistoryItem[],
): Promise<void> {
  const started = generation;
  const current = () => !signal.aborted && generation === started && salesOfflineScope() === scope;
  if (!current()) throw new DOMException('Запит скасовано', 'AbortError');
  const savedAt = Date.now();
  const catalogKey = catalogItems ? `${scope}\n${new URL('/api/sales/route-history/catalog/'+crypto.randomUUID(),API_BASE_URL)}` : null;
  const records = entries.map(({ url, data }) => {
    const parsed = new URL(url);
    if (parsed.origin !== new URL(API_BASE_URL).origin || parsed.pathname !== '/api/sales/route-history' ||
        parsed.searchParams.get('view') !== 'details') throw new Error('Некоректний ключ історії');
    parsed.searchParams.sort();
    if (catalogKey && data && typeof data === 'object') data = {...data,goCatalogKey:catalogKey};
    const bytes = new Blob([JSON.stringify(data)]).size;
    if (bytes > 8 * 1024 * 1024) throw new Error('Звіт завеликий для збереження');
    return { key: `${scope}\n${parsed}`, scope, savedAt, data, bytes };
  });
  if(catalogKey && catalogItems) records.push({key:catalogKey,scope,savedAt,data:catalogItems,bytes:new Blob([JSON.stringify(catalogItems)]).size});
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
  const key = snapshotKey(scope, url);
  // Coalesce background refreshes by exact scoped key. A detached request must
  // never publish after logout or a change of company.
  const refreshLater = (entry: OfflineEntry) => {
    if (bulkSync || isFreshSnapshot(completeHistoryDetailUrl(url)??url, entry.savedAt) || refreshing.has(key) ||
        Date.now() - (attempted.get(key) ?? 0) < 60_000) return;
    attempted.set(key, Date.now());
    if (attempted.size > 500) attempted.delete(attempted.keys().next().value!);
    const job = refreshTail.then(async () => {
      if (bulkSync || !isCurrent() || !navigator.onLine) return;
      const latest = await (pathname==='/api/sales/route-history' ? historyEntry(scope,url,key) : getEntry(key)).catch(() => undefined);
      if (latest && isFreshSnapshot(completeHistoryDetailUrl(url)??url, latest.savedAt)) return;
      try {
        await offlineSalesGet<T>(path, url, headers, undefined, parse, true);
        const status = statuses.get(`${scope}\n${canonicalPath(url)}`);
        if (isCurrent() && status?.source === 'network' && !status.storageFailed)
          window.dispatchEvent(new CustomEvent(CACHE_REFRESH_EVENT, { detail: pathname }));
      } catch (error) {
        const status = error && typeof error === 'object' && 'status' in error ? Number(error.status) : 0;
        if ((status === 401 || status === 403) && salesOfflineScope() === scope)
          window.dispatchEvent(new Event('soda:session-expired'));
      }
    });
    refreshing.set(key, job);
    refreshTail = job.catch(() => {});
    void job.finally(() => { if (refreshing.get(key) === job) refreshing.delete(key); }).catch(() => {});
  };
  // History is imported at most daily. Reuse today's IndexedDB snapshot for
  // identical parameters instead of issuing repeat online requests.
  if (!forceRefresh && pathname === '/api/sales/route-history' && navigator.onLine && !signal?.aborted) {
    const existing = await historyEntry(scope,url,key).catch(() => undefined);
    const kyivDay = (time: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit' }).format(time);
    const minSavedAt = minimumSavedAt();
    if (isCurrent() && !signal?.aborted && existing?.scope === scope && existing.savedAt <= Date.now() && (android ? isFreshSnapshot(completeHistoryDetailUrl(url)??url,existing.savedAt) : existing.savedAt >= minSavedAt && kyivDay(existing.savedAt) === kyivDay(Date.now()))) {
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
        existing.savedAt >= minimumSavedAt() && existing.savedAt <= now && now - existing.savedAt < 5 * 60_000 && day(existing.savedAt) === day(now)) {
      statuses.set(`${scope}\n${canonicalPath(url)}`, { source: 'device', savedAt: existing.savedAt });
      emit();
      return existing.data as T;
    }
  }
  return cachedRead<T>({
    key, scope, signal, isCurrent,
    preferCache: android && !forceRefresh ? entry => refreshLater(entry) : undefined,
    acceptPreferred: entry => entry.savedAt >= (readSalesSettings<number>('go-local-change') ?? 0),
    isOffline: () => navigator.onLine === false,
    storage: {
      get: async key => {
        if (pathname==='/api/sales/route-history') return historyEntry(scope,url,key);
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
