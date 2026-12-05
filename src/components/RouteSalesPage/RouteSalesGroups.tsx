import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiGet } from '../../api/client';
import { avg, difference, money } from './routeSalesMetrics';
import styles from './RouteSalesPage.module.css';

type Series = { weeks: number[] };
export type GroupPoint = Series & { agent_key: string; store_code: string; day: string };
export type GroupScope = {
  email: string;
  department: string;
  group: string;
  metric: 'uah' | 'kg';
  unit: string;
  currentWeek: string;
  labels: string[];
};
type Group = Series & { name: string };
type Layout = 'list' | 'cards' | 'chart';

const layouts: [Layout, string][] = [['list', 'Список'], ['cards', 'Мінікартки'], ['chart', 'Графік по групі']];

export function RoutePointCard({ children, point, scope }: {
  children: ReactNode;
  point: GroupPoint;
  scope: GroupScope;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details className={styles.point} onToggle={event => {
      if (event.currentTarget === event.target) setOpen(event.currentTarget.open);
    }}>
      {children}
      {open && <RouteSalesGroups point={point} scope={scope} />}
    </details>
  );
}

function GroupDelta({ group }: { group: Group }) {
  const delta = group.weeks[10] - avg(group);
  return <strong className={delta > 0 ? styles.positive : delta < 0 ? styles.negative : undefined}>
    {difference(delta)}
  </strong>;
}

function GroupChart({ group, labels, unit }: { group: Group; labels: string[]; unit: string }) {
  const [week, setWeek] = useState(10);
  const peak = Math.max(1, ...group.weeks);
  return (
    <>
      <div className={styles.groupChart} role="group" aria-label="Продажі групи за тижнями">
        {group.weeks.map((value, index) => (
          <button
            type="button"
            key={labels[index]}
            aria-label={labels[index] + ' · ' + money(value) + ' ' + unit}
            aria-pressed={index === week}
            onClick={() => setWeek(index)}
          >
            <span aria-hidden="true" data-current={index === 10}
              style={{ height: Math.max(4, Math.max(0, value) / peak * 100) + '%' }} />
            <small>{labels[index]}</small>
          </button>
        ))}
      </div>
      <p className={styles.groupReadout} aria-live="polite">
        {labels[week]} · {money(group.weeks[week])} {unit}
      </p>
    </>
  );
}

export default function RouteSalesGroups({ point, scope, inline = false }: {
  point: GroupPoint;
  scope: GroupScope;
  inline?: boolean;
}) {
  const [layout, setLayout] = useState<Layout>('list');
  const [selectedName, setSelectedName] = useState('');
  const detail = useQuery({
    queryKey: ['laska-route-sales-groups', scope.email, scope.department, scope.group, scope.metric,
      scope.currentWeek, point.agent_key, point.store_code, point.day],
    queryFn: async ({ signal }) => {
      const data = await apiGet<{ currentWeek: string; groups: Group[] }>('/api/laska/route-sales/groups', {
        authenticated: true,
        signal,
        query: {
          department: scope.department || undefined,
          group: scope.group || undefined,
          metric: scope.metric,
          agent: point.agent_key,
          store: point.store_code,
          day: point.day,
        },
      });
      if (data.currentWeek !== scope.currentWeek) {
        throw new Error('Почався новий тиждень. Оновіть звіт, щоб переглянути групи.');
      }
      return data.groups;
    },
    retry: false,
    staleTime: 60_000,
  });
  const groups = detail.data ?? [];
  const selected = groups.find(group => group.name === selectedName) ?? groups[0];
  const effectiveLayout = inline ? 'list' : layout;

  return (
    <section className={styles.groupBreakdown} aria-label="Продажі по групах товарів">
      <h4>По групах товарів · {scope.unit}</h4>
      {detail.isPending && <p role="status">Завантажуємо продажі по групах…</p>}
      {detail.isError && (
        <p role="alert">
          {detail.error.message || 'Не вдалося завантажити продажі по групах.'}{' '}
          <button type="button" onClick={() => void detail.refetch()}>Повторити</button>
        </p>
      )}
      {detail.isSuccess && !groups.length && <p>За цей період продажів по групах немає.</p>}
      {groups.length > 0 && (
        <>
          {!inline && (
            <div className={styles.groupControls} role="group" aria-label="Вигляд груп товарів">
              {layouts.map(([value, label]) => (
                <button type="button" key={value} aria-pressed={layout === value} onClick={() => setLayout(value)}>
                  {label}
                </button>
              ))}
            </div>
          )}
          {effectiveLayout === 'cards' ? (
            <div className={styles.groupCards}>
              {groups.map(group => (
                <article key={group.name} className={styles.groupCard}>
                  <strong>{group.name}</strong>
                  <div className={styles.groupCardValues}>
                    <span><small>Середнє</small>{money(avg(group))}</span>
                    <span><small>Поточний</small>{money(group.weeks[10])}</span>
                    <span><small>+/−</small><GroupDelta group={group} /></span>
                  </div>
                  {point.weeks[10] > 0 && group.weeks[10] >= 0 && (
                    <small>{money(100 * group.weeks[10] / point.weeks[10])}% продажів ТТ цього тижня</small>
                  )}
                </article>
              ))}
            </div>
          ) : effectiveLayout === 'chart' && selected ? (
            <>
              <div className={styles.groupControls} role="group" aria-label="Група товарів">
                {groups.map(group => (
                  <button type="button" key={group.name} aria-pressed={selected.name === group.name}
                    onClick={() => setSelectedName(group.name)}>
                    {group.name}
                  </button>
                ))}
              </div>
              <GroupChart key={selected.name} group={selected} labels={scope.labels} unit={scope.unit} />
            </>
          ) : (
            <div className={styles.groupList} role="table" aria-label="Показники груп товарів">
              <div className={styles.groupListRow} role="row">
                <span role="columnheader">Група</span><span role="columnheader">Сер.</span>
                <span role="columnheader">Поточний</span><span role="columnheader">+/−</span>
              </div>
              {groups.map(group => (
                <div className={styles.groupListRow} key={group.name} role="row">
                  <span role="rowheader">{group.name}</span><span role="cell">{money(avg(group))}</span>
                  <span role="cell">{money(group.weeks[10])}</span><span role="cell"><GroupDelta group={group} /></span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
