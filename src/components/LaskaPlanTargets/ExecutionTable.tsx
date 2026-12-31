import { useState } from 'react';
import { buildExecutionRows, remainingTarget } from './executionRows';
import { formatQuantity, formatMoney, planUnits } from './planFormat';
import type { Report } from '../../domain/planTypes';
import styles from './LaskaPlanTargets.module.css';

function Percent({ value }: { value: number | null }) {
  if (value == null) return <>—</>;
  return <span className={styles.percent} data-done={value >= 1}>
    {value >= 1 && '✓ '}{(100 * value).toFixed(1).replace('.', ',')}%
    <i><b style={{ width: Math.min(100, Math.max(0, value * 100)) + '%' }} /></i>
  </span>;
}

export function ExecutionTable({ data }: { data: Report }) {
  const [view, setView] = useState('Обсяг');
  const rows = buildExecutionRows(data.facts);
  const paid = rows.filter(row => row.fact.bonus != null && row.fact.bonus > 0);
  const bonus = paid.length && paid.every(row => row.earned != null)
    ? paid.reduce((sum, row) => sum + (row.earned ?? 0), 0) : null;
  const sales = data.turnover == null || data.rate == null ? null : data.turnover * data.rate / 100;
  const total = sales == null || bonus == null ? null : sales + bonus;
  const views = data.financial ? ['Обсяг', 'АКБ', 'Бонус'] : ['Обсяг', 'АКБ'];
  return <>
    {data.financial && <section className={styles.summary} aria-label="Розрахунок винагороди">
      <div><span>Продажі × {formatQuantity(data.rate)}%</span><strong>{formatMoney(sales)}</strong></div>
      <div><span>Бонус KPI</span><strong>{formatMoney(bonus)}</strong></div>
      <div><span>Разом, грн</span><strong>{formatMoney(total)}</strong></div>
    </section>}
    <div className={styles.kpiHead}><strong>Продажі й АКБ</strong><span>Оборот {formatMoney(data.turnover)} грн</span></div>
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
          {data.financial && ['Ставка','Факт','Залишок ТТ'].map(title =>
            <th scope="col" key={title} data-part="Бонус">{title}</th>)}
        </tr></thead>
        <tbody>{rows.map(({ fact, isDumplingTask, coverageFact, progress, coverage, remainingBonus, earned }) =>
          <tr key={fact.id}>
            <th scope="row">{isDumplingTask ? 'Вареники LIMO' : fact.label}<small>{isDumplingTask ? 'Спецзавдання · АКБ, ТТ' : planUnits[fact.metric]}</small></th>
            <td data-part="Обсяг">{isDumplingTask ? "—" : formatQuantity(fact.target)}</td><td data-part="Обсяг"><b>{isDumplingTask ? "—" : formatQuantity(fact.actual)}</b></td>
            <td data-part="Обсяг"><Percent value={isDumplingTask ? null : progress} /></td>
            <td data-part="Обсяг">{isDumplingTask ? "—" : formatQuantity(remainingTarget(fact))}</td>
            <td data-part="АКБ">{formatQuantity(coverageFact?.target)}</td><td data-part="АКБ"><b>{formatQuantity(coverageFact?.actual)}</b></td>
            <td data-part="АКБ"><Percent value={coverage} /></td>
            <td data-part="АКБ">{formatQuantity(remainingTarget(coverageFact))}</td>
            {data.financial && <>
              <td data-part="Бонус">{formatQuantity(fact.bonus)}{fact.bonusMode === 'percent' && fact.bonus != null ? '%' : ''}</td>
              <td data-part="Бонус"><b>{formatMoney(earned)}</b></td>
              <td data-part="Бонус">{remainingBonus != null && remainingTarget(coverageFact) === 0 ? '✓' : formatMoney(remainingBonus)}</td>
            </>}
          </tr>)}</tbody>
      </table>
    </div>
    {rows.filter(row => row.fact.bonusMode === 'percent' && row.fact.bonus != null).map(({ fact, earned }) =>
      <p className={styles.note} key={fact.id}>{fact.label} · {formatMoney(fact.revenue)} грн × {formatQuantity(fact.bonus)}% = <strong>{formatMoney(earned)} грн</strong></p>)}
  </>;
}
