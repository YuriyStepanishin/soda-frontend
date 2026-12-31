import { calendarParameters } from './calendarPack';
import { android } from './androidSales';
import { syncExecution } from './syncExecution';
import { sectionVersions, type ServerRevision, type SectionVersions } from './offlineRevision';
import {preparePack} from './offlinePack';
import {clearLiveCacheProgress,publishCacheProgress} from './goCacheProgress';
import {cacheProgressPercent,type CachePhase,type CacheProgress} from '../utils/goCacheProgress';
import { LocalNotifications } from '@capacitor/local-notifications';
import { apiGet } from './client';
import { getAuthSession } from './auth';
import { API_BASE_URL } from './config';
import { readSalesSettings, saveSalesSettings, savedSalesResponse, savedSalesRequests, salesOfflineScope, setHistorySyncStatus, saveHistoryBatch, clearSalesOffline, beginBulkSync } from './salesOffline';
import { historyDetailRequests, historyDetailBatches, splitHistoryBatch, type HistoryBatch } from '../utils/historyOfflineRequests';
import {readHistoryCheckpoint, matchesHistoryWindow, newestWindowStamp, canReuseHistory} from '../utils/historyDelta';
import { refreshSalesQueue } from '../utils/backgroundSalesQueue';

// Only a manual request opts a new device into full offline storage.
export function startBackgroundSalesSync(): () => void {
  const scope = salesOfflineScope();
  if (!scope) return () => {};
  let active: AbortController | null = null;
  let stopped = false;
  let manualPending = false;
  let fullSyncRunning = false;
  const dayInKyiv = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  let lastAttemptAt = 0;
  const pollInterval = 15 * 60_000;
  type Revision = { revision: number; since: number };
  const isCurrent = () => !stopped && salesOfflineScope() === scope && navigator.onLine;
  const run = async (manual=false) => {
    if (active) { if (manual && !fullSyncRunning) manualPending = true; return; }
    if (!isCurrent() || (!manual && Date.now() - lastAttemptAt < 30_000)) return;
    const user = getAuthSession()?.user;
    if (!user) return;
    const tenant = user.role === 'admin' ? localStorage.getItem('activeTenant') : user.tenant;
    const history = readSalesSettings<{ department?: string; agent?: string }>('history');
    const agent = user.role === 'agent' ? user.representative : history?.agent;
    const date = dayInKyiv();
    const filterKey = JSON.stringify([date, agent || '', history?.department || '']);
    const completed = readSalesSettings<string>('history-batch-complete');
    const checkpoint = readHistoryCheckpoint(completed);
    const localChange = readSalesSettings<number>('go-local-change') ?? 0;
    const prior = readSalesSettings<Revision>('history-batch-revision');
    const completeKey = (revision: number) => JSON.stringify([filterKey, revision]);
    lastAttemptAt = Date.now();
    const controller = new AbortController();
    active = controller;
    fullSyncRunning = manual;
    const signalState = (state:string) => {
      if(!stopped && salesOfflineScope()===scope) window.dispatchEvent(new CustomEvent('go:sync',{detail:state}));
    };
    if (manual) signalState('busy');
    const withPack=tenant==='laska'&&['admin','manager','agent','supervisor'].includes(user.role);
    let currentProgress:CacheProgress={status:'busy',percent:0,label:'Перевірка даних'};
    const reportProgress=(phase:CachePhase,label:string,completed=0,total=0)=>{
      if(stopped||controller.signal.aborted||salesOfflineScope()!==scope)return;
      currentProgress={status:'busy',percent:Math.max(currentProgress.percent,cacheProgressPercent(phase,withPack,completed,total)),label,completed,total};
      publishCacheProgress(scope,currentProgress);
    };
    if (manual) publishCacheProgress(scope,currentProgress);
    let done=false;
    let releaseBulk: (()=>void)|undefined;
    try {
      if (manual || (android && tenant === 'laska')) releaseBulk = await beginBulkSync();
      if (!isCurrent() || controller.signal.aborted) return;
      // Validate JWT against the live backend; no secret or token is cached in IndexedDB.
      await apiGet('/api/auth/session', { authenticated: true,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]) });
      const syncSections = android && tenant === 'laska' &&
        ['admin', 'manager', 'agent', 'supervisor'].includes(user.role);
      const readRevision = () => apiGet<ServerRevision>(
        syncSections ? '/api/sales/revision?offline=1' : '/api/sales/revision',
        { authenticated: true, networkOnly: true,
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]) });
      let versions: SectionVersions | undefined;
      let snapshot = prior;
      if (tenant === 'laska' || tenant === 'olgatorg') {
        const response = await readRevision();
        if (!isCurrent() || response?.success !== true || !Number.isSafeInteger(response.revision)) return;
        if (syncSections) versions = sectionVersions(response, date);
        snapshot = prior?.revision === response.revision ? prior : { revision: response.revision, since: prior ? Date.now() : 0 };
        saveSalesSettings('history-batch-revision', snapshot);
        if (prior && response.revision > prior.revision) {
          saveSalesSettings('go-news',Date.now());
          if (!syncSections) window.dispatchEvent(new Event('go:new-data'));
          if (readSalesSettings<boolean>('go-alerts')) {
            void LocalNotifications.schedule({notifications:[{id:101,title:'SODA GO',body:'Є нові дані продажів або довідників. Відкрийте застосунок для перегляду.'}]}).catch(()=>{});
          }
        }
      }
      let packComplete = !syncSections;
      let refreshSavedHistory = false;
      if (syncSections) {
        if (!versions) return;
        if (manual) reportProgress('check', 'Виконання');
        const territories = await syncExecution(scope, controller.signal, versions.execution,
          async () => sectionVersions(await readRevision(), dayInKyiv())?.execution, manual);
        if (!isCurrent()) return;
        // Use the last successful download to retry interrupted imports on the next check.
        refreshSavedHistory = Boolean(checkpoint && snapshot && completed !== completeKey(snapshot.revision));
        if (manual || readSalesSettings('go-pack')) {
          const previous = readSalesSettings<{versions?: SectionVersions; failed?: string[]; label?: string; time: number}>('go-pack');
          packComplete = true;
          if (manual || previous?.label || previous?.failed?.length ||
              JSON.stringify(previous?.versions) !== JSON.stringify(versions) ||
              (previous && Date.now() - previous.time > 86400000)) {
            packComplete = await preparePack(controller.signal, date, versions, territories,
              manual ? (label, completed, total) => reportProgress('pack', label, completed, total) : undefined);
            if (!manual && isCurrent()) window.dispatchEvent(new Event('go:new-data'));
          }
        }
      }
      if (!manual && !refreshSavedHistory) { done = packComplete; return; }
      if (refreshSavedHistory && !manual) {
        fullSyncRunning = true;
        manualPending = false;
        signalState('busy');
      }
      if (!isCurrent()) return;
      reportProgress('prepare','Підготовка історії');
      const priority = new Map<string,number>();
      if (tenant==='laska' && user.role!=='brand_manager') {
        try {
          const params = await calendarParameters(getAuthSession()?.email ?? '', user.role,
            path => apiGet(path, { authenticated: true, signal: controller.signal }));
          for(let i=0;i<2;i++){
            const day=new Date(Date.parse(date)+i*86400000).toISOString().slice(0,10);
            params.set('date',day);
            const result=await apiGet<{stores:{store_code:string}[]}>('/api/laska/calendar?'+params,
              {authenticated:true,signal:controller.signal,forceRefresh:true});
            for(const row of result.stores) if(!priority.has(row.store_code)) priority.set(row.store_code,i);
          }
        } catch { if(controller.signal.aborted)return; }
      }
      if (!isCurrent()) return;
      const base = new URL(API_BASE_URL);
      const defaults: URL[] = [];
      const lists: URL[] = [];
      for (const period of ['4weeks', '4months']) {
        const url = new URL('/api/sales/route-history', base);
        url.searchParams.set('period', period);
        url.searchParams.set('asOfDate', date);
        // Admin tenant is selected separately; derive it from the scoped session.
        url.searchParams.set('groupingFields', tenant === 'olgatorg' ? 'tm' : 'group');
        if (tenant === 'laska') url.searchParams.set('view', 'stores');
        if (agent) url.searchParams.set('ta', agent);
        if (history?.department) url.searchParams.set('department', history.department);
        defaults.push(url);
        if (tenant === 'laska') lists.push(url);
      }
      const freshToday = (savedAt: number) => savedAt >= (snapshot?.since ?? 0) && savedAt <= Date.now() && new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(savedAt)) === date;
      // Old report/filter combinations are refreshed on use, not replayed daily.
      const requests: Array<{url:string;savedAt:number}> = [];
      for (const url of defaults) {
        if (!lists.includes(url)) requests.unshift({ url: url.toString(), savedAt: 0 });
      }
      const read = async (url: string, signal: AbortSignal, forceRefresh = true) => {
        const request = new URL(url);
        return apiGet(`${request.pathname}${request.search}`, { authenticated: true, signal, forceRefresh });
      };
      const primaryComplete = await refreshSalesQueue({
        requests, signal: controller.signal, isCurrent,
        yieldToForeground: () => new Promise(resolve => window.setTimeout(resolve, 1000)),
        read,
      });
      // Do not mark a revision complete unless every primary response is on disk.
      const storedPrimary = await savedSalesRequests();
      const storedPrimaryUrls = new Map(storedPrimary.map(entry => [canonicalUrl(entry.url), entry.savedAt]));
      const primaryStored = requests.every(entry => freshToday(storedPrimaryUrls.get(canonicalUrl(entry.url)) ?? 0));
      // Discover every store, including cards the user has never opened.
      const details = new Map<string, { url: string; savedAt: number }>();
      const copies = new Map((await savedSalesRequests()).map(entry => [canonicalUrl(entry.url), entry.savedAt]));
      const reused = new Set<string>();
      for (const list of lists) {
        if (!isCurrent() || controller.signal.aborted) return;
        const listKey = canonicalUrl(list.toString());
        const cachedToday = freshToday(copies.get(listKey) ?? 0);
        const response = ((cachedToday ? await savedSalesResponse<{ data?: { stores: Array<{ code?: string }> }; stores?: Array<{ code?: string }> }>(list.toString(), 31 * 24 * 60 * 60 * 1000) : null) ?? await read(list.toString(), controller.signal, !cachedToday)) as { data?: { stores: Array<{ code?: string }> }; stores?: Array<{ code?: string }> };
        const savedList = (await savedSalesRequests()).find(entry => canonicalUrl(entry.url) === listKey);
        if (!savedList || !freshToday(savedList.savedAt)) throw new Error('Не вдалося оновити список ТТ');
        // Use the last COMPLETED snapshot, not the revision seen during a
        // background session check. Missing revision metadata is fail-closed.
        let delta: {complete:boolean;codes?:string[]}|undefined;
        if (snapshot && checkpoint && matchesHistoryWindow(list.toString(),checkpoint)) {
          if (checkpoint.revision === snapshot.revision) delta={complete:true,codes:[]};
          else if (checkpoint.revision < snapshot.revision) {
            const changes = new URL(list);
            changes.searchParams.set('sinceRevision',String(checkpoint.revision));
            changes.searchParams.set('targetRevision',String(snapshot.revision));
            try { delta=(await read(changes.toString(),controller.signal) as {delta?:{complete:boolean;codes?:string[]}}).delta; }
            catch { /* Unknown change set: refresh, never silently skip. */ }
          }
        }
        for (const url of historyDetailRequests(list.toString(), response.data?.stores ?? response.stores ?? [])) {
          const savedAt = newestWindowStamp(url,copies);
          const currentStamp = freshToday(savedAt) && savedAt>=localChange;
          const keep = !currentStamp && canReuseHistory(url,savedAt,checkpoint,delta,localChange);
          if (keep) reused.add(url);
          details.set(url, { url, savedAt: currentStamp || keep ? savedAt : 0 });
        }
      }
      if (!history && !readSalesSettings('history')) saveSalesSettings('history', { department: '', agent: '', period: 'weeks', groupingFields: ['group'], asOfDate: date });
      let count = [...details.values()].filter(entry => entry.savedAt > 0).length;
      const update = (running: boolean) => {
        if (isCurrent()) {
          setHistorySyncStatus({ completed: count, total: details.size, running, savedAt: Date.now() });
          reportProgress('history','Історія ТТ',count,details.size);
        }
      };
      update(true);
      // All authorized outlets remain available offline. Download up to 25
      // outlets per query, preserving selected route/agent/department/period.
      const rank=(url:string)=>priority.get(new URL(url).searchParams.get('storeCode')||'')??2;
      const pending=[...details.values()].filter(entry=>!entry.savedAt).map(entry=>entry.url);
      const batches=[0,1,2].flatMap(n=>historyDetailBatches(pending.filter(url=>rank(url)===n)));
      const retries=new Set<string>();
      let detailsComplete = true;
      try {
        for (const batch of batches) {
          if (!isCurrent() || controller.signal.aborted) { detailsComplete = false; break; }
          await new Promise(resolve => window.setTimeout(resolve, 250));
          if (!isCurrent() || controller.signal.aborted) { detailsComplete = false; break; }
          const batchController = new AbortController();
          const abort = () => batchController.abort();
          controller.signal.addEventListener('abort', abort, { once: true });
          const timeout = window.setTimeout(abort, 90_000);
          try {
            const response = await read(batch.url, batchController.signal) as HistoryBatch;
            await saveHistoryBatch(scope, splitHistoryBatch(response, batch.details, true), batchController.signal, response.catalogItems);
            count += batch.details.length;
            update(true);
          } catch (error) {
            const status = error && typeof error === 'object' && 'status' in error ? Number(error.status) : 0;
            if (status === 401 || status === 403) {
              controller.abort();
              await clearSalesOffline();
              detailsComplete = false;
              break;
            }
            if (status === 404) { detailsComplete = false; break; }
            if (!retries.has(batch.url) && !controller.signal.aborted && (status===0 || status===408 || status===429 || status>=500)) {
              retries.add(batch.url);
              batches.push(batch);
              if (status===429) await new Promise(resolve=>window.setTimeout(resolve,5000));
              continue;
            }
            // Never replace valid history with partial/failed packages. Resume
            // only missing entries when the device reconnects.
            detailsComplete = false;
          } finally {
            window.clearTimeout(timeout);
            controller.signal.removeEventListener('abort', abort);
          }
        }
      } finally { update(false); }
      reportProgress('verify','Перевірка кешу');
      const finalCopies = new Map((await savedSalesRequests()).map(entry => [canonicalUrl(entry.url), entry.savedAt]));
      const detailsStored = [...details.keys()].every(url => {
        const savedAt = newestWindowStamp(url,finalCopies);
        return reused.has(url) ? savedAt>0 : freshToday(savedAt)&&savedAt>=localChange;
      });
      // Do not commit a checkpoint if an import landed mid-download.
      if (snapshot && tenant==='laska') {
        const end = await apiGet<{success:boolean;revision:number}>('/api/sales/revision',{authenticated:true,signal:controller.signal});
        if (!end.success || end.revision!==snapshot.revision) return;
      }
      if (isCurrent() && primaryComplete && primaryStored && detailsComplete && detailsStored) {
        done=packComplete;
        if (tenant === 'laska' && snapshot) saveSalesSettings('history-batch-complete', completeKey(snapshot.revision));
        else saveSalesSettings('history-sync-complete-day', date);
      }
    } catch { /* Background refresh must not interrupt the user's work. */ }
    finally {
      releaseBulk?.();
      active = null;
      const publishResult = fullSyncRunning;
      fullSyncRunning = false;
      // An automatic history refresh must not conceal a previously incomplete
      // explicitly requested offline pack.
      const priorPack=readSalesSettings<{label?:string;failed?:string[]}>('go-pack');
      if(!publishResult&&tenant==='laska'&&(priorPack?.label||priorPack?.failed?.length))done=false;
      if(publishResult && done && isCurrent()) saveSalesSettings('go-ready',Date.now());
      if(publishResult&&!stopped&&salesOfflineScope()===scope) {
        publishCacheProgress(scope,done&&isCurrent() ?
          {status:'done',percent:100,label:''} :
          {...currentProgress,status:'partial',label:'Оновлено частково'});
      }
      if(publishResult) signalState(done&&isCurrent()?'done':'partial');
      if (publishResult && done && isCurrent()) window.dispatchEvent(new Event('go:new-data'));
      if (manualPending && isCurrent()) { manualPending=false; void run(true); }
    }
  };
  const start = () => { void run(); };
  const visibility = () => {
    if (!navigator.onLine) active?.abort();
    else if (document.visibilityState === 'visible') start();
  };
  const manual=()=>{ void run(true); };
  window.addEventListener('go:refresh',manual);
  const timer = window.setInterval(start, pollInterval);
  const first = window.setTimeout(start, 3000);
  window.addEventListener('online', start);
  window.addEventListener('offline', visibility);
  document.addEventListener('visibilitychange', visibility);
  return () => {
    stopped = true;
    clearLiveCacheProgress(scope);
    window.clearInterval(timer);
    window.removeEventListener('go:refresh',manual);
    active?.abort();
    window.clearTimeout(first);
    window.removeEventListener('online', start);
    window.removeEventListener('offline', visibility);
    document.removeEventListener('visibilitychange', visibility);
  };
}

function canonicalUrl(value: string): string {
  const url = new URL(value);
  url.searchParams.sort();
  return url.toString();
}
