import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet, apiPutJson } from '../../api/client';
import styles from './LaskaPlanTargets.module.css';

type Metric =
  | 'grn'
  | 'kg'
  | 'pcs'
  | 'tt'
  | 'tt_from_x'
  | 'tt_from_kg'
  | 'tt_from_pcs'
  | 'tt_from_sku'
  | 'total_sku';
type Plan = {
  id: string;
  label: string;
  scope: string;
  bonusMode: 'kpi' | 'percent';
  bonus: number | null;
  metric: Metric;
  threshold: number;
  brand: string;
  displayOrder: number;
  agentPlans: Record<string, number>;
};
type Agent = { code: string | null; title: string | null; name: string; department: string };
const endpoint = '/api/laska/plan-targets';
const metrics: Record<Metric, string> = {
  grn: 'Сума, грн',
  kg: 'Вага, кг',
  pcs: 'Кількість, шт',
  tt: 'Активні ТТ',
  tt_from_x: 'ТТ від суми, грн',
  tt_from_kg: 'ТТ від ваги, кг',
  tt_from_pcs: 'ТТ від кількості, шт',
  tt_from_sku: 'ТТ від SKU',
  total_sku: 'SKU',
};
const planUnits: Record<Metric, string> = {
  grn: 'грн',
  kg: 'кг',
  pcs: 'шт',
  tt: 'ТТ',
  tt_from_x: 'ТТ',
  tt_from_kg: 'ТТ',
  tt_from_pcs: 'ТТ',
  tt_from_sku: 'ТТ',
  total_sku: 'SKU',
};

type Rates = { agents: Record<string, number>; supervisor: number | null };
export default function LaskaPlanTargets({ canEdit, execution }: { canEdit: boolean; execution: boolean }) {
  return execution ? <Execution /> : <Editor canEdit={canEdit} />;
}

