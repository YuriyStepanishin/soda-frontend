import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet } from '../../api/client';
import { executionPath, territoryKey } from '../../api/planTargets';
import { ExecutionTable } from './ExecutionTable';
import { OutletReport } from './OutletReport';
import type { Report } from '../../domain/planTypes';
import styles from './LaskaPlanTargets.module.css';

export function Execution() {
  const cache = useQueryClient();
  const [territory, setTerritory] = useState('');
  const report = useQuery({
    queryKey: ['laska-execution', territory],
    queryFn: ({ signal }) => apiGet<Report>(executionPath(territory),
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
          <select value={data.selected} onChange={e => setTerritory(e.target.value)}>
            {data.options.map(agent => <option key={territoryKey(agent)} value={territoryKey(agent)}>
              {[agent.code, agent.name || 'Без активного ТП'].filter(Boolean).join(' · ')}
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
