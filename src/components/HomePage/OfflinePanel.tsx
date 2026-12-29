import {useState,useEffect} from 'react';
import {LocalNotifications} from '@capacitor/local-notifications';
import {readSalesSettings, saveSalesSettings, OFFLINE_STATUS_EVENT, type HistorySyncStatus} from '../../api/salesOffline';
import styles from './HomePage.module.css';

const readPack=()=>readSalesSettings<{saved:string[];failed:string[];label:string;time:number}>('go-pack');
const when=(n:number)=>new Date(n).toLocaleString('uk-UA',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
export default function OfflinePanel({laska}:{laska:boolean}){
  const [pack,setPack]=useState(readPack);
  const [packing,setPacking]=useState(false);
  const [online,setOnline]=useState(navigator.onLine);
  const [state,setState]=useState('');
  const [progress,setProgress]=useState(()=>readSalesSettings<HistorySyncStatus>('history-sync'));
  const [news,setNews]=useState(()=>readSalesSettings<number>('go-news'));
  const [alerts,setAlerts]=useState(()=>!!readSalesSettings<boolean>('go-alerts'));
  const [warning,setWarning]=useState('');
  const ready=readSalesSettings<number>('go-ready');
  useEffect(()=>{
    const packUpdate=()=>{const value=readPack();setPack(value);setPacking(!!value?.label)};
    const connection=()=>{setPacking(false);setOnline(navigator.onLine);setState('')};
    const sync=(e:Event)=>setState((e as CustomEvent<string>).detail);
    const update=()=>setProgress(readSalesSettings<HistorySyncStatus>('history-sync'));
    const notify=()=>setNews(readSalesSettings<number>('go-news'));
    const events:[string,EventListener][]=[['go:pack',packUpdate],['online',connection],['offline',connection],['go:sync',sync],[OFFLINE_STATUS_EVENT,update],['go:new-data',notify]];
    events.forEach(([key,fn])=>window.addEventListener(key,fn));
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
    <summary>{online?'● Онлайн':'○ Офлайн'} · {state==='busy'?'Оновлення…':state==='partial'?'Оновлено частково':ready?'Оновлено '+when(ready):'Офлайн-дані'} ▾</summary>
    <section className={styles.status} aria-label="Офлайн-дані">
    <strong role="status" style={{color:online?'var(--go)':'var(--gold)'}}>{online?'● Онлайн':'● Офлайн · збережені дані'}</strong>
    <button disabled={!online||packing||state==='busy'} onClick={()=>window.dispatchEvent(new Event('go:refresh'))}>{packing?pack?.label+'…':'Зберегти офлайн'}</button>
    {laska && <button onClick={toggle} aria-pressed={alerts}>Сповіщення {alerts?'увімк.':'вимк.'}</button>}
    <small aria-live="polite">{progress?.total ? 'Історія ТТ · '+progress.completed+' / '+progress.total+' · '+when(progress.savedAt) : ready?'Синхронізовано · '+when(ready):'Історія ТТ ще не підтверджена'}</small>
    {state==='partial' && <small>Дані оновлено не повністю. Спробуйте ще раз.</small>}
    {state==='done' && <small>Перевірку завершено</small>}
    {pack && <details style={{width:'100%'}}><summary>Офлайн · {pack.saved.length} розділів · {when(pack.time)}</summary>
      {pack.saved.join(' · ')}
      {!!pack.failed.length && <p>Не оновлено: {pack.failed.join(', ')}</p>}
      {pack.label&&!packing&&<p>Підготовку перервано. Повторіть збереження.</p>}
    </details>}
    {warning && <small>{warning}</small>}
    {news && <button onClick={()=>{saveSalesSettings('go-news',null);setNews(null)}}>Нові дані · {when(news)} ×</button>}
  </section></details>
}
