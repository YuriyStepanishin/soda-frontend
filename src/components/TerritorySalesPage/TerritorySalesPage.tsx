import { useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet, ApiError } from '../../api/client';
import { useAnalyticsSnapshot } from '../../hooks/useAnalyticsSnapshot';
import { getUserRole } from '../../config/userRoles';
import AnalyticsFreshness from '../AnalyticsFreshness/AnalyticsFreshness';
import Loader from '../Loader/Loader';
import RouteSalesFilters, { type RouteAgent, type RouteTrend } from '../RouteSalesPage/RouteSalesFilters';
import routeStyles from '../RouteSalesPage/RouteSalesPage.module.css';
import {
  collectTerritoryStores, matchesActivity, sumTerritory, territoryBins, territoryRouteOptions, territoryRouteOptionId, territoryYears,
  type ActivityTrend, type GroupRow, type Metric, type Period, type SalesBucket, type TerritoryRow, type Totals,
} from './territorySales';
import styles from './TerritorySalesPage.module.css';

const endpoint = '/api/laska/route-sales/territory';
const units = { kg: 'кг', uah: 'грн' };
const numberFormat = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 2 });
const deltaFormat = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const percentage = new Intl.NumberFormat('uk-UA', { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' });
const textOrder = (a: string, b: string) => a.localeCompare(b, 'uk-UA');
const formatWeek = (week: number) => 'W' + String(week).padStart(2, '0');
const weekLabel = (first: number, last: number) => first === last ? formatWeek(first) : formatWeek(first) + '–' + formatWeek(last);
const deltaClass = (delta: number) => delta > 0 ? styles.positive : delta < 0 ? styles.negative : undefined;

type TerritoryReport = { lastWeek: number; rows: TerritoryRow[] };
type TerritoryFilters = {
  routes: RouteAgent[];
  groups: string[];
  localityOptions: { name: string; route: string | null; department: string }[];
};
type Scope = { department: string; route: string; group: string; period: Period };
type RouteSelection = { seasonal: boolean };
type Selection = {
  scope: Scope;
  metric: Metric;
  search: string;
  seasonal: boolean;
  trend: RouteTrend;
  activityTrend: ActivityTrend;
  localities: ReadonlySet<string>;
};

function matchesRoute(row: SalesBucket, { seasonal }: RouteSelection) {
  return seasonal || !row.seasonal;
}

function YearValues({ totals, metric, showAkb }: { totals: Totals[]; metric: Metric; showAkb?: boolean }) {
  return (
    <span className={styles.values}>
      {totals.map(({ value, activeStores }, index) => {
        const previous = totals[index + 1]?.value;
        const delta = previous === undefined ? 0 : value - previous;
        return (
          <span key={territoryYears[index]} className={styles.value}>
            <small>{territoryYears[index]}</small>
            <strong>{numberFormat.format(value)} {units[metric]}</strong>
            {previous !== undefined && (
              <small className={deltaClass(delta)} aria-label={'Зміна до ' + territoryYears[index + 1]}>
                {deltaFormat.format(delta)}{previous > 0 ? ' (' + percentage.format(delta / previous) + ')' : ''}
              </small>
            )}
            {showAkb && <small>АКБ · {activeStores}</small>}
          </span>
        );
      })}
    </span>
  );
}

function Branch({ label, subtitle, totals, metric, showAkb, children }: PropsWithChildren<{
  label: string; subtitle: string; totals: Totals[]; metric: Metric; showAkb?: boolean;
}>) {
  const [expanded, setExpanded] = useState(false);
  const [opened, setOpened] = useState(false);
  return (
    <details className={styles.branch} onToggle={event => {
      const open = event.currentTarget.open;
      setExpanded(open);
      if (open) setOpened(true);
    }}>
      <summary>
        <span className={styles.title}>
          <strong>{label}<small>{subtitle}</small></strong>
        </span>
        <YearValues totals={totals} metric={metric} showAkb={showAkb} />
      </summary>
      {opened && (
        <div className={styles.branchContent} hidden={!expanded}>
          {children}
        </div>
      )}
    </details>
  );
}

function TerritoryChart({ rows, period, last, metric }: {
  rows: TerritoryRow[]; period: Period; last: number; metric: Metric;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const bins = territoryBins(period, last).map(([from, to]) => ({
    label: weekLabel(from, to),
    totals: sumTerritory(rows, metric, from, to),
  }));
  const maximum = Math.max(1, ...bins.flatMap(bin => bin.totals.map(total => Math.abs(total.value))));
  const describe = (bin: (typeof bins)[number]) => bin.label + ' · ' + bin.totals.map(({ value }, index) =>
    territoryYears[index] + ' · ' + numberFormat.format(value) + ' ' + units[metric]).join(' / ');
  return (
    <section className={styles.chartPanel}>
      <div className={styles.chartHeader}>
        <h3>Динаміка · {units[metric]}</h3>
        <div className={styles.legend}>{territoryYears.map((year, i) => <span key={year}><i data-year={i} />{year}</span>)}</div>
      </div>
      <div className={styles.chart} style={{ gridTemplateColumns: 'repeat(' + bins.length + ', minmax(0, 1fr))' }}>
        {bins.map((bin, index) => (
          <button type="button" key={bin.label} aria-pressed={selected === index} aria-label={describe(bin)} onClick={() => setSelected(index)}>
            <span className={styles.bars} aria-hidden="true">
              {bin.totals.map(({ value }, i) => (
                <span key={territoryYears[i]} data-year={i} data-negative={value < 0} style={{ height: (100 * Math.abs(value) / maximum) + '%' }} />
              ))}
            </span>
            <small>{bin.label}</small>
          </button>
        ))}
      </div>
      <p aria-live="polite">{selected !== null && bins[selected] ? describe(bins[selected]) : 'Виберіть період на графіку.'}</p>
    </section>
  );
}

function StoreGroups({ email, scope, store, route, metric }: {
  email: string; scope: Scope; store: string; route: RouteSelection; metric: Metric;
}) {
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['laska-territory-store', email, scope, store],
    queryFn: ({ signal }) => apiGet<{ rows: GroupRow[] }>(endpoint, { authenticated: true, signal, query: { ...scope, store } }),
    staleTime: 5 * 60_000,
    gcTime: 60 * 60_000,
    networkMode: 'offlineFirst',
    retry: false,
  });

  if (isPending) return <Loader inline label="Завантажуємо групи товарів…" />;
  if (isError) return <p role="alert">Не вдалося завантажити групи. <button type="button" onClick={() => void refetch()}>Повторити</button></p>;

  const byGroup = new Map<string, GroupRow[]>();
  for (const row of data.rows) {
    if (!matchesRoute(row, route)) continue;
    const existing = byGroup.get(row.group_name);
    if (existing) existing.push(row);
    else byGroup.set(row.group_name, [row]);
  }

  return (
    <section className={styles.groupPanel}>
      <h3>Групи товарів · {units[metric]}</h3>
      {byGroup.size ? (
        <div className={styles.scroll} tabIndex={0} role="region" aria-label="Порівняння продажів за групами товарів">
          <table>
            <thead><tr>
              <th scope="col">Група</th>
              {territoryYears.map(year => <th scope="col" key={year}>{year}</th>)}
              <th scope="col">2026 до 2025</th><th scope="col">2025 до 2024</th>
            </tr></thead>
            <tbody>{[...byGroup].sort(([a], [b]) => textOrder(a, b)).map(([group, rows]) => {
              const totals = sumTerritory(rows, metric);
              return <tr key={group}>
                <th scope="row">{group}</th>
                {totals.map(({ value }, index) => <td key={territoryYears[index]}>{numberFormat.format(value)}</td>)}
                {totals.slice(0, -1).map(({ value }, index) => {
                  const delta = value - totals[index + 1].value;
                  return <td className={deltaClass(delta)} key={territoryYears[index]}>{deltaFormat.format(delta)}</td>;
                })}
              </tr>;
            })}</tbody>
          </table>
        </div>
      ) : <p>Продажів за товарними групами за цей період немає.</p>}
    </section>
  );
}

const periods = [
  { value: '4', label: '4 тижні' },
  { value: '13', label: '13 тижнів' },
  { value: 'ytd', label: 'З початку року' },
] as const;

export default function TerritorySalesPage({ email }: { email: string }) {
  const queryClient = useQueryClient();
  const role = getUserRole(email);
  const selectDepartment = role === 'admin' || role === 'manager' || role === 'supervisor';
  const selectAgent = selectDepartment;
  const [department, setDepartment] = useState('');
  const [routeCode, setRouteCode] = useState('');
  const [group, setGroup] = useState('');
  const [period, setPeriod] = useState<Period>('13');
  const [metric, setMetric] = useState<Metric>('uah');
  const [search, setSearch] = useState('');
  const [seasonal, setSeasonal] = useState(false);
  const [trend, setTrend] = useState<RouteTrend>(null);
  const [activityTrend, setActivityTrend] = useState<ActivityTrend>(null);
  const [showAkb, setShowAkb] = useState(true);
  const [showChart, setShowChart] = useState(true);
  const [selectedLocalities, setSelectedLocalities] = useState<ReadonlySet<string>>(() => new Set());
  const scope = { department, route: routeCode, group, period };
  const [submitted, setSubmitted] = useState<(Selection & { request: number }) | null>(null);
  const reportScope = submitted?.scope ?? scope;
  const filters = useQuery({
    queryKey: ['laska-territory-filters', email, 3],
    queryFn: ({ signal }) => apiGet<TerritoryFilters>(endpoint + '/filters', { authenticated: true, signal, query: { revision: '3' }, forceRefresh: true }),
    staleTime: 5 * 60_000,
    networkMode: 'offlineFirst',
    retry: false,
  });

  const forceRefresh = useRef(false);
  const report = useQuery({
    queryKey: ['laska-territory', email, reportScope, submitted?.request],
    queryFn: ({ signal }) => {
      const force = forceRefresh.current;
      forceRefresh.current = false;
      return apiGet<TerritoryReport>(endpoint, { authenticated: true, signal, query: reportScope, forceRefresh: force });
    },
    enabled: submitted !== null,
    gcTime: 0,
    networkMode: 'offlineFirst',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

  function formReport() {
    setSubmitted(previous => ({
      scope, metric, search, seasonal, trend, activityTrend, localities: selectedLocalities,
      request: (previous?.request ?? 0) + 1,
    }));
  }

  const accessDenied = report.error instanceof ApiError && [401, 403].includes(report.error.status);
  const snapshot = useAnalyticsSnapshot<TerritoryReport>(endpoint, reportScope, !!submitted && !report.data && report.isFetching && !accessDenied);
  const data = submitted && !accessDenied ? report.data ?? snapshot : undefined;
  const sourceRows = data?.rows;
  const localities = useMemo(() => {
    const matching = (filters.data?.localityOptions ?? []).filter(option =>
      (!routeCode || option.route === routeCode) &&
      (!department || option.department === department),
    );
    return [...new Set(matching.map(option => option.name))].sort(textOrder);
  }, [filters.data, routeCode, department]);
  const stores = useMemo(() => {
    if (!sourceRows || !submitted) return [];
    const words = submitted.search.trim().toLocaleLowerCase('uk-UA').split(/\s+/);
    const filteredStores = collectTerritoryStores(sourceRows.filter(row => matchesRoute(row, submitted)));
    return filteredStores.filter(store => {
      if (submitted.localities.size && !submitted.localities.has(store.locality)) return false;
      const label = [store.name, store.code, store.locality].join(' ').toLocaleLowerCase('uk-UA');
      if (!words.every(word => label.includes(word))) return false;
      const totals = sumTerritory(store.rows, submitted.metric);
      if (!matchesActivity(totals, submitted.activityTrend)) return false;
      if (!submitted.trend) return true;
      const [current, previous] = totals;
      return submitted.trend === 'growth' ? current.value > previous.value : current.value < previous.value;
    }).sort((a, b) => textOrder(a.name, b.name));
  }, [sourceRows, submitted]);
  const byLocality = new Map<string, typeof stores>();
  for (const store of stores) {
    const existing = byLocality.get(store.locality);
    if (existing) existing.push(store);
    else byLocality.set(store.locality, [store]);
  }
  const allRows = stores.flatMap(store => store.rows);
  const routes = filters.data?.routes ?? [];
  const departments = [...new Set(routes.flatMap(entry => entry.departments).filter(Boolean))].sort(textOrder);
  const routeOptions = territoryRouteOptions(routes, department);
  const last = data?.lastWeek ?? 0;
  const bins = territoryBins(reportScope.period, last);
  const reportMetric = submitted?.metric ?? metric;
  const clearLocalities = () => setSelectedLocalities(new Set());
  // Switching scope invalidates the submitted selection, not just the form fields.
  const clearSubmittedReport = () => {
    if (submitted) {
      void queryClient.cancelQueries({
        queryKey: ['laska-territory', email, submitted.scope, submitted.request],
        exact: true,
      });
    }
    setSubmitted(null);
  };
  const changeRoute = (value: string) => {
    setRouteCode(value);
    clearLocalities();
    clearSubmittedReport();
  };

  return (
    <section className={routeStyles.page + ' ' + styles.page} aria-label="Розвиток території">
      <header className={routeStyles.header}><div><h2>Розвиток території</h2>{submitted && <AnalyticsFreshness path={endpoint} query={reportScope} fetching={report.isFetching} onRefresh={() => { forceRefresh.current = true; void report.refetch(); }} />}</div></header>
      {filters.isPending && <Loader inline label="Завантажуємо фільтри…" />}
      {filters.isError && (
        <p role="alert">Не вдалося завантажити фільтри.{' '}
          <button type="button" onClick={() => void filters.refetch()}>Повторити</button>
        </p>
      )}
      {filters.data && <RouteSalesFilters
        departments={selectDepartment ? departments : undefined}
        agents={selectAgent ? routeOptions : undefined}
        allAgents agentLabel="Маршрут" allAgentsLabel="Усі маршрути"
        groups={filters.data.groups} localities={localities}
        department={department} agent={routeCode ? territoryRouteOptionId(routeCode, department) : ''} group={group} search={search} seasonal={seasonal}
        trend={trend} selectedLocalities={selectedLocalities}
        trendHelp={{ growth: 'Продажі 2026 року вищі за 2025 рік', decline: 'Продажі 2026 року нижчі за 2025 рік' }}
        onDepartment={value => { setDepartment(value); changeRoute(''); }}
        onAgent={value => {
          const option = routeOptions.find(entry => entry.id === value);
          if (option) setDepartment(option.department);
          changeRoute(option?.route ?? '');
        }} onGroup={value => { setGroup(value); clearSubmittedReport(); }} onSearch={setSearch} onSeasonal={setSeasonal} onTrend={setTrend}
        onLocality={(name, checked) => setSelectedLocalities(previous => {
          const next = new Set(previous);
          if (checked) next.add(name);
          else next.delete(name);
          return next;
        })}
        onClearLocalities={clearLocalities}
        analysisToggles={<>
          <label title="Є відвантаження у 2026, немає за ті самі тижні 2025">
            <input type="checkbox" role="switch" checked={activityTrend === 'new'} onChange={event => setActivityTrend(event.target.checked ? 'new' : null)} />
            Нові ТТ
          </label>
          <label title="Було відвантаження у 2025, немає за ті самі тижні 2026">
            <input type="checkbox" role="switch" checked={activityTrend === 'lost'} onChange={event => setActivityTrend(event.target.checked ? 'lost' : null)} />
            Втрачені ТТ
          </label>
          <label><input type="checkbox" role="switch" checked={showAkb} onChange={event => setShowAkb(event.target.checked)} />Показати АКБ</label>
          <label><input type="checkbox" role="switch" checked={showChart} onChange={event => setShowChart(event.target.checked)} />Показати графік</label>
        </>}
      />}
      <div className={styles.controls}>
        <div className={routeStyles.buttons + ' ' + styles.controlGroup} role="group" aria-label="Період">
          {periods.map(({ value, label }) => <button key={value} type="button" aria-pressed={period === value} onClick={() => { setPeriod(value); clearSubmittedReport(); }}>{label}</button>)}
        </div>
        <div className={routeStyles.buttons + ' ' + styles.controlGroup} role="group" aria-label="Одиниця вимірювання">
          {(['kg', 'uah'] as const).map(value => <button key={value} type="button" aria-pressed={metric === value} onClick={() => setMetric(value)}>{units[value]}</button>)}
        </div>
        <button className={styles.submit} type="button" onClick={formReport} disabled={!filters.data || report.isFetching}>
          Сформувати
        </button>
        {!!bins.length && !!data && <small>{weekLabel(bins[0][0], last)} · завершені тижні</small>}
      </div>
      {!submitted && !!filters.data && <p role="status">Натисніть «Сформувати», щоб завантажити звіт за вибраними фільтрами.</p>}
      {submitted && report.isFetching && (
        <Loader inline label={data ? 'Оновлюємо звіт… Поки показано збережені дані.' : 'Завантажуємо розвиток території…'} />
      )}
      {report.isError && (
        <p role="alert">
          {report.error instanceof ApiError && report.error.status === 404 ? (import.meta.env.DEV ? 'Локальний звіт недоступний. Перевірте, чи запущено локальний бекенд SODA з маршрутом звіту та чи вказано його адресу у VITE_API_URL.' : 'Звіт ще недоступний на сервері.') : report.error.message}
          {' '}<button type="button" onClick={() => void report.refetch()}>Повторити</button>
        </p>
      )}
      {sourceRows && !stores.length && <p role="status">Торгових точок із продажами за вибраними фільтрами немає.</p>}
      {submitted && !!stores.length && (
        <>
          <Branch label="Уся територія" subtitle={stores.length + ' ТТ · ' + byLocality.size + ' нас. пунктів'} totals={sumTerritory(allRows, reportMetric)} metric={reportMetric} showAkb={showAkb}>
            {showChart && <TerritoryChart key={reportScope.period} rows={allRows} period={reportScope.period} last={last} metric={reportMetric} />}
            {[...byLocality].sort(([a], [b]) => textOrder(a, b)).map(([locality, outlets]) => (
              <Branch key={locality} label={locality} subtitle={outlets.length + ' ТТ'} totals={sumTerritory(outlets.flatMap(store => store.rows), reportMetric)} metric={reportMetric} showAkb={showAkb}>
                {outlets.map(store => (
                  <Branch key={store.code} label={store.name} subtitle={store.code} totals={sumTerritory(store.rows, reportMetric)} metric={reportMetric}>
                    <StoreGroups email={email} scope={reportScope} store={store.code} route={submitted} metric={reportMetric} />
                  </Branch>
                ))}
              </Branch>
            ))}
          </Branch>
          <p className={styles.help}>Приріст і падіння визначаються за зміною 2026 до 2025 у вибраній одиниці. АКБ — кількість унікальних ТТ із відвантаженням за період.</p>
        </>
      )}
    </section>
  );
}
