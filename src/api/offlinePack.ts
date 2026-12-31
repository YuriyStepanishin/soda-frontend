import { refreshExecutionReports } from './executionPack';
import {apiGet, ApiError} from './client';
import {getAuthSession} from './auth';
import {getSalesReadStatuses, salesOfflineScope, saveSalesSettings, isFreshSnapshot, readSalesSettings} from './salesOffline';
import {serial,sqlite,android} from './androidSales';

type Row=Record<string,unknown>;
type Agent={id:string;departments:string[]};
type Page={rows:Row[];total:number};
type Filters={agent?:string;department?:string;seasonal?:boolean};
const catalogMemo = new Map<string,Awaited<ReturnType<typeof sqlite.get>>>();
const indexKey=(scope:string,kind:string)=>scope+'\nhttps://soda.invalid/api/admin/dictionaries/'+kind;

export async function localCatalog(kind:string,params:URLSearchParams,signal:AbortSignal){
  const scope=salesOfflineScope();
  if(!android||!scope)return;
  const key=indexKey(scope,kind);
  let entry=catalogMemo.get(key);
  if(!entry || Date.now()-entry.savedAt>7*86400000 || (navigator.onLine&&!isFreshSnapshot('/api/admin/dictionaries/'+kind,entry.savedAt))) {
    entry=await sqlite.get(key).catch(()=>undefined);
    if(!signal.aborted && scope===salesOfflineScope() && entry){catalogMemo.set(key,entry);if(catalogMemo.size>2)catalogMemo.delete(catalogMemo.keys().next().value!);}
  }
  if(!entry||entry.scope!==scope||signal.aborted||scope!==salesOfflineScope()||
      Date.now()-entry.savedAt>7*86400000||entry.savedAt>Date.now()||
      (navigator.onLine&&!isFreshSnapshot('/api/admin/dictionaries/'+kind,entry.savedAt)))return;
  const needle=(params.get('q')||'').trim().toLocaleLowerCase('uk');
  const rows=(entry.data as Row[]).filter(row=>{
    if(kind==='routes'&&params.get('includeSeasonal')!=='true'&&row.is_seasonal)return false;
    const searchable = kind==='products' ? ['product_name'] : ['store_name','agent_name','store_code'];
    if(needle&&!searchable.some(k=>String(row[k]??'').toLocaleLowerCase('uk').includes(needle)))return false;
    for(const [k,v] of params){
      if(['q','page','pageSize','includeSeasonal'].includes(k))continue;
      if(k==='empty'){if(String(row[v]??'').trim())return false}
      else if(kind==='routes'&&k==='route_day'){
        const days=String(row[k]??'').split(',').map(d=>d.trim()).filter(Boolean);
        if(v==='__none__'?days.length>0:!days.includes(v))return false;
      } else if(v&&String(row[k]??'')!==v)return false;
    }
    return true;
  });
  const size=params.get('pageSize')==='20'?20:50, offset=(Math.max(1,Number(params.get('page'))||1)-1)*size;
  return {total:rows.length,rows:rows.slice(offset,offset+size)};
}

