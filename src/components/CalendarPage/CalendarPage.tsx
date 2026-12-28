import { useEffect, useRef, useState } from 'react';
import { tasksFor, type Outlet } from './routeTasks';
import { useQueries, useQuery } from '@tanstack/react-query';
import { apiGet } from '../../api/client';
import { getUserRole } from '../../config/userRoles';
import Modal from '../Navigation/Modal';
import Loader from '../Loader/Loader';
import ReceivablesPage from '../ReceivablesPage/ReceivablesPage';
import EquipmentPage from '../EquipmentPage/EquipmentPage';
import RouteHistoryPage from '../RouteHistoryPage/RouteHistoryPage';
import LaskaPhotoReports, { type LaskaReportStore } from '../LaskaPhotoReports/LaskaPhotoReports';
import CalendarStoreCard from './CalendarStoreCard';
import styles from './CalendarPage.module.css';

type Store = LaskaReportStore & {
  territory?: string;
  stop_order: number | null;
  locality_name: string | null;
  address: string;
  history_agent: string;
  has_equipment: boolean;
  average: number;
  debt: number;
  due14: number;
  due21: number;
  debt_date: string | null;
  groups: { name: string; value: number }[];
};
type RouteAgent = { id: string; name: string; departments: string[] };
type CalendarResponse = { stores: Store[] };
type Action = 'debt' | 'history' | 'equipment' | 'photo';
const kyivDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Kyiv', dateStyle: 'short' });
const dateFormat = new Intl.DateTimeFormat('uk-UA', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: '2-digit' });
const weekdayFormat = new Intl.DateTimeFormat('uk-UA', { timeZone: 'UTC', weekday: 'long' });
const currency = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH', currencyDisplay: 'code' });
const money = (value: number) => currency.format(value).replace('UAH', 'грн');

function RouteDatePicker({ date, onSelect }: { date: string; onSelect: (date: string) => void }) {
  const [useNativeField, setUseNativeField] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const selectedDate = new Date(date + 'T00:00:00Z');
  const weekday = weekdayFormat.format(selectedDate);

  useEffect(() => {
    if (useNativeField) input.current?.focus();
  }, [useNativeField]);

  function openPicker() {
    const field = input.current;
    if (field && typeof field.showPicker === 'function') {
      try {
        field.showPicker();
        return;
      } catch {
        // Fall back to the visible input when the browser blocks showPicker().
      }
    }
    setUseNativeField(true);
  }

  return (
    <div className={styles.date}>
      <h2>{weekday.charAt(0).toUpperCase() + weekday.slice(1)} {dateFormat.format(selectedDate)}</h2>
      <div className={styles.dateControl}>
        {!useNativeField && <button type="button" aria-label="Вибрати день маршруту" onClick={openPicker}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4m8-4v4M8 15h1m3 0h1m3 0h1" />
          </svg>
        </button>}
        <input ref={input} type="date" lang="uk" value={date} aria-label="Дата маршруту"
          className={useNativeField ? styles.dateInput : styles.dateAnchor}
          tabIndex={useNativeField ? undefined : -1} aria-hidden={!useNativeField || undefined}
          onChange={event => {
            const value = event.currentTarget.value;
            if (/^\d{4}-\d{2}-\d{2}$/.test(value)) onSelect(value);
          }} />
      </div>
    </div>
  );
}

type CalendarSettings = {
  department: string; agent: string; seasonal: boolean; search: string; date: string; savedDay: string;
};

function readSettings(key: string): CalendarSettings {
  const today = kyivDate.format(new Date());
  const defaults = { department: '', agent: '', seasonal: false, search: '', date: today, savedDay: today };
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (!saved || typeof saved !== 'object') return defaults;
    return {
      department: typeof saved.department === 'string' ? saved.department : '',
      agent: typeof saved.agent === 'string' ? saved.agent : '',
      seasonal: saved.seasonal === true,
      search: saved.savedDay === today && typeof saved.search === 'string' ? saved.search : '',
      date: saved.savedDay === today && typeof saved.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(saved.date)
        && Number.isFinite(Date.parse(saved.date)) ? saved.date : today,
      savedDay: today,
    };
  } catch { return defaults; }
}

