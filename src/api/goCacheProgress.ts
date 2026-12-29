import { readSalesSettings, saveSalesSettings, salesOfflineScope } from './salesOffline';
import type { CacheProgress } from '../utils/goCacheProgress';

export const CACHE_PROGRESS_EVENT = 'go:cache-progress';
let live: { scope: string; value: CacheProgress } | undefined;

export function getCacheProgress(): CacheProgress | undefined {
  const scope=salesOfflineScope();
  if(!scope) return;
  if(live?.scope===scope) return live.value;
  const saved=readSalesSettings<CacheProgress>('go-cache-progress');
  if(saved && saved.status!=='busy') return saved;
  if(readSalesSettings<number>('go-ready')) return {status:'done',percent:100,label:''};
}
export function publishCacheProgress(scope:string, value:CacheProgress) {
  if(salesOfflineScope()!==scope) return;
  live={scope,value};
  if(value.status!=='busy') saveSalesSettings('go-cache-progress',value);
  window.dispatchEvent(new Event(CACHE_PROGRESS_EVENT));
}
export function clearLiveCacheProgress(scope:string) {
  if(live?.scope===scope) {
    live=undefined;
    if(salesOfflineScope()===scope)window.dispatchEvent(new Event(CACHE_PROGRESS_EVENT));
  }
}
