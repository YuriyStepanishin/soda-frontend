import { useEffect, useRef, type ReactNode } from 'react';
import styles from './RouteSalesPage.module.css';

export type RouteAgent = { id: string; name: string; departments: string[] };
export type RouteTrend = 'growth' | 'decline' | null;

type Props = {
  departments?: string[];
  agents?: RouteAgent[];
  allAgents?: boolean;
  agentLabel?: string;
  allAgentsLabel?: string;
  emptyAgentsLabel?: string;
  analysisToggles?: ReactNode;
  groups: string[];
  localities: string[];
  days?: string[];
  department: string;
  agent: string;
  group: string;
  search: string;
  day?: string;
  seasonal: boolean;
  trend: RouteTrend;
  selectedLocalities: ReadonlySet<string>;
  trendHelp: { growth: string; decline: string };
  onDepartment: (value: string) => void;
  onAgent: (value: string) => void;
  onGroup: (value: string) => void;
  onSearch: (value: string) => void;
  onDay?: (value: string) => void;
  onSeasonal: (value: boolean) => void;
  onTrend: (value: RouteTrend) => void;
  onLocality: (name: string, checked: boolean) => void;
  onClearLocalities: () => void;
};

export default function RouteSalesFilters({
  departments, agents, allAgents, agentLabel = 'Торговий представник', allAgentsLabel = 'Усі торгові',
  emptyAgentsLabel = 'Немає маршрутів', analysisToggles, groups, localities, days, department, agent, group, search, day, seasonal, trend,
  selectedLocalities, trendHelp, onDepartment, onAgent, onGroup, onSearch, onDay, onSeasonal, onTrend, onLocality,
  onClearLocalities,
}: Props) {
  const localityFilter = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      const filter = localityFilter.current;
      if (filter?.open && event.target instanceof Node && !filter.contains(event.target)) filter.open = false;
    }
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, []);

  return (
    <details className={styles.filterBox} open>
      <summary>Фільтри</summary>
      <div className={styles.filters}>
        {departments && (
          <label>
            Відділ
            <select value={department} onChange={event => onDepartment(event.target.value)}>
              <option value="">Усі відділи</option>
              {departments.map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
        )}
        {agents && (
          <label>
            {agentLabel}
            <select value={agent} onChange={event => onAgent(event.target.value)}>
              {allAgents && <option value="">{allAgentsLabel}</option>}
              {!allAgents && !agents.length && <option value="">{emptyAgentsLabel}</option>}
              {agents.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
        )}
        <details
          ref={localityFilter}
          className={styles.localityFilter}
          onKeyDown={event => {
            if (event.key !== 'Escape' || !event.currentTarget.open) return;
            event.stopPropagation();
            event.currentTarget.open = false;
            event.currentTarget.querySelector('summary')?.focus();
          }}
        >
          <summary>
            <span>Населений пункт</span>
            <span className={styles.localityTrigger}>
              {selectedLocalities.size ? 'Обрано: ' + selectedLocalities.size : 'Усі'}
            </span>
          </summary>
          <div className={styles.localityOptions}>
            <button type="button" disabled={!selectedLocalities.size} onClick={onClearLocalities}>Скинути вибір</button>
            {!localities.length && <small>Немає населених пунктів</small>}
            {localities.map(name => (
              <label key={name}>
                <input type="checkbox" checked={selectedLocalities.has(name)} onChange={event => onLocality(name, event.target.checked)} />
                <span>{name}</span>
              </label>
            ))}
          </div>
        </details>
        <label>
          Група товарів
          <select value={group} onChange={event => onGroup(event.target.value)}>
            <option value="">Усі групи</option>
            {groups.map(value => <option key={value}>{value}</option>)}
          </select>
        </label>
        <label>
          Пошук ТТ
          <input type="search" value={search} onChange={event => onSearch(event.target.value)} placeholder="Назва торгової точки, код, населений пункт" />
        </label>
      </div>
      {!!days?.length && onDay && <div className={styles.buttons} role="group" aria-label="День маршруту">
        {['', ...days].map(value => (
          <button type="button" key={value} aria-pressed={day === value} onClick={() => onDay(value)}>
            {value || 'Усі дні'}
          </button>
        ))}
      </div>}
      <div className={styles.toggles}>
        <label>
          <input type="checkbox" role="switch" checked={seasonal} onChange={event => onSeasonal(event.target.checked)} />
          Показати сезонних клієнтів
        </label>
        <label title={trendHelp.growth}>
          <input type="checkbox" role="switch" checked={trend === 'growth'} onChange={event => onTrend(event.target.checked ? 'growth' : null)} />
          Приріст продажів
        </label>
        <label title={trendHelp.decline}>
          <input type="checkbox" role="switch" checked={trend === 'decline'} onChange={event => onTrend(event.target.checked ? 'decline' : null)} />
          Падіння продажів
        </label>
        {analysisToggles}
      </div>
    </details>
  );
}
