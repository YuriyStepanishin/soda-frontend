import { needs } from '../CalendarPage/routeTasks';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchOutletExecution } from '../../api/outletExecution';
import { formatQuantity } from './planFormat';
import styles from './LaskaPlanTargets.module.css';

const weekdays = ['ПН','ВТ','СР','ЧТ','ПТ','Без дня'];
export function OutletReport({territory}:{territory:string}) {
  const [open,setOpen] = useState(false);
  const [day,setDay] = useState('');
  const [search,setSearch] = useState('');
  const [metric,setMetric] = useState('');
  const query = useQuery({
    queryKey:['laska-execution','outlets',territory],
    enabled:open,
    staleTime:60000,
    queryFn: ({ signal }) => fetchOutletExecution(territory, signal),
  });
  const {outlets=[], categories=[]} = query.data ?? {};
  const groups = weekdays.map(d=>({
    day:d,
    points:outlets.filter(o=>(day ? day===d && (o.days || 'Без дня').includes(day)
      : (weekdays.find(w=>o.days?.includes(w)) || 'Без дня')===d)
      && o.name?.toLowerCase().includes(search.toLowerCase().trim())
      && (metric ? [metric] : categories).some(c=>needs(o,c).amount>0))
  })).filter(g=>g.points.length);
  return <details onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary style={{cursor:'pointer',fontWeight:700}}>Звіт по ТТ · до кінця звітного періоду</summary>
    {query.isFetching && <p>Завантажуємо точки…</p>}
    {query.isError && <button type="button" onClick={()=>void query.refetch()}>Повторити завантаження</button>}
    {query.data && <>
      <p className={styles.note}>Потенціал = продажі за 10 тижнів до початку місяця ÷ 5 мінус факт місяця.</p>
      <div style={{display:'grid',gap:8}}>
        <input aria-label="Пошук ТТ" placeholder="Пошук торгової точки" value={search} onChange={e=>setSearch(e.target.value)}/>
        <select aria-label="День маршруту" value={day} onChange={e=>setDay(e.target.value)}>
          <option value="">Усі дні</option>{weekdays.map(w=><option key={w}>{w}</option>)}
        </select>
        <select aria-label="Показник" value={metric} onChange={e=>setMetric(e.target.value)}>
          <option value="">Усі показники</option>{categories.map(c=><option key={c}>{c}</option>)}
        </select>
      </div>
      <p><strong>ТТ з потенціалом · {groups.reduce((sum,g)=>sum+g.points.length,0)}</strong></p>
      <p className={styles.note}><span className={styles.missing}>● Без покупки</span> · <span className={styles.reorder}>● Дозамовлення</span> · <span className={styles.done}>✓ Виконано</span> · 🔴 Немає історії</p>
      {groups.map(g=><section key={g.day}>
        <h3>{g.day} · {g.points.length} ТТ</h3>
        {g.points.map((o,i)=><article key={i} className={styles.outlet}>
          <strong>{o.days || 'Без дня'} · {o.name}</strong>
          <div style={{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:4}}>
            {categories.filter(c=>!metric||metric===c).map(c=>{
              const {amount,actual}=needs(o,c);
              return <div key={c} className={styles.metric}>
                <div style={{fontSize:12}}>{c.replace(' Ласка','').replace(' Кристал','').replace(' Фрост','')}</div>
                <strong className={amount ? actual>0 ? styles.reorder : styles.missing : actual>0 ? styles.done : styles.empty}>{amount ? formatQuantity(amount)+(c==='Пресерви'?' шт':' кг') : actual>0?'✓':<span role="img" aria-label="Немає історії">🔴</span>}</strong>
              </div>;
            })}
          </div>
          <details><summary>Історія та факт</summary>
            <small>Показник · 10 тижнів · факт місяця</small>
            {categories.map(c=>{const {history,actual}=needs(o,c);return <div key={c}>{c} · {formatQuantity(history)} · {formatQuantity(actual)}</div>;})}
          </details>
        </article>)}
      </section>)}
    </>}
  </details>;
}
