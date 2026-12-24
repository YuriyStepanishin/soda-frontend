import { useEffect, useMemo, useState } from 'react';
import { apiGet } from '../../api/client';
import SectionIcon from '../AppShell/SectionIcon';
import { classify, type Sale, type Metric } from './abc';
import s from './AbcPage.module.css';

const fields = [
  ['department','departments','Відділ'], ['agent','agents','Торговий агент'],
  ['route','routes','Маршрут'], ['group','groups','Група'],
  ['subgroup','subgroups','Підгрупа'], ['tm','brands','ТМ'],
] as const;
const modes: Record<string,string> = {
  product:'Товари', store:'Торгові точки', group:'Групи', subgroup:'Підгрупи',
  brand:'ТМ', agent:'Торгові агенти', department:'Відділи', route:'Маршрути',
};
const units = { amount:'грн', weight:'кг', quantity:'шт', stores:'АКБ' };
const number = new Intl.NumberFormat('uk-UA',{maximumFractionDigits:2});
const percent = new Intl.NumberFormat('uk-UA',{style:'percent',maximumFractionDigits:1});
type Filters = {dateFrom:string; dateTo:string; selected:Record<string,string[]>};
type Report = { filters: Filters; mode: string; metric: Metric; views:string[]; metrics:Metric[] };
type Options = Record<string,string[]>;

function initial(): Report {
  const today = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Kyiv'}).format(new Date());
  return { filters:{dateFrom:today.slice(0,8)+'01',dateTo:today,selected:{}}, mode:'product', metric:'amount', views:['product'], metrics:['amount'] };
}
function query(filters: Filters) {
  const result: Record<string,string> = { abc:'1',dateFrom:filters.dateFrom,dateTo:filters.dateTo };
  for (const [key,values] of Object.entries(filters.selected)) {
    if (values.length) result[key] = ['agent','department'].includes(key)
      ? values.join(',') : JSON.stringify(values);
  }
  return result;
}

function toggleValue<T extends string>(values:T[], value:T) {
  return values.includes(value) ? values.filter(item=>item!==value) : [...values,value];
}

function Picker({label, items, selected, update, names, required=false}: {
  label:string; items:string[]; selected:string[]; update:(items:string[])=>void;
  names?:Record<string,string>; required?:boolean;
}) {
  const [term,setTerm] = useState('');
  const [size,setSize] = useState(60);
  const name = (v:string)=>names?.[v] ?? v;
  const visible = Array.from(new Set([...items,...selected])).filter(v=>
    name(v).toLowerCase().includes(term.trim().toLowerCase()));
  return <details className={s.picker}>
    <summary>{label}<strong>{selected.length>1 ? 'Вибрано — '+selected.length :
      selected.length ? name(selected[0]) : 'Усі'}</strong></summary>
    {selected.length>0 && <div className={s.chips}>{selected.map(v=>
      <button type="button" key={v} disabled={required && selected.length===1}
        onClick={()=>update(toggleValue(selected,v))}>{name(v)} ×</button>)}</div>}
    <div className={s.chips}>
      <button type="button" disabled={!visible.length} onClick={()=>update(term.trim()
        ? Array.from(new Set([...selected,...visible])) : [...items])}>{term.trim()?'Усі знайдені':'Усі'}</button>
      <button type="button" onClick={()=>{setTerm('');update(required ? items.slice(0,1) : []);}}>Скинути вибір</button>
    </div>
    {(items.length>7 || term) && <input type="search" aria-label={'Пошук · '+label}
      placeholder="Пошук…" value={term} onKeyDown={e=>{if(e.key==='Enter') e.preventDefault();}}
      onChange={e=>{setTerm(e.target.value);setSize(60);}}/>}
    <div className={s.options}>
      {visible.slice(0,size).map(v=><label key={v}>
        <input type="checkbox" checked={selected.includes(v)}
          disabled={required && selected.length===1 && selected.includes(v)}
          onChange={()=>update(toggleValue(selected,v))}/>{name(v)}
      </label>)}
      {!visible.length && <small>Немає збігів</small>}
      {visible.length>size && <button type="button" onClick={()=>setSize(size+60)}>Показати ще</button>}
    </div>
  </details>;
}

