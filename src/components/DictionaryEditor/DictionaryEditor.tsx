import {localCatalog} from '../../api/offlinePack';
import { apiGet } from '../../api/client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { API_BASE_URL, AUTH_TOKEN_KEY } from '../../api/config';
import { queryKeys } from '../../api/queryKeys';
import { readSalesSettings, saveSalesSettings, salesOfflineScope, markSalesChanged } from '../../api/salesOffline';
import EquipmentPage from '../EquipmentPage/EquipmentPage';
import AppDialog from '../Navigation/AppDialog';
import PriceDirectory, { type PriceSnapshot } from './PriceDirectory';
import { getUserRole } from '../../config/userRoles';
import { dictionarySections, type DictionarySection } from './dictionarySections';
import styles from './DictionaryEditor.module.css';

type Kind = 'products' | 'routes';
const pageSize = 20;
const editableRouteDays = ['ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ'];
type RecordValue = string | number | null;
type Entry = { id: number; is_seasonal?: boolean; [key: string]: RecordValue | boolean | undefined };
const filterFields: Record<Kind, { key: string; label: string; text?: boolean }[]> = {
  products: [{ key: 'manufacturer', label: 'Виробник' }, { key: 'tm', label: 'ТМ' }, { key: 'group_name', label: 'Група' }, { key: 'subgroup', label: 'Підгрупа' }, { key: 'packaging', label: 'Фасовка' }],
  routes: [{ key: 'agent_name', label: 'Торговий представник' }, { key: 'route_day', label: 'День тижня' }],
};
const fields: Record<Kind, { key: string; label: string }[]> = {
  products: [
    { key: 'product_name', label: 'Товар' }, { key: 'manufacturer', label: 'Виробник' },
    { key: 'tm', label: 'ТМ' }, { key: 'group_name', label: 'Група' },
    { key: 'subgroup', label: 'Підгрупа' }, { key: 'packaging', label: 'Фасовка' },
  ],
  routes: [
    { key: 'agent_name', label: 'Торговий представник' }, { key: 'route_day', label: 'Дні відвідування' },
    { key: 'store_name', label: 'Торгова точка' },
  ],
};
const routeFields = ['agent_name', 'route_day', 'stop_order', 'store_code', 'store_name', 'is_seasonal'];
const customProductFields = new Set(['manufacturer', 'tm', 'group_name', 'subgroup']);
async function request<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  if (method === 'GET') return apiGet<T>(path,{authenticated:true,signal});
  const response = await fetch(new URL(path, API_BASE_URL), {
    method, headers: { Authorization: 'Bearer ' + localStorage.getItem(AUTH_TOKEN_KEY), 'x-tenant-id': 'laska', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  const json = await response.json();
  if (!response.ok) throw Object.assign(new Error(json.message || 'Помилка сервера'), { status: response.status });
  markSalesChanged();
  return json as T;
}

function loadPrice(signal: AbortSignal) {
  return request<PriceSnapshot>('/api/laska/dictionary/price', 'GET', undefined, signal);
}

export default function Dictionaries({
  email, canEdit, kind,
}: {
  email: string;
  canEdit: boolean;
  kind: DictionarySection;
}) {
  return (
    <section className={styles.main}>
      {kind !== 'routes' && <header className={styles.header}><h1>{dictionarySections.find(section => section.id === kind)?.label}</h1></header>}
      {kind === 'equipment' && <EquipmentPage email={email} />}
      {kind === 'price' && <PriceDirectory loadPrice={loadPrice} />}
      {(kind === 'products' || kind === 'routes') && <DictionaryEditor key={kind} kind={kind} canEdit={canEdit} showAgentFilter={getUserRole(email) !== 'agent'} />}
    </section>
  );
}

function DictionaryEditor({ kind, canEdit, showAgentFilter }: { kind: Kind; canEdit: boolean; showAgentFilter: boolean }) {
  const queryClient = useQueryClient();
  const [agentOptions, setAgentOptions] = useState<string[]>([]);
  const afterSave = useRef<(() => void) | null>(null);
  const [outside, setOutside] = useState(false);
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [options, setOptions] = useState<Record<string, string[]>>({});
  const [optionsStatus, setOptionsStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [optionsRetry, setOptionsRetry] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [includeSeasonal, setIncludeSeasonal] = useState(false);
  const [page, setPage] = useState(1);
  const [loadedPage, setLoadedPage] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [rows, setRows] = useState<Entry[]>([]);
  const [total, setTotal] = useState(0);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Entry | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [customValues, setCustomValues] = useState<Partial<Record<string, string>>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    const scope = salesOfflineScope();
    const cacheName = `dictionary-filters:${kind}`;
    const cached = readSalesSettings<Record<string, string[]>>(cacheName);
    if (cached) setOptions(cached);
    setOptionsStatus(cached ? 'ready' : 'loading');
    void request<Record<string, string[]>>(`/api/admin/dictionaries/${kind}/filters`, 'GET', undefined, controller.signal)
      .then(data => {
        if (controller.signal.aborted) return;
        if (scope !== salesOfflineScope()) return;
        setOptions(data);
        saveSalesSettings(cacheName, data);
        setOptionsStatus('ready');
      })
      .catch(error => { if (!controller.signal.aborted) { if (error?.status === 401 || error?.status === 403) { setOptions({}); saveSalesSettings(cacheName, null); } setOptionsStatus('error'); } });
    return () => controller.abort();
  }, [kind, optionsRetry, refresh]);
  const load = useCallback(async (signal: AbortSignal) => {
    setLoading(true); setError('');
    if (page === 1) {
      setLoadedPage(0);
      setRows([]);
    }
    const params = new URLSearchParams({
      q: query,
      page: String(page),
      pageSize: String(pageSize),
    });
    for (const [field, value] of Object.entries(filters)) {
      if (!value) continue;
      if (kind === 'products' && value === 'empty') params.append('empty', field);
      else params.set(field, kind === 'products' ? value.slice('value:'.length) : value);
    }
    if (kind === 'routes' && includeSeasonal) params.set('includeSeasonal', 'true');
    const scope = salesOfflineScope();
    const cacheName = `dictionary-rows:${kind}:${params}`;
    const cached = page === 1 ? readSalesSettings<{ rows: Entry[]; total: number }>(cacheName) : null;
    if (cached) {
      setRows(cached.rows);
      setTotal(cached.total);
      setLoadedPage(1);
    }
    try {
      const local = await localCatalog(kind,params,signal);
      const result = local ? {rows:local.rows as Entry[],total:local.total} : await request<{ rows: Entry[]; total: number }>(`/api/admin/dictionaries/${kind}?${params}`, 'GET', undefined, signal);
      if (signal.aborted || scope !== salesOfflineScope()) return;
      if (page === 1) saveSalesSettings(cacheName, result);
      setRows(previous => page === 1 ? result.rows : [...previous, ...result.rows]);
      setLoadedPage(page);
      setTotal(result.total);
    } catch (e) { if (!signal.aborted) { if (e && typeof e === 'object' && 'status' in e && (e.status === 401 || e.status === 403)) { setRows([]); setTotal(0); saveSalesSettings(cacheName, null); } setError(e instanceof Error ? e.message : 'Помилка'); } }
    finally { if (!signal.aborted) setLoading(false); }
  }, [kind, query, page, filters, includeSeasonal]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, refresh]);
  const openEditor = (row: Entry) => {
    setCustomValues({});
    setError('');
    setEditing(row);
  };
  const newEntry = () => {
    const row: Entry = { id: 0 };
    for (const field of fields[kind]) row[field.key] = '';
    if (kind === 'routes') {
      row.stop_order = 1;
      row.store_code = '';
    }
    openEditor(row);
  };
  const save = async () => {
    if (!editing) return;
    const productValues = Object.entries(customValues);
    if (productValues.some(([, value]) => !value?.trim())) {
      setError('Введіть нове значення або виберіть варіант зі списку.');
      return;
    }
    setSaving(true); setError('');
    try {
      const keys = kind === 'routes' ? routeFields : fields[kind].map(field => field.key);
      const data = Object.fromEntries(keys.map(key => [key, editing[key]]));
      for (const [key, value] of productValues) data[key] = value?.trim();
      if (outside && kind === 'routes') {
        await request(outsideUrl + '/add', 'POST', { ...data, original_agent: editing.original_agent });
        setEditing(null);
        afterSave.current?.();
        afterSave.current = null;
        void queryClient.invalidateQueries({ queryKey: ['laska-calendar'] });
        return;
      }
      if (!editing.id && data.is_seasonal === false) delete data.is_seasonal;
      await request(`/api/admin/dictionaries/${kind}${editing.id ? '/' + editing.id : ''}`, editing.id ? 'PUT' : 'POST', data);
      if (kind === 'products') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.sales });
        void queryClient.invalidateQueries({ queryKey: ['laska-calendar'] });
      }
      setEditing(null);
      setPage(1);
      setRefresh(value => value + 1);
    } catch (e) { setError(e instanceof Error ? e.message : 'Не вдалося зберегти'); }
    finally { setSaving(false); }
  };
  const remove = async (row: Entry) => {
    setDeleting(true);
    setError('');
    try {
      await request(`/api/admin/dictionaries/${kind}/${row.id}`, 'DELETE');
      setPage(1);
      setRefresh(value => value + 1);
      setPendingDelete(null);
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Помилка видалення'); }
    finally { setDeleting(false); }
  };
  const editor = canEdit && editing && <div className={styles.overlay} role="presentation"><section className={styles.dialog} role="dialog" aria-modal="true" aria-label="Редагування довідника">
      <h2>{outside ? 'Редагування маршруту' : editing.id ? 'Редагування' : 'Новий запис'}</h2>
      {kind === 'products' && optionsStatus === 'loading' && <p role="status">Завантаження варіантів…</p>}
      {kind === 'products' && optionsStatus === 'error' && <p role="alert">
        Не вдалося завантажити варіанти.{' '}
        <button type="button" onClick={() => setOptionsRetry(value => value + 1)}>Повторити</button>
      </p>}
      {outside && <small>{[editing.route_code, editing.store_code].filter(Boolean).join(' · ')}</small>}
      {fields[kind].map(f => {
        if (outside && f.key === 'agent_name') return <label key={f.key}>{f.label}
          <select disabled={saving} value={String(editing.agent_name)} onChange={e => setEditing({ ...editing, agent_name: e.target.value })}>
            {agentOptions.map(name => <option key={name}>{name}</option>)}
          </select>
        </label>;
        if (kind === 'products' && f.key !== 'product_name') {
          const current = String(editing[f.key] ?? '');
          const choices = options[f.key] ?? [];
          const draft = customValues[f.key];
          const selection = draft !== undefined ? 'new' : current ? 'value:' + current : '';
          return <div key={f.key}>
            <label>{f.label}<select value={selection} disabled={optionsStatus !== 'ready' || saving} onChange={event => {
              const value = event.currentTarget.value;
              if (value === 'new') {
                setCustomValues(previous => ({ ...previous, [f.key]: '' }));
                return;
              }
              setCustomValues(previous => {
                const next = { ...previous };
                delete next[f.key];
                return next;
              });
              const selected = value ? value.slice('value:'.length) : null;
              setEditing(previous => previous ? { ...previous, [f.key]: selected } : previous);
            }}>
              <option value="">Не вказано</option>
              {current && !choices.includes(current) && <option value={'value:' + current}>{current}</option>}
              {choices.map(value => <option key={value} value={'value:' + value}>{value}</option>)}
              {customProductFields.has(f.key) && <option value="new">Нове значення…</option>}
            </select></label>
            {draft !== undefined && <label>Нове значення · {f.label}<input
              type="text"
              value={draft}
              maxLength={500}
              disabled={saving}
              onChange={event => {
                const value = event.currentTarget.value;
                setCustomValues(previous => ({ ...previous, [f.key]: value }));
              }}
            /></label>}
          </div>;
        }
        if (kind === 'routes' && f.key === 'route_day') return <fieldset key={f.key} className={styles.dayField}>
          <legend>Дні маршруту (можна вибрати декілька або жодного)</legend>
          <div className={styles.dayChoices}>{editableRouteDays.map(day => {
            const selected = String(editing.route_day ?? '').split(',').map(value => value.trim()).includes(day);
            return <label key={day}><input type="checkbox" checked={selected} onChange={event => {
              const checked = event.currentTarget.checked;
              setEditing(prev => {
                if (!prev) return prev;
                const current = String(prev.route_day ?? '').split(',').map(value => value.trim());
                const days = editableRouteDays.filter(value => value === day ? checked : current.includes(value));
                return { ...prev, route_day: days.join(', ') };
              });
            }}/>{day}</label>;
          })}</div>
        </fieldset>;
        return <label key={f.key}>{f.label}<input type="text" value={String(editing[f.key] ?? '')} onChange={event => {
          const value = event.currentTarget.value;
          setEditing(prev => prev ? { ...prev, [f.key]: value } : prev);
        }}/></label>;
      })}
      {kind === 'routes' && <label className={styles.seasonalToggle}>
        <input type="checkbox" role="switch" checked={editing.is_seasonal === true} onChange={event => {
          const checked = event.currentTarget.checked;
          setEditing(prev => prev ? { ...prev, is_seasonal: checked } : prev);
        }} />
        Сезонний клієнт
      </label>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <div className={styles.actions}><button disabled={saving} onClick={() => setEditing(null)}>Скасувати</button><button disabled={saving} onClick={() => void save()}>{saving ? 'Збереження…' : 'Зберегти'}</button></div>
    </section></div>;
  if (kind === 'routes' && outside) return <><OutsideRoutes canEdit={canEdit} saving={saving}
    onEdit={(row, agents, onSaved) => {
      afterSave.current = onSaved;
      setAgentOptions(agents);
      openEditor({ ...row, id: 0, original_agent: row.agent_name,
        route_day: '', is_seasonal: false, stop_order: 1 });
    }} onBack={() => {
    setOutside(false); setPage(1); setRefresh(n => n + 1); setOptionsRetry(n => n + 1);
  }} />{editor}</>;
  return <>
    {kind === 'routes' && <header className={styles.header}>
      <h1>{dictionarySections.find(section => section.id === kind)?.label}</h1>
      <button className={styles.outsideButton} type="button" onClick={() => setOutside(true)}>Торгові точки поза маршрутом</button>
    </header>}
    <div className={styles.tools}><input aria-label="Пошук" placeholder="Пошук за назвою..." value={query} onChange={e => { setQuery(e.target.value); setPage(1); }}/>{canEdit && <button onClick={newEntry}>+ Додати</button>}</div>
    {kind === 'routes' && <label className={styles.seasonalToggle}>
      <input type="checkbox" role="switch" checked={includeSeasonal} onChange={event => {
        setIncludeSeasonal(event.currentTarget.checked);
        setPage(1);
      }} />
      Показати сезонних клієнтів
    </label>}
    <div className={styles.filterBar}><button type="button" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(open => !open)}>Фільтри {Object.values(filters).filter(Boolean).length ? '(' + Object.values(filters).filter(Boolean).length + ')' : ''} {filtersOpen ? '▴' : '▾'}</button><button type="button" onClick={() => { setFilters({}); setQuery(''); setPage(1); }}>Скинути фільтри</button></div>
    {filtersOpen && <div className={styles.filterPanel}>{filterFields[kind].filter(field => showAgentFilter || field.key !== 'agent_name').map(field => <label key={field.key}>{field.label}{field.text
      ? <input value={filters[field.key] || ''} placeholder="Код торгової точки" onChange={e => { setFilters(prev => ({ ...prev, [field.key]: e.target.value })); setPage(1); }} />
      : <select value={filters[field.key] || ''} onChange={event => {
        const value = event.currentTarget.value;
        setFilters(prev => ({ ...prev, [field.key]: value }));
        setPage(1);
      }}>
        <option value="" aria-label="Усі значення">{kind === 'routes' ? 'Усі' : ''}</option>
        {kind === 'products' && <option value="empty">Пусто</option>}
        {kind === 'routes' && field.key === 'route_day' && <option value="__none__">(пусто)</option>}
        {(options[field.key] || []).map(value => <option key={value} value={kind === 'products' ? 'value:' + value : value}>{value}</option>)}
      </select>
    }</label>)}</div>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
    <p>{loading ? 'Завантаження…' : `Знайдено: ${total}`}</p>
    <div className={styles.list}>{rows.map(row => <article key={row.id} className={styles.item}>
      <div><strong>{String(row[kind === 'products' ? 'product_name' : 'store_name'] ?? '')}</strong><small>{kind === 'products' ? [{ label: 'Виробник', value: row.manufacturer }, { label: 'ТМ', value: row.tm }, { label: 'Група', value: row.group_name }, { label: 'Підгрупа', value: row.subgroup }, { label: 'Фасовка', value: row.packaging }].map(({ value }) => value == null || String(value).trim() === '' ? '' : String(value)).filter(Boolean).join(' · ') : [row.agent_name, row.route_day, '№ ' + row.stop_order, row.store_code, row.is_seasonal && 'Сезонний клієнт'].filter(Boolean).join(' · ')}</small></div>
      {canEdit && <div className={styles.actions}><button onClick={() => openEditor({ ...row })}>Редагувати</button><button className={styles.danger} onClick={() => setPendingDelete(row)}>Видалити</button></div>}
    </article>)}</div>
    {loadedPage > 0 && loadedPage * pageSize < total && <div className={styles.pager}>
      <button type="button" disabled={loading} onClick={() => {
        setLoading(true);
        if (page === loadedPage + 1) setRefresh(value => value + 1);
        else setPage(loadedPage + 1);
      }}>{loading && page > 1 ? 'Завантаження…' : 'Показати ще'}</button>
    </div>}
    {canEdit && pendingDelete && <AppDialog title="Видалити запис?" message={`Запис «${String(pendingDelete[kind === 'products' ? 'product_name' : 'store_name'] ?? '')}» буде видалено назавжди. Цю дію неможливо скасувати.`} onClose={() => setPendingDelete(null)} onConfirm={() => void remove(pendingDelete)} confirmLabel="Видалити" destructive busy={deleting} />}
    {editor}
  </>;
}

type OutsideRow = { pending?: boolean; store_code: string; store_name: string; agent_name: string; route_code: string | null; last_sale: string };
const outsideUrl = '/api/admin/dictionaries/routes/outside';

function OutsideRoutes({ canEdit, onBack, saving, onEdit }: {
  canEdit: boolean; onBack: () => void; saving: boolean;
  onEdit: (row: OutsideRow, agents: string[], onSaved: () => void) => void;
}) {
  const [rows, setRows] = useState<OutsideRow[]>([]);
  const [roster, setRoster] = useState<string[]>([]);
  const [agent, setAgent] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(''); setNotice('');
    void request<{ rows: OutsideRow[]; agents?: string[] }>(outsideUrl, 'GET', undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) { setRows(result.rows); setRoster(result.agents ?? []); setAgent(''); } })
      .catch(() => { if (!controller.signal.aborted) { setRows([]); setError('Не вдалося звірити продажі. Натисніть «Оновити».'); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [refresh]);
  const agents = [...new Set([...roster, ...rows.map(r => r.agent_name)])].sort((a,b) => a.localeCompare(b,'uk'));
  const visible = rows.filter(r => (!agent || r.agent_name === agent) &&
    [r.store_name,r.store_code,r.agent_name,r.route_code].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  return <>
    <div className={styles.filterBar}>
      <button type="button" disabled={saving} onClick={onBack}>‹ Маршрути</button>
      <button type="button" disabled={loading || saving} onClick={() => setRefresh(n => n + 1)}>Оновити</button>
    </div>
    <h1>Торгові точки поза маршрутом</h1>
    <p>Продажі за останні 10 тижнів · нові ТТ та автоматично додані без дня візиту</p>
    <div className={styles.tools}><input aria-label="Пошук ТТ" placeholder="Назва, код ТТ або ПТТ" value={search} onChange={e => setSearch(e.target.value)} /></div>
    <div className={styles.filterPanel}><label>Торговий представник
      <select value={agent} onChange={e => setAgent(e.target.value)}>
        <option value="">Усі доступні</option>
        {agents.map(name => <option key={name} value={name}>{name} ({rows.filter(r => r.agent_name === name).length})</option>)}
      </select>
    </label></div>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {loading ? <p>Звіряємо продажі…</p> : <>
      {!error && <p>{!visible.length ? 'За вибраними умовами немає ТТ для опрацювання.' : 'Знайдено: ' + visible.length}</p>}
      <div className={styles.list}>{visible.map(row => <article key={row.store_code} className={styles.item}>
        <div><strong>{row.store_name}</strong>
          <small>{[row.agent_name, row.route_code, row.store_code].filter(Boolean).join(' · ')}</small>
          <small>{row.pending ? 'День візиту не задано' : 'Нова ТТ'}</small>
          <small>Останній продаж {row.last_sale.split('-').reverse().join('.')}</small>
        </div>
        {canEdit && <div className={styles.actions}><button type="button" disabled={saving} onClick={() => onEdit(row, agents, () => {
          setRows(prev => prev.filter(item => item.store_code !== row.store_code));
          setNotice('Маршрут збережено · ' + row.store_name);
        })}>Редагувати</button></div>}
      </article>)}</div>
    </>}
  </>;
}
