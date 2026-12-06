import { useEffect, useId, useRef, useState } from 'react';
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
  metric: Metric;
  threshold: number;
  brand: string;
  displayOrder: number;
  agentPlans: Record<string, number>;
};
type Agent = { name: string; department: string };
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

export default function LaskaPlanTargets({ canEdit }: { canEdit: boolean }) {
  const client = useQueryClient();
  const plans = useQuery({
    queryKey: ['laska-plan-targets'],
    queryFn: ({ signal }) =>
      apiGet<{ rows: Plan[] }>(endpoint, { authenticated: true, signal }),
    staleTime: 60000,
  });
  const [draft, setDraft] = useState<Plan[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [department, setDepartment] = useState('');
  const plansHeading = useRef<HTMLHeadingElement>(null);
  const agentSectionId = useId();
  const selectedPlan = draft.find(row => row.id === selectedId);
  const agents = useQuery({
    queryKey: ['laska-plan-agents'],
    queryFn: ({ signal }) =>
      apiGet<{ rows: Agent[] }>(endpoint + '/agents', {
        authenticated: true,
        signal,
      }),
    enabled: canEdit && Boolean(selectedPlan),
    staleTime: 300000,
  });
  useEffect(() => {
    if (!dirty && plans.data) setDraft(plans.data.rows);
  }, [plans.data, dirty]);
  useEffect(() => {
    if (selectedId) plansHeading.current?.focus();
  }, [selectedId]);

  const agentRows = (agents.data?.rows ?? []).map(agent => ({
    ...agent,
    department: agent.department || 'Без відділу',
  }));
  const departments = [...new Set(agentRows.map(agent => agent.department))];
  const visibleAgents = agentRows.filter(agent => !department || agent.department === department);
  function update(id: string, patch: Partial<Plan>) {
    setDirty(true);
    setMessage('');
    setDraft(rows =>
      rows.map(row => (row.id === id ? { ...row, ...patch } : row))
    );
  }
  function add() {
    setDirty(true);
    setMessage('');
    setDraft(rows => [
      ...rows,
      {
        id: crypto.randomUUID(),
        label: 'Новий показник',
        metric: 'tt_from_x',
        threshold: 5000,
        brand: '',
        displayOrder: rows.length + 1,
        agentPlans: {},
      },
    ]);
  }
  function remove(id: string) {
    if (selectedId === id) setSelectedId(null);
    setDirty(true);
    setMessage('');
    setDraft(rows => rows.filter(row => row.id !== id));
  }

  function updateAgentPlan(plan: Plan, name: string, value: string) {
    const agentPlans = { ...plan.agentPlans };
    if (value === '') delete agentPlans[name];
    else agentPlans[name] = Math.max(0, Number(value) || 0);
    update(plan.id, { agentPlans });
  }

  async function save() {
    setBusy(true);
    setMessage('');
    try {
      const rows = draft.map((row, index) => ({ ...row, displayOrder: index + 1 }));
      await apiPutJson(endpoint, rows, { authenticated: true, tenant: 'laska' });
      client.setQueryData(['laska-plan-targets'], { rows });
      setDirty(false);
      await client.invalidateQueries({ queryKey: ['laska-plan-targets'] });
      setMessage('Плани збережено.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Помилка збереження');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={styles.page}>
      <h1>Планові показники · LASKA</h1>

      <section aria-labelledby="laska-indicators-heading" className={styles.panel}>
        <div className={styles.sectionHeader}>
          <h2 id="laska-indicators-heading">1. Показники</h2>
          {canEdit && plans.data && (
            <button type="button" disabled={busy} onClick={add}>+ Додати показник</button>
          )}
        </div>
        {plans.isLoading && <p>Завантажуємо показники…</p>}
        {plans.isError && (
          <p role="alert">
            Не вдалося отримати показники.{' '}
            <button type="button" onClick={() => void plans.refetch()}>Повторити</button>
          </p>
        )}
        {plans.isSuccess && !draft.length && <p>Планових показників ще немає.</p>}
        {draft.length > 0 && (
          <div className={styles.tableWrap}>
            <table className={styles.indicators}>
              <thead>
                <tr>
                  <th scope="col">Назва</th>
                  <th scope="col">Показник</th>
                  <th scope="col">Поріг</th>
                  <th scope="col">ТМ</th>
                  <th scope="col">Дії</th>
                </tr>
              </thead>
              <tbody>
                {draft.map(row => (
                  <tr key={row.id} data-selected={selectedId === row.id}>
                    <td>
                      <input
                        aria-label="Назва показника"
                        value={row.label}
                        disabled={!canEdit || busy}
                        maxLength={160}
                        onChange={e => update(row.id, { label: e.target.value })}
                      />
                    </td>
                    <td>
                      <select
                        aria-label="Тип показника"
                        value={row.metric}
                        disabled={!canEdit || busy}
                        onChange={e => update(row.id, { metric: e.target.value as Metric })}
                      >
                        {Object.entries(metrics).map(([key, label]) => (
                          <option key={key} value={key}>{label}</option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <input
                        aria-label="Поріг"
                        type="number"
                        min="0"
                        step="any"
                        disabled={!canEdit || busy}
                        value={row.threshold}
                        onChange={e => update(row.id, {
                          threshold: Math.max(0, Number(e.target.value) || 0),
                        })}
                      />
                    </td>
                    <td>
                      <input
                        aria-label="Торгова марка"
                        value={row.brand}
                        disabled={!canEdit || busy}
                        placeholder="Усі ТМ"
                        onChange={e => update(row.id, { brand: e.target.value })}
                      />
                    </td>
                    <td>
                      <div className={styles.rowActions}>
                        <button
                          type="button"
                          aria-pressed={selectedId === row.id}
                          aria-controls={agentSectionId}
                          aria-label={['Плани ТП', row.label || metrics[row.metric]].join(' · ')}
                          onClick={() => {
                            if (selectedId === row.id) plansHeading.current?.focus();
                            else setSelectedId(row.id);
                          }}
                        >
                          Плани ТП
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            className={styles.remove}
                            disabled={busy}
                            aria-label={['Видалити показник', row.label || metrics[row.metric]].join(' · ')}
                            onClick={() => remove(row.id)}
                          >
                            Видалити
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section
        id={agentSectionId}
        aria-labelledby="laska-agent-plans-heading"
        className={styles.panel}
        hidden={!selectedPlan}
      >
        <h2 id="laska-agent-plans-heading" ref={plansHeading} tabIndex={-1}>
          2. Торгові представники
        </h2>
        {selectedPlan && (
          <>
            <div className={styles.sectionHeader}>
              <p>
                Обраний показник — <strong>{selectedPlan.label || metrics[selectedPlan.metric]}</strong>
              </p>
              {canEdit && (
                <label className={styles.department}>
                  Відділ
                  <select value={department} onChange={e => setDepartment(e.target.value)}>
                    <option value="">Усі відділи</option>
                    {departments.map(name => <option key={name}>{name}</option>)}
                  </select>
                </label>
              )}
            </div>
            {canEdit && agents.isLoading && <p>Завантажуємо торгових представників…</p>}
            {canEdit && agents.isError && (
              <p role="alert">
                Не вдалося отримати список ТП.{' '}
                <button type="button" onClick={() => void agents.refetch()}>Повторити</button>
              </p>
            )}
            {canEdit && agents.isSuccess && !visibleAgents.length && (
              <p>У цьому списку немає торгових представників.</p>
            )}
            {(!canEdit || visibleAgents.length > 0) && (
              <table className={styles.agentPlans}>
                <thead>
                  <tr>
                    <th scope="col">Торговий представник</th>
                    <th scope="col">План, {planUnits[selectedPlan.metric]}</th>
                  </tr>
                </thead>
                <tbody>
                  {canEdit ? visibleAgents.map(agent => (
                    <tr key={agent.department + ':' + agent.name}>
                      <th scope="row">
                        {agent.name}
                        {!department && <small>{agent.department}</small>}
                      </th>
                      <td>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          inputMode="decimal"
                          disabled={busy}
                          aria-label={['План', agent.name].join(' · ')}
                          placeholder="Ввести план"
                          value={selectedPlan.agentPlans[agent.name] ?? ''}
                          onChange={e => updateAgentPlan(selectedPlan, agent.name, e.target.value)}
                        />
                      </td>
                    </tr>
                  )) : Object.entries(selectedPlan.agentPlans).map(([name, value]) => (
                    <tr key={name}>
                      <th scope="row">{name}</th>
                      <td>{value.toLocaleString('uk-UA')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {!canEdit && !Object.keys(selectedPlan.agentPlans).length && (
              <p>Плани для цього показника ще не задано.</p>
            )}
          </>
        )}
      </section>

      {canEdit && plans.data && (
        <footer className={styles.actions}>
          <button type="button" disabled={!dirty || busy} onClick={() => void save()}>
            {busy ? 'Зберігаємо…' : 'Зберегти плани'}
          </button>
          {message && <p role="status">{message}</p>}
        </footer>
      )}
    </section>
  );
}
