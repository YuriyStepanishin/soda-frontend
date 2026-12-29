import {useMemo} from 'react';
import {summarizeDashboardGroups,type SalesGroup} from '../../utils/dashboardGroups';
import styles from './HomePage.module.css';

type Rep={turnover:number|null;salesGroups?:SalesGroup[]|null};
const number=new Intl.NumberFormat('uk-UA',{maximumFractionDigits:2});
export default function SalesGroupsChart({reps,turnover,loading}:{reps:Rep[];turnover:number|null;loading:boolean}){
  const summary=useMemo(()=>summarizeDashboardGroups(reps,turnover),[reps,turnover]);
  let offset=0;
  const segments=summary?.groups.filter(row=>row.share>0).map(row=>{
    const begin=offset;offset+=row.share;
    return <circle key={row.group} cx="60" cy="60" r="46" pathLength="100" fill="none" stroke={row.color} strokeWidth="20" strokeDasharray={row.share+' '+(100-row.share)} strokeDashoffset={-begin} transform="rotate(-90 60 60)"/>;
  });
  return <section className={styles.groupCard} aria-label="Продажі за товарними групами">
    <h2>Продажі за групами</h2>
    {summary&&summary.groups.length>0?<><div className={styles.groupChart}>
      <svg viewBox="0 0 120 120" role="img" aria-label="Розподіл продажів за товарними групами">
        <circle cx="60" cy="60" r="46" fill="none" stroke="var(--soda-border)" strokeWidth="20"/>
        {segments}
      </svg>
      <div className={styles.groupCenter}><small>{summary.hasReturns?'Позитивні групи':'Продажі'}</small><b>{number.format((summary.hasReturns?summary.positiveTotal:turnover??0)/1000000)} млн</b><small>грн</small></div>
    </div>
    <ul className={styles.groupLegend}>{summary.groups.map(row=><li key={row.group}>
      <i style={{background:row.color}}/><span>{row.group}</span><b>{number.format(row.amount)} ₴</b><small>{row.amount>0?row.share.toLocaleString('uk-UA',{maximumFractionDigits:1})+'%':'—'}</small>
    </li>)}</ul>
    {summary.hasReturns&&<small className={styles.groupNote}>Кільце показує частки додатних груп; від’ємні суми показані окремо. Загальний оборот враховує повернення.</small>}</>:<p className={styles.groupNote}>{loading?'Завантаження…':summary?'Немає продажів за цей місяць':'Розподіл поки недоступний. Оновіть дані, коли буде інтернет.'}</p>}
  </section>;
}