export async function preparePack(signal:AbortSignal,day:string,onProgress?:(label:string,completed:number,total:number)=>void){
  const scope=salesOfflineScope(),session=getAuthSession();
  if(!android||!scope||!session)return false;
  const {role}=session.user;
  if(!['admin','manager','agent','supervisor'].includes(role))return true;
  const current=()=>!signal.aborted&&navigator.onLine&&salesOfflineScope()===scope;
  const requireCurrent=()=>{if(!current())throw new DOMException('Скасовано','AbortError')};
  const read=async<T>(path:string)=>{
    requireCurrent();
    const value=await apiGet<T>(path,{authenticated:true,signal,forceRefresh:true});
    requireCurrent();
    const status=getSalesReadStatuses([path])[0];
    if(status?.source!=='network'||status.storageFailed)throw new Error('Копія недоступна');
    return value;
  };
  const tasks:[string,()=>Promise<unknown>][]=[
    ['Прайс',()=>read('/api/laska/dictionary/price')],
    ['Плани та виконання',async()=>{
      await refreshExecutionReports(read);
      await read('/api/laska/plan-targets');
      await read('/api/laska/plan-targets/dashboard?groups=1&month='+day.slice(0,7));
    }],
    ['Календар',async()=>{
      let filters:Filters={};
      try{filters=JSON.parse(localStorage.getItem(JSON.stringify(['laska-calendar-settings',session.email.trim().toLowerCase(),role]))||'{}')||{}}catch{/* defaults */}
      const q=new URLSearchParams({date:day,includeSeasonal:String(filters.seasonal===true)});
      if(role!=='agent'){
        const data=await read<{agents:Agent[]}>('/api/laska/calendar/filters?includeSeasonal='+q.get('includeSeasonal'));
        const dept=role!=='supervisor'&&filters.department&&data.agents.some(a=>a.departments.includes(filters.department!))?filters.department:'';
        const agents=data.agents.filter(a=>!dept||a.departments.includes(dept));
        const selected=agents.find(a=>a.id===filters.agent)??agents[0];
        if(!selected)throw new Error('Немає маршруту');
        q.set('agent',selected.id);if(dept)q.set('department',dept);
      }
      await read('/api/laska/calendar?'+q);
    }],
    ['Дебіторка',async()=>{
      for(let page=1;page<=500;page++){
        const data=await read<{pagination:{pages:number}}>('/api/laska/receivables?representatives=%5B%5D&statuses=%5B%22current%22%2C%22overdue%22%2C%22penalty%22%2C%22prepayment%22%5D&page='+page);
        if(page>=data.pagination.pages)return;
      }
      throw new Error('Ліміт сторінок');
    }],

    ['Обладнання',async()=>{
      for(let page=1;page<=500;page++){
        const data=await read<{hasNext:boolean}>('/api/laska/equipment/stores?presence=all&page='+page+'&pageSize=20');
        if(!data.hasNext)return;
      }
      throw new Error('Ліміт сторінок');
    }],
  ];
  for(const kind of ['routes','products'])tasks.push([kind==='routes'?'Маршрути':'Товари',async()=>{
    const path='/api/admin/dictionaries/'+kind;
    if(kind==='products')await read(path+'/filters');
    if(kind==='routes'&&role!=='agent')await read('/api/laska/photo-reports/filters');
    const rows:Row[]=[];
    for(let page=1;page<=500;page++){
      const result=await read<Page>(path+'?q=&page='+page+'&pageSize=50'+(kind==='routes'?'&includeSeasonal=true':''));
      rows.push(...result.rows);
      if(rows.length===result.total){
        if(new Set(rows.map(r=>r.id)).size!==rows.length)throw new Error('Змінені дані. Повторіть збереження.');
        const bytes=new Blob([JSON.stringify(rows)]).size;
        if(bytes>16000000)throw new Error('Завеликий довідник');
        await serial(async()=>{requireCurrent();await sqlite.save([{scope,key:indexKey(scope,kind),data:rows,savedAt:Date.now(),bytes}]);catalogMemo.delete(indexKey(scope,kind))});
        return;
      }
      if(!result.rows.length)break;
    }
    throw new Error('Неповний довідник');
  }]);
  const revision=readSalesSettings<{revision:number}>('history-batch-revision')?.revision;
  const old=readSalesSettings<{day:string;revision?:number;saved:string[];time:number;timestamps?:Record<string,number>}>('go-pack');
  const timestamps:Record<string,number>={};
  const saved:string[]=[],failed:string[]=[];
  function update(label:string){
    if(!current())return;
    if(label) onProgress?.(label,saved.length+failed.length,tasks.length);
    saveSalesSettings('go-pack',{saved,failed,label,time:Date.now(),day,revision,timestamps});
    window.dispatchEvent(new Event('go:pack'));
  }
  try{
    for(const [label,task] of tasks){
      requireCurrent();update(label);
      try{
        const stamp=old?.timestamps?.[label]??0;
        if (old?.day===day && old.revision===revision && old.saved.includes(label) && isFreshSnapshot('/api/admin/dictionaries',stamp)) timestamps[label]=stamp;
        else { await task(); timestamps[label]=Date.now(); }
        saved.push(label);
      }
      catch(e){failed.push(label);if(e instanceof ApiError&&(e.status===401||e.status===403))throw e}
    }
  }finally{update('')}
  return failed.length===0 && saved.length===tasks.length;
}