function Editor({ canEdit }: { canEdit: boolean }) {
  const [rates, setRates] = useState<Rates>({ agents: {}, supervisor: null });
  const client = useQueryClient();
  const plans = useQuery({
    queryKey: ['laska-plan-targets', canEdit],
    queryFn: ({ signal }) =>
      apiGet<{ rows: Plan[]; rates?: Rates; scopes: string[] }>(endpoint, { authenticated: true, signal }),
    staleTime: 60000,
  });
  const [draft, setDraft] = useState<Plan[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [department, setDepartment] = useState('');
  const [focusId, setFocusId] = useState('');
  const [editing, edit] = useState<Plan | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (editing && !dialog.current?.open) dialog.current?.showModal();
    if (!editing) dialog.current?.close();
  }, [editing]);
  const agents = useQuery({
    queryKey: ['laska-plan-agents', 'territories'],
    queryFn: ({ signal }) =>
      apiGet<{ rows: Agent[] }>(endpoint + '/agents', {
        authenticated: true,
        signal,
      }),
    enabled: canEdit,
    staleTime: 300000,
  });
  useEffect(() => {
    if (!dirty && plans.data) {
      setDraft(plans.data.rows);
      if (plans.data.rates) setRates(plans.data.rates);
    }
  }, [plans.data, dirty]);

  const readOnlyRows = [...new Set(draft.flatMap(p => Object.keys(p.agentPlans)))].map(name =>
    ({ name, department: '', code: null, title: null }));
  const agentRows = (canEdit ? agents.data?.rows ?? [] : readOnlyRows).map(agent => ({
    ...agent, key: agent.code || agent.name, department: agent.department || 'Без відділу',
  }));
  const departments = [...new Set(agentRows.map(agent => agent.department))].sort();
  const visibleAgents = agentRows.filter(agent => !department || agent.department === department);
  const focus = draft.find(p => p.id === focusId) ?? draft[0];
  const pairScope = (scope: string) => scope === 'LIMO · 4 види вареників' ? 'LIMO' : scope;
  const focused = (p: Plan) => p.id === focus?.id || Boolean(p.scope && focus && pairScope(p.scope) === pairScope(focus.scope));
  function value(p: Plan, a: Agent) {
    return p.agentPlans[a.code || a.name] ?? p.agentPlans[a.name];
  }
  function total(p: Plan, list: Agent[]) {
    const entries = list.map(a => value(p,a)).filter(n => n != null);
    return entries.length ? format.format(entries.reduce((sum,n) => sum+n,0)) : '—';
  }
  function applyColumn(p: Plan) {
    const next = draft.filter(x => x.id !== p.id);
    next.splice(Math.max(0,p.displayOrder - 1), 0, p);
    setDraft(next.map((x,i) => ({...x, displayOrder: i+1})));
    setFocusId(p.id); setDirty(true); setMessage(''); edit(null);
  }
  function add() {
    edit({ id: crypto.randomUUID(), label: '', scope: '', bonus: null, bonusMode:'kpi',
      metric: 'kg', threshold: 0, brand: '', displayOrder: draft.length+1, agentPlans: {} });
  }
  function update(id: string, patch: Partial<Plan>) {
    setDirty(true);
    setMessage('');
    setDraft(rows =>
      rows.map(row => (row.id === id ? { ...row, ...patch } : row))
    );
  }
  function updateAgentPlan(plan: Plan, agent: Agent, value: string) {
    const agentPlans = { ...plan.agentPlans };
    const name = agent.code || agent.name;
    if (agent.code) delete agentPlans[agent.name];
    if (value === '') delete agentPlans[name];
    else agentPlans[name] = Math.max(0, Number(value) || 0);
    update(plan.id, { agentPlans });
  }

  async function save() {
    setBusy(true);
    setMessage('');
    try {
      const rows = draft.map((row, index) => {
        const agentPlans = { ...row.agentPlans };
        for (const { code, name } of agentRows) {
          if (!code || !name || agentPlans[name] === undefined) continue;
          agentPlans[code] ??= agentPlans[name];
          delete agentPlans[name];
        }
        return { ...row, agentPlans, displayOrder: index + 1 };
      });
      await apiPutJson(endpoint, { rows, rates }, { authenticated: true, tenant: 'laska' });
      client.setQueryData(['laska-plan-targets', canEdit], { rows, rates, scopes: plans.data?.scopes });
      setDirty(false);
      await client.invalidateQueries({ queryKey: ['laska-plan-targets'] });
      await client.invalidateQueries({ queryKey: ['laska-execution'] });
      setMessage('Плани збережено.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Помилка збереження');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={styles.page}>
      <h1>Планування · LASKA</h1>

      <section className={styles.panel}>
        <div className={styles.sectionHeader}>
          {canEdit && <label className={styles.department}>Відділ
            <select value={department} onChange={e => setDepartment(e.target.value)}>
              <option value="">Усі відділи</option>
              {departments.map(d => <option key={d}>{d}</option>)}
            </select>
          </label>}
          {canEdit && plans.data && <button disabled={busy} onClick={add}>+ Додати колонку</button>}
        </div>
        {plans.isLoading || (canEdit && agents.isLoading) ? <p>Завантаження…</p> : null}
        {(plans.isError || (canEdit && agents.isError)) && <button onClick={() => {
          void plans.refetch(); if (canEdit) void agents.refetch();
        }}>Не вдалося завантажити дані. Повторити</button>}
        {focus && <>
          <select className={styles.focus} aria-label="Показник" value={focus.id} onChange={e => setFocusId(e.target.value)}>
            {draft.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          <div className={styles.tableWrap}>
            <table className={styles.matrix}>
              <thead><tr><th>ПТТ · торговий</th>
                {draft.map(p => <th data-focus={focused(p)} key={p.id}>
                  {canEdit ? <button disabled={busy} onClick={() => edit({...p})} aria-label={'Редагувати ' + p.label}>
                    {p.metric === 'tt' && p.scope ? 'АКБ · ' + pairScope(p.scope) : p.label} ✎
                  </button> : p.label}
                  <small>{planUnits[p.metric]}{canEdit && p.bonus ? ' · ' + fmt(p.bonus) + (p.bonusMode === 'percent' ? '%' : ' грн') : ''}</small>
                </th>)}
              </tr></thead>
              {departments.filter(d => !department || d === department).map(d => {
                const group = visibleAgents.filter(a => a.department === d);
                return <tbody key={d}>
                  {canEdit && <tr className={styles.subtotal}><th>{d}</th>
                    {draft.map(p => <td key={p.id} data-focus={focused(p)}>{total(p, group)}</td>)}
                  </tr>}
                  {group.map(a => <tr key={a.key}><th scope="row">{a.code && <small>{a.code}</small>}{a.name || 'Без ТП'}</th>
                    {draft.map(p => <td key={p.id} data-focus={focused(p)}>
                      {canEdit ? <input type="number" aria-label={[p.label,a.key].join(' · ')}
                        min="0" step="any" inputMode="decimal" placeholder="—" disabled={busy}
                        value={value(p,a) ?? ''} onChange={e => updateAgentPlan(p,a,e.target.value)} />
                        : fmt(value(p,a))}
                    </td>)}
                  </tr>)}
                </tbody>;
              })}
              <tfoot><tr><th>Разом</th>{draft.map(p => <td key={p.id} data-focus={focused(p)}>{total(p,visibleAgents)}</td>)}</tr></tfoot>
            </table>
          </div>
          {canEdit && <p className={styles.note}>Натисніть назву колонки, щоб змінити її налаштування. Підсумки АКБ — сума планів по ТП.</p>}
        </>}
      </section>
      {canEdit && <dialog ref={dialog} onCancel={() => edit(null)} className={styles.dialog}>
        {editing && <form onSubmit={e => { e.preventDefault(); applyColumn(editing); }}>
          <h2>{draft.some(p => p.id === editing.id) ? 'Редагування колонки' : 'Нова колонка'}</h2>
          <label>Назва<input required maxLength={160} value={editing.label} onChange={e => edit({...editing,label:e.target.value})}/></label>
          <label>Номер колонки<input required type="number" min="1" max={draft.length + (draft.some(p => p.id === editing.id) ? 0 : 1)} value={editing.displayOrder || ''} onChange={e => edit({...editing,displayOrder:Number(e.target.value)})}/></label>
          <label>Відбір товарів<select value={editing.scope} onChange={e => edit({...editing,scope:e.target.value})}>
            <option value="">Усі товари</option>{plans.data?.scopes.map(s => <option key={s}>{s}</option>)}
          </select></label>
          <label>Торгова марка<input placeholder="Усі ТМ" maxLength={160} value={editing.brand} onChange={e => edit({...editing,brand:e.target.value})}/></label>
          <label>Показник<select value={editing.metric} onChange={e => edit({...editing,metric:e.target.value as Metric})}>
            {Object.entries(metrics).map(([m,label]) => <option key={m} value={m}>{label}</option>)}
          </select></label>
          {editing.metric.startsWith('tt_from') && <label>Поріг<input type="number" min="0" step="any" value={editing.threshold} onChange={e => edit({...editing,threshold:Number(e.target.value)})}/></label>}
          <label>Розрахунок бонусу<select value={editing.bonusMode} onChange={e => edit({...editing,bonus:null,bonusMode:e.target.value as Plan['bonusMode']})}>
            <option value="kpi">Ставка KPI, грн</option><option value="percent">% від суми продажів</option>
          </select></label>
          <label>Ставка, {editing.bonusMode === 'percent' ? '%' : 'грн'}<input type="number" inputMode="decimal" min="0" step="0.01"
            max={editing.bonusMode === 'percent' ? 100 : undefined} value={editing.bonus ?? ''} placeholder="Без бонусу"
            onChange={e => edit({...editing,bonus:e.target.value === '' ? null : Number(e.target.value)})}/></label>
          <div className={styles.rowActions}>
            <button type="submit" disabled={!editing.label.trim()}>Застосувати</button>
            <button type="button" onClick={() => edit(null)}>Скасувати</button>
            {draft.length > 1 && draft.some(p => p.id === editing.id) && <button type="button" className={styles.remove} onClick={() => {
              if (!window.confirm('Видалити колонку та її плани?')) return;
              setDraft(draft.filter(p => p.id !== editing.id).map((p,i) => ({...p,displayOrder:i+1})));
              edit(null); setDirty(true); setMessage('');
            }}>Видалити</button>}
          </div>
        </form>}
      </dialog>}
      {canEdit && plans.data?.rates && (
        <section className={styles.panel}>
          <h2>Відсотки від обороту</h2>
          <label>Керівник · % відділу
            <input disabled={busy} type="number" inputMode="decimal" min="0" max="100" step="0.01"
              value={rates.supervisor ?? ''} onChange={e => {
                setDirty(true); setMessage('');
                setRates({ ...rates, supervisor: e.target.value === '' ? null : Number(e.target.value) });
              }} />
          </label>
          {agents.isError && <button type="button" onClick={() => void agents.refetch()}>Повторити завантаження ТП</button>}
          <details>
            <summary>Торгові представники · % особистого обороту</summary>
            <table className={styles.agentPlans}><tbody>
              {[...new Set(agentRows.map(a => a.name).filter(Boolean))].map(name =>
                <tr key={name}><th scope="row">{name}</th><td>
                  <input aria-label={'% · ' + name} disabled={busy} type="number" inputMode="decimal"
                    min="0" max="100" step="0.01" placeholder="—" value={rates.agents[name] ?? ''}
                    onChange={e => {
                      const next = { ...rates.agents };
                      if (e.target.value === '') delete next[name];
                      else next[name] = Number(e.target.value);
                      setRates({ ...rates, agents: next }); setDirty(true); setMessage('');
                    }} />
                </td></tr>)}
            </tbody></table>
          </details>
        </section>
      )}
      {canEdit && plans.data && (
        <footer className={styles.actions}>
          <button type="button" disabled={!dirty || busy || !agents.isSuccess || !plans.data.rates || !draft.length} onClick={() => void save()}>
            {busy ? 'Зберігаємо…' : 'Зберегти всі'}
          </button>
          {message && <p role="status">{message}</p>}
        </footer>
      )}
    </section>
  );
}

type Fact = Pick<Plan, 'id' | 'label' | 'metric' | 'scope' | 'bonusMode'> & {
  target: number; actual: number | null; bonus?: number | null; revenue?: number | null;
};
type Report = {
  options: Agent[]; selected: string; facts: Fact[]; latest: string | null;
  turnover: number | null; rate: number | null; financial: boolean;
};
const format = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 2 });
const money = new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmt = (value?: number | null) => value == null ? '—' : format.format(value);
const uah = (value?: number | null) => value == null ? '—' : money.format(value);
const ratio = (f?: Fact) => !f || f.target <= 0 || f.actual == null ? null : f.actual / f.target;
const gap = (f?: Fact) => !f || f.actual == null ? null : Math.max(0, f.target - f.actual);

