import {useState,useEffect} from 'react';
import {LocalNotifications} from '@capacitor/local-notifications';
import {readSalesSettings, saveSalesSettings, OFFLINE_STATUS_EVENT, type HistorySyncStatus} from '../../api/salesOffline';
import {CACHE_PROGRESS_EVENT,getCacheProgress} from '../../api/goCacheProgress';
import styles from './HomePage.module.css';

const readPack=()=>readSalesSettings<{saved:string[];failed:string[];label:string;time:number}>('go-pack');
const when=(n:number)=>new Date(n).toLocaleString('uk-UA',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});

function CacheRing({percent,completed,total}:{percent:number;completed?:number;total?:number}){
  return <span className={styles.cacheRing} role="progressbar" aria-label="Завантаження кешу" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r="44" className={styles.cacheTrack}/>
      <circle cx="50" cy="50" r="44" pathLength="100" strokeDasharray={percent+' 100'} transform="rotate(-90 50 50)" className={styles.cacheArc}/>
    </svg>
    <span className={styles.cacheNumber}><b>{percent}%</b>{!!total&&<small>{completed??0} із {total}</small>}</span>
  </span>;
}

export default function OfflinePanel({laska}:{laska:boolean}){
  const [pack,setPack]=useState(readPack);
  const [online,setOnline]=useState(navigator.onLine);
  const [progress,setProgress]=useState(()=>readSalesSettings<HistorySyncStatus>('history-sync'));
  const [cache,setCache]=useState(getCacheProgress);
  const [news,setNews]=useState(()=>readSalesSettings<number>('go-news'));
  const [alerts,setAlerts]=useState(()=>!!readSalesSettings<boolean>('go-alerts'));
  const [warning,setWarning]=useState('');
  const ready=readSalesSettings<number>('go-ready');
  const busy=cache?.status==='busy';
  const partial=cache?.status==='partial';
  const done=cache?.status==='done';
  useEffect(()=>{
    const packUpdate=()=>setPack(readPack());
    const connection=()=>{setOnline(navigator.onLine);setCache(getCacheProgress())};
    const update=()=>setProgress(readSalesSettings<HistorySyncStatus>('history-sync'));
    const notify=()=>setNews(readSalesSettings<number>('go-news'));
    const cacheUpdate=()=>setCache(getCacheProgress());
    const events:[string,EventListener][]=[['go:pack',packUpdate],['online',connection],['offline',connection],[OFFLINE_STATUS_EVENT,update],['go:new-data',notify],[CACHE_PROGRESS_EVENT,cacheUpdate]];
    events.forEach(([key,fn])=>window.addEventListener(key,fn));
    cacheUpdate();
    return ()=>events.forEach(([key,fn])=>window.removeEventListener(key,fn));
  },[]);
  async function toggle(){
    setWarning('');
    try{
      if(!alerts && (await LocalNotifications.requestPermissions()).display!=='granted'){
        setWarning('Дозвольте сповіщення в налаштуваннях Android');return;
      }
      saveSalesSettings('go-alerts',!alerts);setAlerts(!alerts);
    }catch{setWarning('Сповіщення Android недоступні')}
  }
  return <details className={styles.sync}>
    <summary aria-label={done?'100%, успішно. Відкрити налаштування кешу':'Стан кешу. Відкрити налаштування кешу'}>
      {(busy||partial)&&cache ? <span className={styles.cachePanel}>
        <CacheRing percent={cache.percent} completed={cache.completed} total={cache.total}/>
        <span className={styles.cacheCopy}>
          <small style={{color:online?'var(--go)':'var(--gold)'}}>{online?'● Онлайн':'● Офлайн'}</small>
          <strong>{busy?'Завантаження кешу':'Оновлено частково'}</strong>
          <span>{busy?cache.label:'Повторіть після підключення'}</span>
          {busy&&<span>Оновлення у фоні</span>}
        </span>
        <span className={styles.cacheHint}>{busy?'З додатком можна працювати':'Збережені дані доступні'}</span>
      </span>:done?<span className={styles.cacheComplete}>
        <b>100%</b><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path className={styles.cacheCheck} pathLength="1" d="m7.5 12 3 3 6-6"/></svg>
      </span>:<>{online?'● Онлайн':'○ Офлайн'} · Офлайн-дані ▾</>}
    </summary>
    <section className={styles.status} aria-label="Офлайн-дані">
      <strong role="status" style={{color:online?'var(--go)':'var(--gold)'}}>{online?'● Онлайн':'● Офлайн · збережені дані'}</strong>
      <button disabled={!online||busy} onClick={()=>window.dispatchEvent(new Event('go:refresh'))}>{busy?'Оновлення…':'Завантажити весь кеш офлайн'}</button>
      <small>Застосунок спочатку читає дані з пристрою. Повне завантаження лише вручну.</small>
      {laska && <button onClick={toggle} aria-pressed={alerts}>Сповіщення {alerts?'увімк.':'вимк.'}</button>}
      <small>{progress?.total ? 'Історія ТТ · '+progress.completed+' / '+progress.total+' · '+when(progress.savedAt) : ready?'Синхронізовано · '+when(ready):'Історія ТТ ще не підтверджена'}</small>
      {partial && <small>Дані оновлено не повністю. Спробуйте ще раз.</small>}
      {pack && <details style={{width:'100%'}}><summary>Офлайн · {pack.saved.length} розділів · {when(pack.time)}</summary>
        {pack.saved.join(' · ')}
        {!!pack.failed.length && <p>Не оновлено: {pack.failed.join(', ')}</p>}
        {pack.label&&!busy&&<p>Підготовку перервано. Повторіть збереження.</p>}
      </details>}
      {warning && <small>{warning}</small>}
      {news && <button onClick={()=>{saveSalesSettings('go-news',null);setNews(null)}}>Нові дані · {when(news)} ×</button>}
    </section>
  </details>;
}
