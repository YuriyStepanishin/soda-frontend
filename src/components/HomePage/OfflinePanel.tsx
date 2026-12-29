import {useState,useEffect} from 'react';
import {LocalNotifications} from '@capacitor/local-notifications';
import {readSalesSettings, saveSalesSettings, OFFLINE_STATUS_EVENT, type HistorySyncStatus} from '../../api/salesOffline';
import {CACHE_PROGRESS_EVENT,getCacheProgress} from '../../api/goCacheProgress';
import styles from './HomePage.module.css';

const readPack=()=>readSalesSettings<{saved:string[];failed:string[];label:string;time:number}>('go-pack');
const when=(n:number)=>new Date(n).toLocaleString('uk-UA',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});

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
  return <details className={styles.headerSync}>
    <summary aria-label={done?'Кеш готовий. Відкрити налаштування кешу':'Стан кешу. Відкрити налаштування кешу'}>
      {(busy||partial)&&cache ? <span className={styles.headerPercent} role="progressbar" aria-label={busy?'Завантаження кешу':'Оновлено частково'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={cache.percent}>{cache.percent}%</span>
      :done?<span className={styles.cacheComplete}><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path className={styles.cacheCheck} pathLength="1" d="m7.5 12 3 3 6-6"/></svg></span>
      :<span className={styles.headerPercent} title="Кеш не підтверджено">○</span>}
    </summary>
    <section className={styles.status} aria-label="Офлайн-дані">
      <strong role="status" style={{color:online?'var(--go)':'var(--gold)'}}>{online?'● Онлайн':'● Офлайн · збережені дані'}</strong>
      {(busy||partial)&&cache&&<small>{cache.label} · {cache.percent}%</small>}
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
