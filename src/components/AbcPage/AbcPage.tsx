import { useEffect, useMemo, useState } from 'react';
import { apiGet } from '../../api/client';
import SectionIcon from '../AppShell/SectionIcon';
import { classify, type Sale, type Metric } from './abc';
import s from './AbcPage.module.css';

const fields = [
  ['department','departments','Відділ'], ['agent','agents','Торговий агент'],
  ['route','routes','Маршрут'], ['group','groups','Група'],
  ['subgroup','subgroups','Підгрупа'], ['tm','brands','ТМ'], ['product','products','Товар'],
] as const;
const modes: Record<string,string> = {
  product:'Товари', store:'Торгові точки', group:'Групи', subgroup:'Підгрупи',
  brand:'ТМ', agent:'Торгові агенти', department:'Відділи', route:'Маршрути',
};
const units = { amount:'грн', weight:'кг', quantity:'шт' };
const number = new Intl.NumberFormat('uk-UA',{maximumFractionDigits:2});
const percent = new Intl.NumberFormat('uk-UA',{style:'percent',maximumFractionDigits:1});
type Filters = Record<string,string>;
type Report = { filters: Filters; mode: string; metric: Metric };
type Options = Record<string,string[]>;

function initial(): Report {
  const today = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Kyiv'}).format(new Date());
  return { filters:{dateFrom:today.slice(0,8)+'01',dateTo:today}, mode:'product', metric:'amount' };
}
function query(filters: Filters) {
  const result: Filters = { abc:'1' };
  for (const [key,value] of Object.entries(filters)) {
    if (value) result[key] = ['tm','group','subgroup','product','route'].includes(key)
      ? JSON.stringify([value]) : value;
  }
  return result;
}