export default function CalendarPage({ email }: { email: string }) {
  const key = JSON.stringify(['laska-calendar-settings', email.trim().toLowerCase(), getUserRole(email)]);
  return <CalendarView key={key} email={email} settingsKey={key} />;
}

function CalendarView({ email, settingsKey }: { email: string; settingsKey: string }) {
  const [settings, setSettings] = useState(() => readSettings(settingsKey));
  const { date, department: savedDepartment, agent: requestedAgent, seasonal: includeSeasonal, search: storeSearch } = settings;
  function updateSettings(change: Partial<CalendarSettings>) {
    setSettings(previous => ({ ...previous, ...change, savedDay: kyivDate.format(new Date()) }));
  }
  useEffect(() => {
    try { localStorage.setItem(settingsKey, JSON.stringify(settings)); } catch { /* Keep settings in memory. */ }
  }, [settingsKey, settings]);
  const [markDay, setMarkDay] = useState(() => kyivDate.format(new Date()));
  const [markedKeys, setMarkedKeys] = useState<Set<string>>(() => new Set());
  function toggleMark(key: string) {
    const next = new Set(markedKeys);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setMarkedKeys(next);
    try {
      if (next.has(key)) localStorage.setItem(key, '1');
      else localStorage.removeItem(key);
    } catch { /* Keep the mark in memory. */ }
  }
  useEffect(() => {
    let timeout: number;
    function refresh() {
      window.clearTimeout(timeout);
      const now = Date.now();
      const today = kyivDate.format(now);
      try {
        for (const key of Object.keys(localStorage)) {
          if (key?.startsWith('["laska-calendar-mark",')) {
            const [, email, date, agent, code] = JSON.parse(key);
            if (date === today && localStorage.getItem(key) === '1') {
              const id = JSON.stringify([email, date, agent, code]);
              localStorage.setItem('laska-calendar-visit:' + today + ':' + id, '1');
            }
            localStorage.removeItem(key);
          } else if (key?.startsWith('laska-calendar-visit:') && !key.startsWith('laska-calendar-visit:' + today + ':')) {
            localStorage.removeItem(key);
          }
        }
      } catch { /* An open calendar still resets its in-memory marks. */ }
      try {
        const prefix = 'laska-calendar-visit:' + today + ':';
        setMarkedKeys(new Set(Object.keys(localStorage).filter(key => key.startsWith(prefix) && localStorage.getItem(key) === '1')));
      } catch { /* Storage is optional. */ }
      setMarkDay(today);
      // Find the first instant of the next Kyiv date, including DST changes.
      let start = now;
      let end = now + 26 * 3600000;
      while (end - start > 1) {
        const middle = Math.floor((start + end) / 2);
        if (kyivDate.format(middle) === today) start = middle;
        else end = middle;
      }
      timeout = window.setTimeout(refresh, Math.max(1, end - Date.now()));
    }
    refresh();
    function onStorage(event: StorageEvent) {
      if (event.key === null || event.key.startsWith('laska-calendar-visit:')) refresh();
    }
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, []);
  const [tooltip, setTooltip] = useState<string | null>(null);
  const [active, setActive] = useState<{ action: Action; store: Store } | null>(null);
  const role = getUserRole(email);
  const canSelectDepartment = role === 'admin' || role === 'manager';
  const canSelectAgent = canSelectDepartment || role === 'supervisor';
  const day = new Date(date + 'T00:00:00Z').getUTCDay();
  const weekend = day === 0 || day === 6;
  const filters = useQuery({
    queryKey: ['laska-calendar-filters', email, role, includeSeasonal],
    queryFn: ({ signal }) => apiGet<{ agents: RouteAgent[] }>('/api/laska/calendar/filters', {
      authenticated: true,
      query: { includeSeasonal },
      signal,
    }),
    enabled: canSelectAgent,
    retry: false,
    staleTime: 5 * 60_000,
  });
  const agents = filters.data?.agents ?? [];
  const departments = [...new Set(agents.flatMap(item => item.departments))].sort((a, b) => a.localeCompare(b, 'uk'));
  const department = canSelectDepartment && departments.includes(savedDepartment) ? savedDepartment : '';
  const availableAgents = department ? agents.filter(item => item.departments.includes(department)) : agents;
  const selectedAgent = availableAgents.some(item => item.id === requestedAgent)
    ? requestedAgent : availableAgents[0]?.id ?? '';

  const data = useQuery({
    queryKey: ['laska-calendar', email, date, department, selectedAgent, includeSeasonal],
    queryFn: ({ signal }) => apiGet<CalendarResponse>('/api/laska/calendar', {
      authenticated: true,
      query: {
        date,
        includeSeasonal,
        agent: canSelectAgent ? selectedAgent : undefined,
        department: canSelectDepartment ? department || undefined : undefined,
      },
      signal,
    }),
    enabled: !weekend && (!canSelectAgent || Boolean(selectedAgent)),
    retry: false,
    staleTime: 60_000,
  });
  const stores = weekend ? [] : data.data?.stores ?? [];
  function storeMarkKey(store: Store) {
    return 'laska-calendar-visit:' + markDay + ':' + JSON.stringify([email, date, store.agent_name, store.store_code]);
  }
  const plan = stores.reduce((total, store) => ({
    sales: total.sales + store.average, debt: total.debt + store.debt,
    due14: total.due14 + store.due14, due21: total.due21 + store.due21,
  }), { sales: 0, debt: 0, due14: 0, due21: 0 });
  const markedPlan = stores.reduce((total, store) => {
    if (markedKeys.has(storeMarkKey(store))) {
      total.sales += store.average;
      total.debt += store.debt;
    }
    return total;
  }, { sales: 0, debt: 0 });
  const debtDate = stores[0]?.debt_date;
  const [onlyTasks, setOnlyTasks] = useState(false);
  const currentMonth = date.slice(0,7) === markDay.slice(0,7);
  const territories = currentMonth ? [...new Set(stores.flatMap(s => s.territory ? [s.territory] : []))] : [];
  const reports = useQueries({ queries: territories.map(territory => ({
    queryKey: ['laska-execution','outlets',territory,email,markDay],
    staleTime: 60000, retry: false,
    queryFn: async ({signal}: {signal: AbortSignal}) => {
      const report = await apiGet<{outlets: Outlet[]; categories: string[]}>(
        '/api/laska/plan-targets/execution?outlets=1&key='+encodeURIComponent(territory),
        {authenticated:true, signal});
      if (report.outlets.some(o => !o.store_code && o.days)) throw Error('Немає коду ТТ');
      return report;
    },
    select: (report: {outlets: Outlet[]; categories: string[]}) =>
      new Map(report.outlets.map(o => [o.store_code, tasksFor(o, report.categories)])),
  })) });
  const tasks = stores.map(s => s.territory
    ? reports[territories.indexOf(s.territory)]?.data?.get(s.store_code) : undefined);
  const taskStores = tasks.filter(t => t?.count).length;
  const taskCount = tasks.reduce((n,t) => n + (t?.count ?? 0),0);
  const pending = reports.some(r => r.isPending);
  const partial = reports.some(r => r.isError) || stores.some(s => !s.territory);
  const filterTasks = onlyTasks && currentMonth && !pending && !partial;
  const searchWords = storeSearch.trim().toLocaleLowerCase('uk-UA').split(/\s+/).filter(Boolean);
  const visibleStores = stores.map((store, index) => ({ store, index })).filter(({ store, index }) => {
    if (filterTasks && !tasks[index]?.count) return false;
    const text = [store.store_name, store.store_code, store.locality_name, store.address].join(' ').toLocaleLowerCase('uk-UA');
    return searchWords.every(word => text.includes(word));
  });
  const close = () => setActive(null);
  const [photoQueued, setPhotoQueued] = useState(false);

  return (
    <section className={styles.page}
      onKeyDown={event => { if (event.key === 'Escape') setTooltip(null); }}
      onPointerDown={event => { if (event.target instanceof Element && !event.target.closest('.' + styles.average)) setTooltip(null); }}>
      <div className={styles.toolbar}>
        <RouteDatePicker date={date} onSelect={value => updateSettings({ date: value })} />
        {canSelectAgent && <div className={styles.filters}>
          {canSelectDepartment && <label>Відділ
            <select value={department} disabled={!departments.length} onChange={event => {
              updateSettings({ department: event.target.value, agent: '' });
            }}>
              <option value="">Усі відділи</option>
              {departments.map(name => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>}
          <label>Торговий агент
            <select value={selectedAgent} disabled={!availableAgents.length} onChange={event => updateSettings({ agent: event.target.value })}>
              {!availableAgents.length && <option value="">{filters.isPending ? 'Завантажуємо…' : 'Немає доступних ТА'}</option>}
              {availableAgents.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
            </select>
          </label>
        </div>}
        <label className={styles.seasonalToggle}>
          <input type="checkbox" role="switch" checked={includeSeasonal} onChange={event => {
            updateSettings({ seasonal: event.target.checked, agent: selectedAgent || requestedAgent });
          }} />
          Показати сезонних клієнтів
        </label>
      </div>
      {!!stores.length && <div className={styles.plan} aria-label="План маршруту на день">
        <div>План продажів <strong>{money(plan.sales)}</strong> <span title="План позначених ТТ">(✓ {money(markedPlan.sales)})</span></div>
        <div>Борги
          <div className={styles.debtTotals}>
            <span>14+ <strong>{debtDate ? money(plan.due14) : '—'}</strong></span>
            <span>21+ <strong>{debtDate ? money(plan.due21) : '—'}</strong></span>
            <span>Загальний <strong>{debtDate ? money(plan.debt) : '—'}</strong> {debtDate && <span title="Борг позначених ТТ">(✓ {money(markedPlan.debt)})</span>}</span>
          </div>
          {debtDate && <small>Станом на {debtDate.split('-').reverse().join('.')}</small>}
        </div>
      </div>}
      {!!stores.length && <section className={styles.taskBar}>
        <strong>Завдання на день</strong>
        {!currentMonth ? <span>Виконання доступне за поточний місяць.</span> :
          pending ? <span>Завантажуємо виконання…</span> : <>
            {partial ? <span role="status">Частина даних недоступна</span> : <>
              <b>{taskStores} із {stores.length} ТТ</b>
              <b>Завдань · {taskCount}</b>
              <label className={styles.seasonalToggle}><input type="checkbox" checked={onlyTasks}
                onChange={e => setOnlyTasks(e.target.checked)} />Лише ТТ із завданнями</label>
            </>}
            <button type="button" disabled={reports.some(r => r.isFetching)}
              onClick={() => { if (partial) void data.refetch(); reports.forEach(r => void r.refetch()); }}>Оновити</button>
          </>}
      </section>}
      {!weekend && <label className={styles.storeSearch}>
        Пошук торгової точки
        <input type="search" value={storeSearch} onChange={event => updateSettings({ search: event.target.value })}
          placeholder="Назва, код або адреса" />
      </label>}
      {canSelectAgent && filters.isError && <div role="alert" className={styles.empty}>
        <p>Не вдалося завантажити фільтри календаря.</p><button type="button" onClick={() => void filters.refetch()}>Повторити</button>
      </div>}
      {!weekend && data.isLoading && <Loader inline label="Завантажуємо маршрут…" />}
      {!weekend && data.isError && <div role="alert" className={styles.empty}>
        <p>{data.error.message}</p><button type="button" onClick={() => void data.refetch()}>Повторити</button>
      </div>}
      {weekend && <p className={styles.empty}><strong>Вихідний</strong> · Маршрути на суботу й неділю не заплановані.</p>}
      {!weekend && !stores.length && (data.isSuccess || (canSelectAgent && filters.isSuccess && !selectedAgent)) &&
        <p className={styles.empty}>На цю дату немає запланованого маршруту.</p>}
      {!!stores.length && !visibleStores.length && <p className={styles.empty} role="status">{filterTasks && !taskStores ? 'Відкритих завдань немає.' : 'Торгових точок за пошуком не знайдено.'}</p>}
      {!!visibleStores.length && <div className={styles.stores}>
        {visibleStores.map(({ store, index }) => {
          const task = tasks[index];
          const open = tooltip === store.id;
          const help = 'calendar-average-' + store.id;
          const address = [...new Set([store.locality_name, store.address].filter(Boolean))].join(' · ');
          const markKey = storeMarkKey(store);
          return (
            <CalendarStoreCard key={markKey} marked={markedKeys.has(markKey)} onToggle={() => toggleMark(markKey)} heading={<>
                <span className={styles.stop}>{store.stop_order ?? index + 1}</span>
                <span><strong>{store.store_name}</strong>
                  {!!task?.rows.length && <span className={styles.badge} data-done={!task.count}>
                    {task.count ? 'Завдання · '+task.count : '✓ Виконано'}</span>}{address && <small>{address}</small>}</span>
              </>}>
              <div className={styles.buttons}>
                <button type="button" className={store.debt > 0 ? styles.hasDebt : undefined}
                  onClick={() => setActive({ action: 'debt', store })}>
                  Борги
                </button>
                <button type="button" onClick={() => setActive({ action: 'history', store })}>Історія продажів</button>
                <button
                  type="button"
                  className={store.has_equipment === false ? styles.noEquipment : undefined}
                  onClick={() => setActive({ action: 'equipment', store })}
                >
                  {store.has_equipment === false ? 'Без обладнання' : 'Обладнання'}
                </button>
                <button type="button" onClick={() => {
                  setPhotoQueued(false);
                  setActive({ action: 'photo', store });
                }}>Фотозвіт</button>
              </div>
              {!!task?.rows.length && <section className={styles.taskList}>
                <strong>До замовлення</strong>
                {task.rows.map(row => <div key={row.category}>
                  <span>{row.category}<small>{!row.amount ? '✓ Виконано' : row.actual > 0 ? 'Дозамовлення' : 'Без покупки'}</small></span>
                  <b data-state={!row.amount ? 'done' : row.actual > 0 ? 'more' : 'missing'}>
                    {row.amount ? row.amount.toLocaleString('uk-UA') + (row.category === 'Пресерви' ? ' шт' : ' кг') : '✓'}
                  </b>
                </div>)}
              </section>}
              <div className={styles.orders}>
                <div className={styles.average} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setTooltip(null); }}>
                  <button type="button" aria-describedby={help} aria-expanded={open} onClick={() => setTooltip(open ? null : store.id)}>
                    {money(store.average)}
                  </button>
                  <span id={help} role="tooltip">Середнє замовлення за 10 попередніх тижнів</span>
                </div>
                <dl className={styles.groups} aria-label="Середнє за товарними групами">
                  {store.groups.map(group => <div key={group.name}><dt>{group.name}</dt><dd>{money(group.value)}</dd></div>)}
                </dl>
              </div>
            </CalendarStoreCard>
          );
        })}
      </div>}
      {active?.action === 'debt' && <Modal wide title={`Борги · ${active.store.store_name}`} onClose={close}>
        <ReceivablesPage onBack={close} store={{ code: active.store.store_code, agent: active.store.agent_name }} />
      </Modal>}
      {active?.action === 'history' && <RouteHistoryPage database="laska" onBack={close} initialStore={{
        code: active.store.store_code,
        name: active.store.store_name,
        agent: active.store.history_agent,
        asOfDate: date,
      }} />}
      {active?.action === 'equipment' && <Modal wide title={`Обладнання · ${active.store.store_name}`} onClose={close}>
        <EquipmentPage email={email} storeCode={active.store.store_code} />
      </Modal>}
      {photoQueued && <p role="status">Фотозвіт поставлено в чергу.</p>}
      {active?.action === 'photo' && <Modal wide title="Фотозвіт" onClose={close}>
        <LaskaPhotoReports email={email} mode="create" initialStore={active.store} onQueued={() => {
          setPhotoQueued(true);
          close();
        }} />
      </Modal>}
    </section>
  );
}

