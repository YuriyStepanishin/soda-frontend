import {useState,useEffect} from 'react';
import {LocalNotifications} from '@capacitor/local-notifications';
import {readSalesSettings, saveSalesSettings, OFFLINE_STATUS_EVENT, type HistorySyncStatus} from '../../api/salesOffline';
import styles from './HomePage.module.css';

const when=(n:number)=>new Date(n).toLocaleString('uk-UA',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
export default function OfflinePanel({laska}:{laska:boolean}){
  const [online,setOnline]=useState(navigator.onLine);
  const [state,setState]=useState('');
  const [progress,setProgress]=useState(()=>readSalesSettings<HistorySyncStatus>('history-sync'));
  const [news,setNews]=useState(()=>readSalesSettings<number>('go-news'));
  const [alerts,setAlerts]=useState(()=>!!readSalesSettings<boolean>('go-alerts'));
  const [warning,setWarning]=useState('');
  const ready=readSalesSettings<number>('go-ready');
  useEffect(()=>{
    const connection=()=>{setOnline(navigator.onLine);setState('')};
    const sync=(e:Event)=>setState((e as CustomEvent<string>).detail);
    const update=()=>setProgress(readSalesSettings<HistorySyncStatus>('history-sync'));
    const notify=()=>setNews(readSalesSettings<number>('go-news'));
    const events:[string,EventListener][]=[['online',connection],['offline',connection],['go:sync',sync],[OFFLINE_STATUS_EVENT,update],['go:new-data',notify]];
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
  return <section className={styles.status} aria-label="Офлайн-дані">
    <strong role="status" style={{color:online?'var(--go)':'var(--gold)'}}>{online?'● Онлайн':'● Офлайн · збережені дані'}</strong>
    <button disabled={!online||state==='busy'} onClick={()=>window.dispatchEvent(new Event('go:refresh'))}>{state==='busy'?'Синхронізація…':'Зберегти офлайн'}</button>
    {laska && <button onClick={toggle} aria-pressed={alerts}>Сповіщення {alerts?'увімк.':'вимк.'}</button>}
    <small aria-live="polite">{progress?.total ? 'Історія ТТ · '+progress.completed+' / '+progress.total+' · '+when(progress.savedAt) : ready?'Синхронізовано · '+when(ready):'Історія ТТ ще не підтверджена'}</small>
    {state==='partial' && <small>Дані оновлено не повністю. Спробуйте ще раз.</small>}
    {state==='done' && <small>Перевірку завершено</small>}
    {warning && <small>{warning}</small>}
    {news && <button onClick={()=>{saveSalesSettings('go-news',null);setNews(null)}}>Нові дані · {when(news)} ×</button>}
  </section>
}