export default function AbcPage() {
  const [applied, apply] = useState(initial);
  const [draft, edit] = useState(applied);
  const [open, toggle] = useState(false);
  const [options, setOptions] = useState<Options>({});
  const [filterState, setFilterState] = useState('');
  const [rows, setRows] = useState<Sale[]>([]);
  const [status, setStatus] = useState('Завантаження…');
  const [letter, select] = useState('');
  const [search, find] = useState('');
  const [limit, show] = useState(50);
  const [retry, reload] = useState(0);
  const { filters, mode, metric } = applied;
  const valid = draft.filters.dateFrom && draft.filters.dateTo && draft.filters.dateFrom <= draft.filters.dateTo;
  const [refresh, refreshReport] = useState(0);

  useEffect(() => {
    if (!open || !valid) return;
    const ctrl = new AbortController();
    setFilterState('Завантаження…');
    const timer = setTimeout(() => {
      apiGet<Options>('/api/sales/filters', {authenticated:true,query:query(draft.filters),signal:ctrl.signal})
        .then(data => {
          if (ctrl.signal.aborted) return;
          setOptions(data);
          setFilterState('');
        }).catch(() => { if (!ctrl.signal.aborted) setFilterState('Не вдалося завантажити фільтри'); });
    },200);
    return () => {clearTimeout(timer); ctrl.abort();};
  },[draft.filters,open,valid,retry]);

  useEffect(() => {
    const params = {...query(filters),reportBy:mode};
    const ctrl = new AbortController();
    setStatus('Завантаження…');
    apiGet<{rows:Sale[]}>('/api/sales/report',{authenticated:true,signal:ctrl.signal,query:params})
      .then(data => {
        if (ctrl.signal.aborted) return;
        if (!Array.isArray(data.rows) || data.rows.some(row =>
          !Object.keys(units).every(k => Number.isSafeInteger(Math.round(Number(row[k as Metric])*100)))
        )) throw new Error();
        setRows(data.rows);
        setStatus('');
      }).catch(() => { if (!ctrl.signal.aborted) setStatus('Не вдалося отримати продажі'); });
    return () => ctrl.abort();
  },[filters,mode,refresh]);

  function change(key:string,value:string) {
    const next = {...draft.filters,[key]:value};
    for (const [child] of fields.slice(fields.findIndex(([id]) => id === key)+1)) delete next[child];
    edit({...draft,filters:next});
  }
  const report = useMemo(() => classify(rows,metric),[rows,metric]);
  const visible = report.ranked.filter(row => (!letter || row.letter === letter)
    && row.label.toLowerCase().includes(search.trim().toLowerCase()));
  const format = (v:number) => number.format(v/100);
  const share = (v:number) => percent.format(report.total ? v/report.total : 0);
  const summary = [filters.dateFrom, filters.dateTo].map(d=>d.split('-').reverse().join('.')).join(' – ');
  return <div className={s.page}>
    <h2><SectionIcon id="abc"/> ABC-аналіз</h2>
    <section>
      <button className={s.toggle} aria-expanded={open} onClick={() => {
        edit(applied); toggle(!open);
      }}>{open?'▾':'▸'} Фільтри</button>
      {!open && <small>{[summary,modes[mode],units[metric],...fields.map(([key])=>filters[key])].filter(Boolean).join(' · ')}</small>}
      {open && <form onSubmit={event=>{
        event.preventDefault();
        if (!valid || filterState) return;
        if (draft.metric === metric) refreshReport(refresh+1); apply({...draft}); toggle(false); select(''); find(''); show(50);
      }}>
        {['dateFrom','dateTo'].map((key,i)=><label key={key}>{i?'По':'З'}
          <input type="date" required value={draft.filters[key]} onChange={e=>change(key,e.target.value)}/>
        </label>)}
        {fields.map(([key,list,label])=><label key={key}>{label}
          <select disabled={!!filterState || !valid} value={draft.filters[key] || ''} onChange={e=>change(key,e.target.value)}>
            <option value="">Усі</option>
            {Array.from(new Set([draft.filters[key],...(options[list] || [])])).filter(Boolean).map(v=>
              <option value={v} key={v}>{v}</option>)}
          </select>
        </label>)}
        <label>Аналізувати за<select value={draft.mode} onChange={e=>edit({...draft,mode:e.target.value})}>
          {Object.entries(modes).map(([k,v])=><option key={k} value={k}>{v}</option>)}
        </select></label>
        <label>Показник<select value={draft.metric} onChange={e=>edit({...draft,metric:e.target.value as Metric})}>
          {Object.entries(units).map(([k,v])=><option key={k} value={k}>{v}</option>)}
        </select></label>
        <button className={s.primary} disabled={!valid || !!filterState}>Сформувати</button>
        <button type="button" onClick={()=>edit(initial())}>Скинути</button>
        {!valid ? <small>Перевірте дати</small> : filterState && <small>{filterState}
          {filterState.startsWith('Не') && <button type="button" onClick={()=>reload(retry+1)}>Повторити</button>}</small>}
      </form>}
    </section>
    {status ? <section role="status">{status} {status.startsWith('Не') &&
      <button onClick={()=>refreshReport(refresh+1)}>Повторити</button>}</section> : <>
    <section>
      <small>Продажі за період</small>
      <strong>{format(report.net)} {units[metric]}</strong>
      {report.excluded>0 && <small>Поза ABC — {report.excluded} позицій із нульовим або від’ємним підсумком.
        База ABC — {format(report.total)} {units[metric]}.</small>}
      {!report.total ? <p>Немає додатних продажів за вибраними умовами.</p> : <>
        <div className={s.bar}>{report.groups.map(g=><i key={g.letter} data-class={g.letter} style={{flex:g.value}}/>)}</div>
        <div className={s.cards}>{report.groups.map(g=><button key={g.letter} data-class={g.letter}
          aria-pressed={letter===g.letter} onClick={()=>{select(letter===g.letter?'':g.letter);show(50);}}>
          <b>{g.letter} {share(g.value)}</b>{format(g.value)} {units[metric]}<small>Позицій — {g.count}</small>
        </button>)}</div>
        <details><summary>Як визначено клас?</summary>За спаданням продажів. A — до 80%, B — до 95%, C — решта.
          Позиція, що перетинає межу, завершує поточний клас. Пошук і вибір класу не змінюють частки.</details>
      </>}
    </section>
    {!!report.total && <section>
      <div className={s.tools}><button onClick={()=>{select('');find('');show(50);}}>Усі класи</button>
        <input type="search" aria-label="Пошук за назвою" placeholder="Пошук за назвою" value={search}
          onChange={e=>{find(e.target.value);show(50);}}/></div>
      <small>Знайдено {visible.length} з {report.ranked.length}</small>
      <div className={s.row}><span>{modes[mode]}</span><span>{units[metric]}</span><span>Частка</span><span title="Накопичена частка">Накоп.</span></div>
      {visible.slice(0,limit).map(row=><div className={s.row} key={row.id} data-class={row.letter}>
        <span><b>{row.letter}</b> {row.label}</span><span>{format(row.value)}</span>
        <span>{share(row.value)}</span><span>{share(row.cumulative)}</span></div>)}
      {visible.length>limit && <button onClick={()=>show(limit+50)}>Показати ще</button>}
    </section>}
    </>}
  </div>;
}