function groupFacts(facts: Fact[]) {
  const used = new Set<string>();
  const paired = new Map<string, Fact>();
  for (const f of facts) {
    if (!f.scope || f.metric.startsWith('tt')) continue;
    const scope = f.scope === 'LIMO' ? 'LIMO · 4 види вареників' : f.scope;
    const matches = facts.filter(a => a.scope === scope && a.metric === 'tt' && !used.has(a.id));
    if (matches.length === 1 && !matches[0].bonus) {
      used.add(matches[0].id);
      paired.set(f.id, matches[0]);
    }
  }
  return facts.filter(f => !used.has(f.id)).map(f => {
    const akb = paired.get(f.id);
    const progress = ratio(f);
    const coverage = ratio(akb);
    const percentMode = f.bonusMode === 'percent';
    const unit = !percentMode && progress != null && f.bonus != null && akb && akb.target > 0
      ? f.bonus * progress / akb.target : null;
    const earned = percentMode
      ? f.revenue == null || f.bonus == null ? null : f.revenue * f.bonus / 100
      : f.bonus == null || progress == null || (akb && coverage == null)
      ? null : f.bonus * progress * (coverage ?? 1);
    return { f, akb, progress, coverage, unit, earned };
  });
}

function Percent({ value }: { value: number | null }) {
  if (value == null) return <>—</>;
  return <span className={styles.percent} data-done={value >= 1}>
    {value >= 1 && '✓ '}{(100 * value).toFixed(1).replace('.', ',')}%
    <i><b style={{ width: Math.min(100, Math.max(0, value * 100)) + '%' }} /></i>
  </span>;
}

