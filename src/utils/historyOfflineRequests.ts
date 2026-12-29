export const HISTORY_DETAIL_FIELDS = 'group,subgroup,tm,packing';

// Details include every grouping dimension so any UI grouping can be rebuilt offline.
export function completeHistoryDetailUrl(value: string): string | null {
  const url = new URL(value);
  if (url.pathname !== '/api/sales/route-history' || url.searchParams.get('view') !== 'details') return null;
  const fields = (url.searchParams.get('groupingFields') || '').split(',');
  if (!fields.length || fields.some(field => !HISTORY_DETAIL_FIELDS.split(',').includes(field))) return null;
  url.searchParams.set('groupingFields', HISTORY_DETAIL_FIELDS);
  url.searchParams.sort();
  return url.toString();
}

export function historyDetailRequests(listUrl: string, stores: Array<{ code?: string }>): string[] {
  return stores.flatMap(store => {
    if (store.code == null) return [];
    const url = new URL(listUrl);
    url.searchParams.set('view', 'details');
    url.searchParams.set('storeCode', store.code);
    url.searchParams.set('groupingFields', HISTORY_DETAIL_FIELDS);
    url.searchParams.sort();
    return [url.toString()];
  });
}

export type HistoryItem = Record<string, unknown>;
export type BatchStore = { code: string; name: string; hasHistory: boolean; items: HistoryItem[] };
export type HistoryBatch = { success: boolean; periods: unknown[]; catalogItems: HistoryItem[]; stores: BatchStore[] };
export const HISTORY_BATCH_SIZE = 25;

// A batch never mixes periods, dates or authorization filters.
export function historyDetailBatches(urls: string[]): Array<{ url: string; details: string[] }> {
  const groups = new Map<string, string[]>();
  for (const detail of new Set(urls)) {
    const url = new URL(detail);
    url.pathname += '/batch';
    url.searchParams.delete('storeCode');
    url.searchParams.set('view', 'details-batch');
    url.searchParams.sort();
    const key = url.toString();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(detail);
  }
  return [...groups].flatMap(([key, details]) => {
    const batches = [];
    for (let index = 0; index < details.length; index += HISTORY_BATCH_SIZE) {
      const chunk = details.slice(index, index + HISTORY_BATCH_SIZE);
      const url = new URL(key);
      url.searchParams.set('storeCodes', chunk.map(value => new URL(value).searchParams.get('storeCode')).join(','));
      batches.push({ url: url.toString(), details: chunk });
    }
    return batches;
  });
}

// Rebuild exact detail response from stored sparse data and one shared catalog.
export function withHistoryCatalog(items: HistoryItem[], catalogItems: HistoryItem[]) {
  const keyFor = (item: HistoryItem) => JSON.stringify(HISTORY_DETAIL_FIELDS.split(',').map(field => item[field]));
  const result = [...items];
  const existing = new Set(items.map(keyFor));
  for (const item of catalogItems) {
    const key = keyFor(item);
    if (!existing.has(key)) { existing.add(key); result.push(item); }
  }
  return result;
}
export function splitHistoryBatch(batch: HistoryBatch, details: string[], compact = false) {
  if (batch?.success !== true || !Array.isArray(batch.periods) || !Array.isArray(batch.catalogItems) ||
      !Array.isArray(batch.stores)) throw new Error('Неповний пакет історії');
  const byCode = new Map(batch.stores.map(store => [String(store.code), store]));
  return details.map(url => {
    const code = new URL(url).searchParams.get('storeCode');
    const store = byCode.get(code ?? '');
    if (!store || !Array.isArray(store.items)) throw new Error('У пакеті немає торгової точки');
    const items = compact ? store.items : withHistoryCatalog(store.items,batch.catalogItems);
    return { url, data: { success: true, periods: batch.periods,
      summary: { allStores: 1, withoutHistory: store.hasHistory ? 0 : 1 },
      filters: { departments: [], agents: [], route: '' },
      stores: [{ ...store, items }] } };
  });
}
