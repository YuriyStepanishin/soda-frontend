import {historyWindowUrls} from './historyOfflineRequests';

export type HistoryCheckpoint = { date:string; agent:string; department:string; revision:number };
export function readHistoryCheckpoint(value: string | null | undefined): HistoryCheckpoint | undefined {
  try {
    const [filter, revision] = JSON.parse(value ?? '');
    const [date, agent, department] = JSON.parse(filter);
    if (typeof date !== 'string' || typeof agent !== 'string' || typeof department !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isSafeInteger(revision)) return;
    return {date,agent,department,revision};
  } catch { return; }
}
export function matchesHistoryWindow(url: string, checkpoint: HistoryCheckpoint | undefined): boolean {
  if (!checkpoint) return false;
  const request = new URL(url);
  if ((request.searchParams.get('ta')||'')!==checkpoint.agent ||
      (request.searchParams.get('department')||'')!==checkpoint.department) return false;
  // Only reuse the unfiltered complete history snapshot; different filtering
  // combinations cannot be declared current by this checkpoint.
  const allowed = new Set(['period','asOfDate','groupingFields','view','storeCode','ta','department']);
  if ([...request.searchParams.keys()].some(key=>!allowed.has(key))) return false;
  return historyWindowUrls(url).some(value=>new URL(value).searchParams.get('asOfDate')===checkpoint.date);
}
export function newestWindowStamp(url: string, stamps: Map<string,number>): number {
  return Math.max(0,...historyWindowUrls(url).map(value=>stamps.get(value)??0));
}
export function canReuseHistory(url:string, stamp:number, checkpoint:HistoryCheckpoint|undefined,
  delta:{complete:boolean;codes?:string[]}|undefined, localChange:number, now=Date.now()):boolean {
  return stamp>0 && stamp>=localChange && stamp<=now && now-stamp<30*86400000 &&
    matchesHistoryWindow(url,checkpoint) && delta?.complete===true && Array.isArray(delta.codes) &&
    !delta.codes.includes(new URL(url).searchParams.get('storeCode')??'');
}