export function ExecutionTable({ data }: { data: Report }) {
  const [view, setView] = useState('Обсяг');
  const rows = groupFacts(data.facts);
  const paid = rows.filter(r => r.f.bonus != null && r.f.bonus > 0);
  const bonus = paid.length && paid.every(r => r.earned != null)
    ? paid.reduce((sum, r) => sum + (r.earned ?? 0), 0) : null;
  const sales = data.turnover == null || data.rate == null ? null : data.turnover * data.rate / 100;
  const total = sales == null || bonus == null ? null : sales + bonus;
  const views = data.financial ? ['Обсяг', 'АКБ', 'Бонус'] : ['Обсяг', 'АКБ'];
  return <>
    {data.financial && <section className={styles.summary} aria-label="Розрахунок винагороди">
      <div><span>Продажі × {fmt(data.rate)}%</span><strong>{uah(sales)}</strong></div>
      <div><span>Бонус KPI</span><strong>{uah(bonus)}</strong></div>
      <div><span>Разом, грн</span><strong>{uah(total)}</strong></div>
    </section>}
    <div className={styles.kpiHead}><strong>Продажі й АКБ</strong><span>Оборот {uah(data.turnover)} грн</span></div>
    <div className={styles.switcher}>{views.map(v => <button key={v} type="button"
      aria-pressed={view === v} onClick={() => setView(v)}>{v}</button>)}</div>
    <div className={styles.tableWrap}>
      <table className={styles.execution} data-view={view} aria-label="Виконання показників">
        <thead><tr><th scope="col">KPI</th>
          <th scope="col" colSpan={4} data-part="Обсяг">Обсяг продажів</th>
          <th scope="col" colSpan={4} data-part="АКБ">Активні ТТ</th>
          {data.financial && <th scope="col" colSpan={3} data-part="Бонус">Бонус, грн</th>}
        </tr><tr><th scope="col">Показник</th>
          {['Обсяг','АКБ'].map(part => ['План','Факт','%','Брак'].map(title =>
            <th scope="col" key={part+title} data-part={part}>{title}</th>))}
          {data.financial && ['Ставка','Факт','1 ТТ'].map(title =>
            <th scope="col" key={title} data-part="Бонус">{title}</th>)}
        </tr></thead>
        <tbody>{rows.map(({ f, akb, progress, coverage, unit, earned }) =>
          <tr key={f.id}>
            <th scope="row">{f.label}<small>{planUnits[f.metric]}{f.scope === 'LIMO' && akb ? ' · АКБ 4 видів вареників' : ''}</small></th>
            <td data-part="Обсяг">{fmt(f.target)}</td><td data-part="Обсяг"><b>{fmt(f.actual)}</b></td>
            <td data-part="Обсяг"><Percent value={progress} /></td>
            <td data-part="Обсяг">{fmt(gap(f))}</td>
            <td data-part="АКБ">{fmt(akb?.target)}</td><td data-part="АКБ"><b>{fmt(akb?.actual)}</b></td>
            <td data-part="АКБ"><Percent value={coverage} /></td>
            <td data-part="АКБ">{fmt(gap(akb))}</td>
            {data.financial && <>
              <td data-part="Бонус">{fmt(f.bonus)}{f.bonusMode === 'percent' && f.bonus != null ? '%' : ''}</td>
              <td data-part="Бонус"><b>{uah(earned)}</b></td>
              <td data-part="Бонус">{unit != null && gap(akb) === 0 ? '✓' : uah(unit)}</td>
            </>}
          </tr>)}</tbody>
      </table>
    </div>
    {rows.filter(r => r.f.bonusMode === 'percent' && r.f.bonus != null).map(({ f, earned }) =>
      <p className={styles.note} key={f.id}>{f.label} · {uah(f.revenue)} грн × {fmt(f.bonus)}% = <strong>{uah(earned)} грн</strong></p>)}
  </>;
}