export default function AbcPage() {
  const [applied, apply] = useState(initial);
  const [draft, edit] = useState(applied);
  const [open, toggle] = useState(false);
  const [options, setOptions] = useState<Options>({});
  const [filterState, setFilterState] = useState('Завантаження…');
  const [activeStores, setActiveStores] = useState(0);
  const [rows, setRows] = useState<Sale[]>([]);
  const [status, setStatus] = useState('Завантаження…');
  const [letters, select] = useState<string[]>([]);
  const [search, find] = useState('');
  const [limit, show] = useState(50);
  const [retry, reload] = useState(0);
  const { filters, mode, metric } = applied;
  const valid = draft.filters.dateFrom && draft.filters.dateTo && draft.filters.dateFrom <= draft.filters.dateTo;
  const [refresh, refreshReport] = useState(0);

  useEffect(() => {
    if (!valid) return;
    const ctrl = new AbortController();
    setFilterState('Завантаження…');
    const timer = setTimeout(() => {
      apiGet<Options>('/api/sales/filters', {authenticated:true,query:{...query(draft.filters), compact:'1'},signal:ctrl.signal})
        .then(data => {
          if (ctrl.signal.aborted) return;
          setOptions(data);
          setFilterState('');
        }).catch(() => { if (!ctrl.signal.aborted) setFilterState('Не вдалося завантажити фільтри'); });
    },200);
    return () => {clearTimeout(timer); ctrl.abort();};
  },[draft.filters,valid,retry]);

  useEffect(() => {
    if (!refresh) return;
    const params = {...query(filters),reportBy:mode};
    const ctrl = new AbortController();
    setStatus('Завантаження…');
    apiGet<{rows:Sale[]; totals:{stores:number}}>('/api/sales/report',{authenticated:true,signal:ctrl.signal,query:params})
      .then(data => {
        if (ctrl.signal.aborted) return;
        if (!Array.isArray(data.rows) || data.rows.some(row =>
          !Object.keys(units).every(k => Number.isSafeInteger(Math.round(Number(row[k as Metric])*100)))
        )) throw new Error();
        setActiveStores(data.totals.stores);
        setRows(data.rows);
        setStatus('');
      }).catch(() => { if (!ctrl.signal.aborted) setStatus('Не вдалося отримати продажі'); });
    return () => ctrl.abort();
  },[filters,mode,refresh]);

  function change(key:string,values:string[]) {
    const selected = {...draft.filters.selected,[key]:values};
    edit({...draft,filters:{...draft.filters,selected}});
  }
  function switchView(mode:string,metric:Metric) {
    apply({...applied,mode,metric});
    select([]); find(''); show(50);
  }
  const report = useMemo(() => classify(rows,metric),[rows,metric]);
  const visible = report.ranked.filter(row => (!letters.length || letters.includes(row.letter))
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
      {!open && <small>{[summary,modes[mode],units[metric],...fields.map(([key,,label])=>filters.selected[key]?.length ? label+' — '+filters.selected[key].join(', ') : '')].filter(Boolean).join(' · ')}</small>}
      {open && <form onSubmit={event=>{
        event.preventDefault();
        if (!valid || filterState) return;
        refreshReport(refresh+1);
        apply({...draft,mode:draft.views[0],metric:draft.metrics[0]}); toggle(false); select([]); find(''); show(50);
      }}>
        {(['dateFrom','dateTo'] as const).map((key,i)=><label key={key}>{i?'По':'З'}
          <input type="date" required value={draft.filters[key]} onChange={e=>edit({...draft,filters:{...draft.filters,[key]:e.target.value}})}/>
        </label>)}
        {fields.map(([key,list,label])=><Picker key={key} label={label} items={options[list] || []}
          selected={draft.filters.selected[key] || []} update={values=>change(key,values)}/>)}
        <Picker label="Аналізувати за" items={Object.keys(modes)} selected={draft.views}
          names={modes} required update={views=>edit({...draft,views})}/>
        <Picker label="Показники" items={Object.keys(units)} selected={draft.metrics}
          names={units} required update={values=>edit({...draft,metrics:values as Metric[]})}/>
        <button className={s.primary} disabled={!valid || !!filterState}>Сформувати</button>
        <div className={s.chips}>
          <button type="button" onClick={()=>edit({...draft,filters:{...draft.filters,selected:{}},
            views:Object.keys(modes),metrics:Object.keys(units) as Metric[]})}>Усі</button>
          <button type="button" onClick={()=>edit(initial())}>Скинути</button>
        </div>
        {!valid ? <small>Перевірте дати</small> : filterState && <small>{filterState}
          {filterState.startsWith('Не') && <button type="button" onClick={()=>reload(retry+1)}>Повторити</button>}</small>}
      </form>}
    </section>
    {!open && applied.views.length>1 && <div className={s.chips}>{applied.views.map(v=>
      <button key={v} aria-pressed={mode===v} onClick={()=>switchView(v,metric)}>{modes[v]}</button>)}</div>}
    {!open && applied.metrics.length>1 && <div className={s.chips}>{applied.metrics.map(v=>
      <button key={v} aria-pressed={metric===v} onClick={()=>switchView(mode,v)}>{units[v]}</button>)}</div>}
    {!refresh ? (!open && <section><button className={s.primary} disabled={!!filterState}
      onClick={()=>refreshReport(1)}>Сформувати</button>
      {filterState && <small>{filterState}</small>}</section>) : open ? null : status ? <section role="status">{status} {status.startsWith('Не') &&
      <button onClick={()=>refreshReport(refresh+1)}>Повторити</button>}</section> : <>
    <section>
      {metric==='stores' ? <>
        <small>АКБ за період · унікальні ТТ із покупками</small>
        <strong>{number.format(activeStores)} ТТ</strong>
        <small>Частки ABC від суми АКБ рядків ({format(report.total)}). Одна ТТ може входити в кілька позицій.</small>
      </> : <><small>Продажі за період</small>
      <strong>{format(report.net)} {units[metric]}</strong></>}
      {report.excluded>0 && <small>Поза ABC — {report.excluded} позицій із нульовим або від’ємним підсумком.
        База ABC — {format(report.total)} {units[metric]}.</small>}
      {!report.total ? <p>Немає додатних продажів за вибраними умовами.</p> : <>
        <div className={s.bar}>{report.groups.map(g=><i key={g.letter} data-class={g.letter} style={{flex:g.value}}/>)}</div>
        <div className={s.cards}>{report.groups.map(g=><button key={g.letter} data-class={g.letter}
          aria-pressed={letters.includes(g.letter)} onClick={()=>{select(toggleValue(letters,g.letter));show(50);}}>
          <b>{g.letter} {share(g.value)}</b>{format(g.value)} {metric==='stores'?'':units[metric]}<small>Позицій — {g.count}</small>
        </button>)}</div>
        <details><summary>Як визначено клас?</summary>За спаданням показника. A — до 80%, B — до 95%, C — решта.
          Позиція, що перетинає межу, завершує поточний клас. Пошук і вибір класу не змінюють частки.</details>
      </>}
    </section>
    {!!report.total && <section>
      <div className={s.tools}><button onClick={()=>{select([]);find('');show(50);}}>Усі класи</button>
        <input type="search" aria-label="Пошук за назвою" placeholder="Пошук за назвою" value={search}
          onChange={e=>{find(e.target.value);show(50);}}/></div>
      <small>Знайдено {visible.length} з {report.ranked.length}</small>
      <div className={s.row}><span>{modes[mode]}</span><span>{units[metric]}</span><span>Частка</span></div>
      {visible.slice(0,limit).map(row=><div className={s.row} key={row.id} data-class={row.letter}>
        <span><b>{row.letter}</b> {row.label}</span><span>{format(row.value)}</span>
        <span>{share(row.value)}</span></div>)}
      {visible.length>limit && <button onClick={()=>show(limit+50)}>Показати ще</button>}
    </section>}
    </>}
  </div>;
}
