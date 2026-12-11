import { Fragment, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiGet, ApiError } from '../../api/client';
import { useAnalyticsSnapshot } from '../../hooks/useAnalyticsSnapshot';
import { getUserRole } from '../../config/userRoles';
import AnalyticsFreshness from '../AnalyticsFreshness/AnalyticsFreshness';
import Loader from '../Loader/Loader';
import RouteSalesGroups, { RoutePointCard, type GroupScope } from './RouteSalesGroups';
import { active, avg, difference, money } from './routeSalesMetrics';
import RouteSalesFilters, { type RouteAgent } from './RouteSalesFilters';
import styles from './RouteSalesPage.module.css';

type Point = {
  agent_key: string;
  agent_name: string;
  store_code: string;
  store_name: string;
  locality_name: string | null;
  day: string;
  is_seasonal: boolean;
  weeks: number[];
};
type Report = {
  agents: RouteAgent[];
  groups: string[];
  selectedAgent: string;
  currentWeek: string;
  rows: Point[];
};
type View = 'table' | 'cards';
const cardViewQuery = '(width < 1024px), (pointer: coarse)';

function subscribeToLayout(onChange: () => void) {
  const media = window.matchMedia(cardViewQuery);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

function getDefaultView(): View {
  return window.matchMedia(cardViewQuery).matches ? 'cards' : 'table';
}

function getServerView(): View {
  return 'table';
}

const days = ['ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ', 'СБ', 'НД'];
const total = (rows: Point[], i: number) =>
  rows.reduce((a, p) => a + (p.weeks[i] ?? 0), 0);
const labelsFor = (monday: string) =>
  Array.from({ length: 11 }, (_, i) => {
    const d = new Date(monday + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + (i - 10) * 7);
    const thursday = new Date(d);
    thursday.setUTCDate(d.getUTCDate() + 3);
    const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
    return (
      'W' +
      String(
        Math.ceil(((thursday.getTime() - yearStart) / 86400000 + 1) / 7)
      ).padStart(2, '0')
    );
  });

export default function RouteSalesPage({ email }: { email: string }) {
  const role = getUserRole(email);
  const selectDepartment = role === 'admin' || role === 'manager';
  const selectAgent = selectDepartment || role === 'supervisor';
  const [department, setDepartment] = useState('');
  const [agent, setAgent] = useState('');
  const [group, setGroup] = useState('');
  const [selectedLocalities, setSelectedLocalities] = useState<
    ReadonlySet<string>
  >(() => new Set());
  const [search, setSearch] = useState('');
  const [day, setDay] = useState('');
  const [seasonal, setSeasonal] = useState(false);
  const [trend, setTrend] = useState<'growth' | 'decline' | null>(null);
  const [expandedPoint, setExpandedPoint] = useState<string | null>(null);
  const defaultView = useSyncExternalStore(subscribeToLayout, getDefaultView, getServerView);
  const [viewOverride, setViewOverride] = useState<View | null>(null);
  const view = viewOverride ?? defaultView;
  const alternateView = view === 'cards' ? 'table' : 'cards';
  const [historyOpen, setHistoryOpen] = useState(false);
  const [metric, setMetric] = useState<'uah' | 'kg'>('uah');
  const unit = metric === 'kg' ? 'кг' : 'грн';
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const filterQuery = useQuery({
    queryKey: ['laska-route-sales-filters', email],
    queryFn: ({ signal }) => apiGet<{ agents: RouteAgent[]; groups: string[] }>('/api/laska/route-sales/filters', { authenticated: true, signal }),
    staleTime: 5 * 60_000, gcTime: 60 * 60_000, networkMode: 'offlineFirst', retry: false,
  });
  const forceRefresh = useRef(false);
  const reportQuery = { department: selectDepartment ? department || undefined : undefined, agent: selectAgent ? agent || undefined : undefined, group: group || undefined, metric };
  const report = useQuery({
    queryKey: ['laska-route-sales', email, department, agent, group, metric],
    queryFn: ({ signal }) => {
      const force = forceRefresh.current;
      forceRefresh.current = false;
      return apiGet<Report>('/api/laska/route-sales', { authenticated: true, signal, query: reportQuery, forceRefresh: force });
    },
    retry: false,
    staleTime: 5 * 60_000,
    gcTime: 60 * 60_000,
    networkMode: 'offlineFirst',
  });
  const accessDenied = report.error instanceof ApiError && [401, 403].includes(report.error.status);
  const snapshot = useAnalyticsSnapshot<Report>('/api/laska/route-sales', reportQuery, !report.data && report.isFetching && !accessDenied);
  const data = accessDenied ? undefined : report.data ?? snapshot;
  const rows = useMemo(() => data?.rows ?? [], [data]);
  const agents = data?.agents ?? filterQuery.data?.agents ?? [];
  const departments = [
    ...new Set(agents.flatMap(a => a.departments).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b, 'uk'));
  const availableAgents = agents.filter(
    a => !department || a.departments.includes(department)
  );
  const localities = [
    ...new Set(rows.map(r => r.locality_name ?? '').filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b, 'uk'));
  const labels = data ? labelsFor(data.currentWeek) : [];
  const groupScope: GroupScope = {
    email,
    department: selectDepartment ? department : '',
    group,
    metric,
    unit,
    labels,
    currentWeek: data?.currentWeek ?? '',
  };
  const visible = rows.filter(
    r =>
      (seasonal || !r.is_seasonal) &&
      (!day || r.day === day) &&
      (!selectedLocalities.size ||
        selectedLocalities.has(r.locality_name ?? '')) &&
      (trend === null ||
        (trend === 'growth' ? r.weeks[10] > avg(r) : r.weeks[10] < avg(r))) &&
      search
        .trim()
        .toLocaleLowerCase('uk-UA')
        .split(/\s+/)
        .every(q =>
          [r.store_name, r.store_code, r.locality_name]
            .join(' ')
            .toLocaleLowerCase('uk-UA')
            .includes(q)
        )
  );
  const unique = new Set(visible.map(r => r.agent_key + ':' + r.store_code))
    .size;
  const totals = Array.from({ length: 11 }, (_, i) => total(visible, i));
  const average = totals.slice(0, 10).reduce((a, b) => a + b, 0) / 10;
  const changeAgent = (value: string) => {
    setAgent(value);
    setSelectedLocalities(new Set());
  };
  const toggleLocality = (name: string, checked: boolean) =>
    setSelectedLocalities(previous => {
      const next = new Set(previous);
      if (checked) next.add(name);
      else next.delete(name);
      return next;
    });
  async function exportExcel() {
    if (!data || !visible.length) return;
    setExporting(true);
    setExportError('');
    try {
      const { Workbook } = await import('exceljs');
      const wb = new Workbook();
      const ws = wb.addWorksheet(
        (
          agents.find(a => a.id === data.selectedAgent)?.name ?? 'Маршрути'
        ).slice(0, 31),
        { views: [{ state: 'frozen', xSplit: 3, ySplit: 3 }] }
      );
      ws.addRow(['Продажі по маршрутах, ' + unit]);
      ws.addRow([
        'Група: ' + (group || 'Усі') + ' | Поточний тиждень незавершений',
      ]);
      ws.addRow([
        'День тижня',
        'Торгова точка',
        'Населений пункт',
        ...labels.slice(0, 10),
        'Сер.',
        labels[10],
        '+/−',
        'Акт.',
      ]);
      ws.mergeCells('A1:Q1');
      ws.mergeCells('A2:Q2');
      ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 15 };
      ws.getRow(1).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF217346' },
      };
      ws.getRow(3).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      ws.getRow(3).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF217346' },
      };
      for (const p of visible) {
        const r = ws.addRow([
          p.day,
          p.store_name,
          p.locality_name ?? '',
          ...p.weeks.slice(0, 10),
          avg(p),
          p.weeks[10],
          p.weeks[10] - avg(p),
          active(p),
        ]);
        for (let i = 4; i <= 16; i++) r.getCell(i).numFmt = '#,##0.00';
        for (let i = 4; i <= 13; i++)
          if (r.getCell(i).value === 0)
            r.getCell(i).fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: 'FFFBE3E3' },
            };
        if (p.is_seasonal)
          for (let i = 1; i <= 3; i++)
            r.getCell(i).fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: 'FFFFF0B3' },
            };
        r.getCell(15).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFDCEAFF' },
        };
      }
      const end = ws.rowCount;
      ws.autoFilter = {
        from: { row: 3, column: 1 },
        to: { row: end, column: 17 },
      };
      const sum = ws.addRow([
        '',
        'РАЗОМ',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
      ]);
      for (const i of [...Array.from({ length: 10 }, (_, j) => j + 4), 15]) {
        const c = ws.getColumn(i).letter;
        sum.getCell(i).value = {
          formula: 'SUBTOTAL(109,' + c + '4:' + c + end + ')',
          result: totals[i === 15 ? 10 : i - 4],
        };
        sum.getCell(i).numFmt = '#,##0.00';
      }
      sum.getCell(14).value = {
        formula: 'AVERAGE(D' + sum.number + ':M' + sum.number + ')',
        result: average,
      };
      sum.getCell(16).value = {
        formula: 'O' + sum.number + '-N' + sum.number,
        result: totals[10] - average,
      };
      for (const i of [14, 16]) sum.getCell(i).numFmt = '#,##0.00';
      sum.font = { bold: true };
      sum.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFD5EBD7' },
      };
      ws.columns.forEach((c, i) => {
        c.width = i === 1 ? 42 : i === 2 ? 18 : i === 0 ? 8 : 12;
      });
      ws.properties.outlineProperties = {
        summaryRight: true,
        summaryBelow: true,
      };
      for (let i = 4; i <= 13; i++) {
        ws.getColumn(i).outlineLevel = 1;
        ws.getColumn(i).hidden = true;
      }
      ws.pageSetup = {
        paperSize: 9,
        orientation: 'landscape',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        printTitlesRow: '1:3',
      };
      const buffer = await wb.xlsx.writeBuffer();
      const url = URL.createObjectURL(
        new Blob([new Uint8Array(buffer)], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        })
      );
      const link = document.createElement('a');
      link.href = url;
      link.download =
        'SODA_Продажі_маршрути_' + data.currentWeek + '_' + metric + '.xlsx';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setExportError('Не вдалося сформувати Excel. Спробуйте ще раз.');
    } finally {
      setExporting(false);
    }
  }
  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <div>
          <h2>Продажі по маршрутах</h2>
          <p>10 завершених тижнів + поточний · {unit}</p>
          <AnalyticsFreshness path="/api/laska/route-sales" query={reportQuery} fetching={report.isFetching} onRefresh={() => { forceRefresh.current = true; void report.refetch(); }} />
        </div>
        <button
          type="button"
          disabled={exporting || !visible.length || report.isFetching}
          onClick={() => void exportExcel()}
        >
          {exporting ? 'Експорт…' : 'Завантажити в Excel'}
        </button>
      </header>
      <RouteSalesFilters
        departments={selectDepartment ? departments : undefined}
        agents={selectAgent ? availableAgents : undefined}
        groups={data?.groups ?? filterQuery.data?.groups ?? []}
        localities={localities}
        days={days.slice(0, 5)}
        department={department}
        agent={agent || data?.selectedAgent || ''}
        group={group}
        search={search}
        day={day}
        seasonal={seasonal}
        trend={trend}
        selectedLocalities={selectedLocalities}
        trendHelp={{
          growth: 'Продажі поточного тижня вищі за середнє за 10 завершених тижнів',
          decline: 'Продажі поточного тижня нижчі за середнє за 10 завершених тижнів',
        }}
        onDepartment={value => { setDepartment(value); changeAgent(''); }}
        onAgent={changeAgent}
        onGroup={setGroup}
        onSearch={setSearch}
        onDay={setDay}
        onSeasonal={setSeasonal}
        onTrend={setTrend}
        onLocality={toggleLocality}
        onClearLocalities={() => setSelectedLocalities(new Set())}
      />

      {report.isPending && !data && <Loader inline label="Завантажуємо продажі…" />}
      {report.isError && (
        <div role="alert">
          {report.error.message}{' '}
          <button type="button" onClick={() => void report.refetch()}>
            Повторити
          </button>
        </div>
      )}
      {exportError && <p role="alert">{exportError}</p>}
      {data && (
        <>
          <div className={styles.metrics}>
            <div>
              <small>ТТ у вибірці</small>
              <strong>{unique}</strong>
              <small>{visible.length} маршрутних позицій</small>
            </div>
            <div>
              <small>Середнє за тиждень</small>
              <strong>
                {money(average)} {unit}
              </strong>
            </div>
            <div>
              <small>Поточний тиждень</small>
              <strong>
                {money(totals[10])} {unit}
              </strong>
              <small>Незавершений</small>
            </div>
          </div>
          <div className={styles.buttons}>
            {(['uah', 'kg'] as const).map(m => (
              <button
                type="button"
                key={m}
                aria-pressed={metric === m}
                onClick={() => setMetric(m)}
              >
                {m === 'uah' ? 'грн' : 'кг'}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setViewOverride(alternateView === defaultView ? null : alternateView)}
            >
              {alternateView === 'table' ? 'Таблиця' : 'Картки'}
            </button>
            <button
              type="button"
              aria-expanded={historyOpen}
              onClick={() => setHistoryOpen(v => !v)}
            >
              {historyOpen ? '− Згорнути історію' : '+ Розгорнути історію'}
            </button>
          </div>
          {!visible.length && <p>Торгових точок за фільтрами немає.</p>}
          <div className={styles[view]}>
            <div className={styles.tableWrap}>
              <table className={styles.table} data-history-open={historyOpen}>
                <thead>
                  <tr>
                    <th>День</th>
                    <th>Торгова точка</th>
                    <th>Населений пункт</th>
                    {historyOpen &&
                      labels.slice(0, 10).map(l => <th key={l}>{l}</th>)}
                    <th>Сер.</th>
                    <th className={styles.current}>{labels[10]}</th>
                    <th title="Поточний мінус середнє за 10 завершених тижнів">
                      +/−
                    </th>
                    <th>Акт.</th>
                  </tr>
                </thead>
                <tbody>
                  {days.map(d => {
                    const rr = visible.filter(r => r.day === d);
                    return (
                      rr.length > 0 && (
                        <DayRows
                          key={d}
                          day={d}
                          rows={rr}
                          historyOpen={historyOpen}
                          scope={groupScope}
                          expandedPoint={expandedPoint}
                          onToggle={key => setExpandedPoint(previous => previous === key ? null : key)}
                        />
                      )
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <th colSpan={3}>Разом</th>
                    {historyOpen &&
                      totals
                        .slice(0, 10)
                        .map((v, i) => <th key={i}>{money(v)}</th>)}
                    <th>{money(average)}</th>
                    <th className={styles.current}>{money(totals[10])}</th>
                    <th
                      className={
                        totals[10] - average > 0
                          ? styles.positive
                          : totals[10] - average < 0
                            ? styles.negative
                            : undefined
                      }
                    >
                      {difference(totals[10] - average)}
                    </th>
                    <th>—</th>
                  </tr>
                </tfoot>
              </table>
            </div>
            <div className={styles.cardsWrap}>
              {days.map(d => {
                const rr = visible.filter(r => r.day === d);
                return (
                  rr.length > 0 && (
                    <section key={d}>
                      <h3>
                        {d} · {rr.length} ТТ · {money(total(rr, 10))} {unit}
                      </h3>
                      {rr.map(p => (
                        <RoutePointCard point={p} scope={groupScope} key={pointKey(p)}>
                          <summary>
                            <strong>{p.store_name}</strong>
                            <small>
                              {p.locality_name || 'Без населеного пункту'}
                              {p.is_seasonal ? ' · Сезонна' : ''}
                            </small>
                            <div className={styles.cardMetrics}>
                              <span>
                                Середнє <b>{money(avg(p))}</b>
                              </span>
                              <span>
                                Поточний <b>{money(p.weeks[10])}</b>
                              </span>
                              <span>
                                +/−{' '}
                                <b
                                  className={
                                    p.weeks[10] > avg(p)
                                      ? styles.positive
                                      : p.weeks[10] < avg(p)
                                        ? styles.negative
                                        : undefined
                                  }
                                >
                                  {difference(p.weeks[10] - avg(p))}
                                </b>
                              </span>
                              <span>{active(p)}/10</span>
                            </div>
                            <div className={styles.heat}>
                              {p.weeks.map((v, i) => (
                                <span
                                  key={i}
                                  title={labels[i] + ': ' + money(v)}
                                  className={
                                    i === 10
                                      ? styles.current
                                      : v > 0
                                        ? styles.good
                                        : styles.missing
                                  }
                                />
                              ))}
                            </div>
                          </summary>
                          <div className={styles.chart}>
                            {p.weeks.map((v, i) => (
                              <div key={i}>
                                <small>{money(v)}</small>
                                <span
                                  className={
                                    i === 10
                                      ? styles.current
                                      : v > 0
                                        ? styles.good
                                        : styles.missing
                                  }
                                  style={{
                                    height: Math.max(
                                      3,
                                      (Math.max(0, v) /
                                        Math.max(1, ...p.weeks)) *
                                        64
                                    ),
                                  }}
                                />
                                <small>{labels[i].slice(0, 5)}</small>
                              </div>
                            ))}
                          </div>
                        </RoutePointCard>
                      ))}
                    </section>
                  )
                );
              })}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
function pointKey(point: Point) {
  return JSON.stringify([point.agent_key, point.store_code, point.day]);
}

function DayRows({ day, rows, historyOpen, scope, expandedPoint, onToggle }: {
  day: string;
  rows: Point[];
  historyOpen: boolean;
  scope: GroupScope;
  expandedPoint: string | null;
  onToggle: (key: string) => void;
}) {
  const detailId = useId();
  const average = rows.reduce((sum, point) => sum + avg(point), 0);
  const current = total(rows, 10);
  return (
    <>
      {rows.map(point => {
        const key = pointKey(point);
        const open = expandedPoint === key;
        const delta = point.weeks[10] - avg(point);
        return (
          <Fragment key={key}>
            <tr>
              <td>{day}</td>
              <td className={point.is_seasonal ? styles.seasonal : undefined}>
                <button
                  type="button"
                  className={styles.pointExpander}
                  aria-expanded={open}
                  aria-controls={open ? detailId : undefined}
                  onClick={() => onToggle(key)}
                >
                  <span aria-hidden="true">{open ? '▾' : '▸'}</span>
                  {point.store_name}
                </button>
              </td>
              <td>{point.locality_name}</td>
              {historyOpen && point.weeks.slice(0, 10).map((value, index) => (
                <td key={index} className={value === 0 ? styles.missing : undefined}>{money(value)}</td>
              ))}
              <td>{money(avg(point))}</td>
              <td className={styles.current}>{money(point.weeks[10])}</td>
              <td className={delta > 0 ? styles.positive : delta < 0 ? styles.negative : undefined}>{difference(delta)}</td>
              <td>{active(point)}/10</td>
            </tr>
            {open && (
              <tr className={styles.pointDetail} id={detailId}>
                <td colSpan={historyOpen ? 17 : 7}>
                  <RouteSalesGroups point={point} scope={scope} inline />
                </td>
              </tr>
            )}
          </Fragment>
        );
      })}
      <tr className={styles.subtotal}>
        <th colSpan={3}>Разом {day}</th>
        {historyOpen && Array.from({ length: 10 }, (_, index) => <td key={index}>{money(total(rows, index))}</td>)}
        <td>{money(average)}</td>
        <td className={styles.current}>{money(current)}</td>
        <td className={current > average ? styles.positive : current < average ? styles.negative : undefined}>
          {difference(current - average)}
        </td>
        <td>—</td>
      </tr>
    </>
  );
}