function Execution() {
  const cache = useQueryClient();
  const [key, select] = useState('');
  const report = useQuery({
    queryKey: ['laska-execution', key],
    queryFn: ({ signal }) => apiGet<Report>(endpoint + '/execution?key=' + encodeURIComponent(key),
      { authenticated: true, signal }),
    staleTime: 60000,
  });
  const data = report.data;
  return <section className={styles.page}>
    <h1>Виконання · LASKA</h1>
    <section className={styles.panel}>
      <div className={styles.sectionHeader}>
        <strong>Поточний місяць · за торговим у накладній</strong>
        <button type="button" disabled={report.isFetching} onClick={() => { void report.refetch(); void cache.invalidateQueries({queryKey:["laska-execution","outlets"]}); }}>Оновити</button>
      </div>
      {report.isLoading && <p>Розраховуємо виконання…</p>}
      {report.isError && <p role="alert">Не вдалося завантажити виконання. Натисніть «Оновити».</p>}
      {data && (data.options.length ? <>
        <label className={styles.department}>ПТТ і торговий представник
          <select value={data.selected} onChange={e => select(e.target.value)}>
            {data.options.map(a => <option key={a.code || a.name} value={a.code || a.name}>
              {[a.code, a.name || 'Без активного ТП'].filter(Boolean).join(' · ')}
            </option>)}
          </select>
        </label>
        {data.latest && <p className={styles.note}>Останній продаж · {data.latest.split('-').reverse().join('.')}</p>}
        <ExecutionTable data={data} />
        <OutletReport key={data.selected} territory={data.selected} />
        {data.facts.some(f => f.actual === null) && <p>«—» означає відсутність даних продажів.</p>}
      </> : <p>Для доступних територій немає планів.</p>)}
    </section>
  </section>;
}

