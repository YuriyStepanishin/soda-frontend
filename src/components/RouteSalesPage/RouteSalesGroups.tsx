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

export default function RouteSalesGroups({ point, scope }: {
  point: GroupPoint;
  scope: GroupScope;
  inline?: boolean;
}) {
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
    staleTime: 5 * 60_000,
    gcTime: 60 * 60_000,
    networkMode: 'offlineFirst',
  });
  const groups = detail.data ?? [];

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
    </section>
  );
}