type Outlet = {
  name: string;
  days: string | null;
  debt: number | null;
  debtDate: string | null;
  vals: Record<string,[number,number]>;
};
const weekdays = ['ПН','ВТ','СР','ЧТ','ПТ','Без дня'];
function needs(point: Outlet, category: string) {
  const [history, actual] = point.vals[category] ?? [0,0];
  const gap = Math.max(0,history/5 - Math.max(0,actual));
  const amount = category === 'Пресерви' ? Math.ceil(gap) : Math.round(gap*100)/100;
  return {history,actual,amount};
}
function OutletReport({territory}:{territory:string}) {
  const [open,setOpen] = useState(false);
  const [day,setDay] = useState('');
  const [search,setSearch] = useState('');
  const [metric,setMetric] = useState('');
  const [debtOnly,setDebtOnly] = useState(false);
  const query = useQuery({
    queryKey:['laska-execution','outlets',territory],
    enabled:open,
    staleTime:60000,
    queryFn:({signal})=>apiGet<{outlets:Outlet[];categories:string[]}>(
      endpoint+'/execution?outlets=1&key='+encodeURIComponent(territory),{authenticated:true,signal}),
  });
  const {outlets=[], categories=[]} = query.data ?? {};
  const groups = weekdays.map(d=>({
    day:d,
    points:outlets.filter(o=>(day ? day===d && (o.days || 'Без дня').includes(day)
      : (weekdays.find(w=>o.days?.includes(w)) || 'Без дня')===d)
      && (!debtOnly || Number(o.debt)>0)
      && o.name?.toLowerCase().includes(search.toLowerCase().trim())
      && (metric ? [metric] : categories).some(c=>needs(o,c).amount>0))
  })).filter(g=>g.points.length);
  const date=outlets[0]?.debtDate;
  return <details onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary style={{cursor:'pointer',fontWeight:700}}>Звіт по ТТ · на два візити</summary>
    {query.isFetching && <p>Завантажуємо точки…</p>}
    {query.isError && <button type="button" onClick={()=>void query.refetch()}>Повторити завантаження</button>}
    {query.data && <>
      <p className={styles.note}>10 тижнів до початку місяця · борг 14+ {date ? 'на '+date.split('-').reverse().join('.') : 'без дати'}</p>
      <div style={{display:'grid',gap:8}}>
        <input aria-label="Пошук ТТ" placeholder="Пошук торгової точки" value={search} onChange={e=>setSearch(e.target.value)}/>
        <select aria-label="День маршруту" value={day} onChange={e=>setDay(e.target.value)}>
          <option value="">Усі дні</option>{weekdays.map(w=><option key={w}>{w}</option>)}
        </select>
        <select aria-label="Показник" value={metric} onChange={e=>setMetric(e.target.value)}>
          <option value="">Усі показники</option>{categories.map(c=><option key={c}>{c}</option>)}
        </select>
        <label><input type="checkbox" checked={debtOnly} onChange={e=>setDebtOnly(e.target.checked)}/> Тільки з боргом 14+</label>
      </div>
      <p><strong>ТТ з потенціалом · {groups.reduce((sum,g)=>sum+g.points.length,0)}</strong></p>
      <p className={styles.note}><span style={{color:'#ffb14b'}}>● Без покупки</span> · <span style={{color:'#64d9ff'}}>● Дозамовлення</span> · ✓ Виконано · — Немає історії</p>
      {groups.map(g=><section key={g.day}>
        <h3>{g.day} · {g.points.length} ТТ</h3>
        {g.points.map((o,i)=><article key={i} style={{border:'1px solid #365577',borderRadius:12,padding:10,marginBottom:12}}>
          <strong>{o.name}</strong>
          <p style={{margin:'6px 0 10px',color:Number(o.debt)>0?'#ff9188':undefined}}>{o.days || 'Без дня'} · 14+ {date ? uah(o.debt ?? 0)+' грн' : '—'}</p>
          <div style={{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:4}}>
            {categories.filter(c=>!metric||metric===c).map(c=>{
              const {amount,actual}=needs(o,c);
              return <div key={c} style={{textAlign:'center',padding:'6px 1px',borderRadius:7,background:'#102c50',color:'#dbeaff'}}>
                <div style={{fontSize:12}}>{c.replace(' Ласка','').replace(' Кристал','').replace(' Фрост','')}</div>
                <strong style={{color:amount ? actual>0?'#64d9ff':'#ffb14b' : actual>0?'#61dfa9':'#9cb2ca'}}>{amount ? fmt(amount)+(c==='Пресерви'?' шт':' кг') : actual>0?'✓':'—'}</strong>
              </div>;
            })}
          </div>
          <details><summary>Історія та факт</summary>
            <small>Показник · 10 тижнів · факт місяця</small>
            {categories.map(c=>{const {history,actual}=needs(o,c);return <div key={c}>{c} · {fmt(history)} · {fmt(actual)}</div>;})}
          </details>
        </article>)}
      </section>)}
    </>}
  </details>;
}
