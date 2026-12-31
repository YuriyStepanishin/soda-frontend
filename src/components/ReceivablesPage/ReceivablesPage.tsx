import { receivablesRefresh } from '../../platform/receivablesRefresh';
import BackButton from '../BackButton/BackButton';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getAuthSession } from '../../api/auth';
import {
  fetchReceivableInvoice,
  fetchReceivables,
  importReceivables,
  type DebtFilters,
  type DebtStatus,
  type DebtRepresentative,
  type Receivable,
} from '../../api/receivables';
import Loader from '../Loader/Loader';
import Modal from '../Navigation/Modal';
import { formatDebtShare } from '../../utils/debtShare';
import styles from './ReceivablesPage.module.css';
const labels: Record<DebtStatus, string> = {
  current: 'Поточна',
  overdue: 'Прострочка 14+',
  penalty: 'Штраф ТП 21+',
  prepayment: 'Переплата',
};
const currency = (value: number) =>
  new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' }).format(
    value
  );
const shortDate = (date: string) => date.split('-').reverse().join('.');
const quantity = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 6 });
const displayMoney = (value: number | null) => value === null ? '—' : currency(value);
const representativeKey = (option: DebtRepresentative) =>
  JSON.stringify([option.agent, option.route]);
const allStatuses = Object.keys(labels) as DebtStatus[];

function InvoiceModal({ invoice, email, onClose }: {
  invoice: Receivable;
  email: string | undefined;
  onClose: () => void;
}) {
  const query = useQuery({
    queryKey: ['receivable-invoice', 'laska', email, invoice.id, invoice.date, invoice.number, invoice.store, invoice.route],
    queryFn: ({ signal }) => fetchReceivableInvoice(invoice, signal),
    retry: false,
  });
  const data = query.data;

  return <Modal wide title={`${invoice.type === 'return' ? 'Повернення' : 'Накладна'} № ${invoice.number}`} onClose={onClose}>
    <p>{data?.store ?? invoice.store} · {shortDate(data?.date ?? invoice.date)}</p>
    <p>Сума документа <strong>{displayMoney(data ? data.amount : invoice.amount)}</strong></p>
    {query.isPending && <Loader inline label="Завантажуємо позиції накладної…" />}
    {query.isError && <div role="alert">
      <p>{query.error.message}</p>
      <button type="button" onClick={() => void query.refetch()}>Повторити</button>
    </div>}
    {data && (data.items.length ? <>
      <div className={styles.invoiceItems}>
        <table aria-label="Позиції накладної">
          <thead><tr>
            <th scope="col">Товар</th><th scope="col">Кількість</th><th scope="col">Ціна</th><th scope="col">Сума</th>
          </tr></thead>
          <tbody>{data.items.map(item => <tr key={item.id}>
            <td>{item.name}{item.code && <small>{item.code}</small>}</td>
            <td>{item.quantity === null ? '—' : quantity.format(item.quantity)}</td>
            <td>{displayMoney(item.price)}</td>
            <td>{displayMoney(item.amount)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p>Разом за позиціями <strong>{displayMoney(data.itemsTotal)}</strong></p>
    </> : <p role="status">Товарні позиції цієї накладної в даних продажів не знайдено.</p>)}
  </Modal>;
}
function groupInvoices(rows: Receivable[]) {
  const groups = new Map<
    string,
    {
      key: string;
      store: string;
      agent: string | null;
      route: string;
      network: boolean;
      balance: number | null;
      rows: Receivable[];
    }
  >();
  for (const row of rows) {
    const key = JSON.stringify([row.agent, row.route, row.store]);
    if (!groups.has(key))
      groups.set(key, {
        key,
        store: row.store,
        agent: row.agent,
        route: row.route,
        network: row.network,
        balance: row.storeBalance ?? null,
        rows: [],
      });
    groups.get(key)!.rows.push(row);
  }
  return [...groups.values()];
}
export default function ReceivablesPage({ onBack, store }: {
  onBack: () => void;
  store?: { code: string; agent: string };
}) {
  const user = getAuthSession()?.user;
  const [filters, setFilters] = useState<DebtFilters>({
    representatives: [],
    search: '',
    storeCode: store?.code,
    storeAgent: store?.agent,
    statuses: allStatuses,
    page: 1,
  });
  const [search, setSearch] = useState('');
  const [activeInvoice, setActiveInvoice] = useState<Receivable | null>(null);
  const [minDaysInput, setMinDaysInput] = useState('');
  const [notice, setNotice] = useState('');
  const pickerRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !pickerRef.current?.contains(event.target)
      )
        pickerRef.current?.removeAttribute('open');
    };
    const closeEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') pickerRef.current?.removeAttribute('open');
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeEscape);
    };
  }, []);
  const queryClient = useQueryClient();
  const key = ['receivables', 'laska', user?.email ?? getAuthSession()?.email];
  const query = useQuery({
    queryKey: [...key, filters],
    queryFn: async ({ signal }) => {
      const firstPage = await fetchReceivables(filters, signal);
      if (!store || firstPage.pagination.pages <= 1) return firstPage;

      const rows = [...firstPage.rows];
      for (let page = 2; page <= firstPage.pagination.pages; page += 1) {
        const next = await fetchReceivables({ ...filters, page }, signal);
        rows.push(...next.rows);
      }
      return { ...firstPage, rows };
    },
    ...receivablesRefresh,
  });
  const importer = useMutation({
    mutationFn: importReceivables,
    onSuccess: async result => {
      setNotice(
        result.skippedOlder
          ? 'Файл старіший за дані в Neon. Поточні залишки збережені.'
          : result.processed
            ? `Таблицю оновлено: ${result.inserted} накладних.`
            : ''
      );
      if (result.cleanupErrors?.length)
        setNotice(
          value =>
            value +
            ' Дані збережені, але файл поки залишився у папці завантажень.'
        );
      await queryClient.invalidateQueries({ queryKey: key });
    },
  });
  const toggleRepresentative = (option: DebtRepresentative) =>
    setFilters(previous => ({
      ...previous,
      page: 1,
      representatives: previous.representatives.some(
        value => representativeKey(value) === representativeKey(option)
      )
        ? previous.representatives.filter(
            value => representativeKey(value) !== representativeKey(option)
          )
        : [...previous.representatives, option],
    }));
  const toggleStatus = (status: DebtStatus) =>
    setFilters(previous => ({
      ...previous,
      page: 1,
      statuses: previous.statuses.includes(status)
        ? previous.statuses.filter(value => value !== status)
        : [...previous.statuses, status],
    }));
  const data = query.data;
  const representatives = data?.options ?? [];
  const groups = groupInvoices(data?.rows ?? []);
  return (
    <section className={styles.page}>
      {!store && <header className={styles.header}>
        <div>
          <BackButton onBack={onBack} />
          <h1>Дебіторка</h1>
        </div>

      </header>}
      {(query.error || importer.error) && (
        <p role="alert" className={styles.error}>
          {(query.error || importer.error)?.message}
        </p>
      )}
      {notice && (
        <p role="status" className={styles.notice}>
          {notice}
        </p>
      )}
      {data?.metadata && (
        <p className={styles.updated}>
          Дані станом на <strong>{shortDate(data.metadata.report_date)}</strong>
        </p>
      )}
      {!store && !!data?.metadata?.unmatched_routes && (
        <p className={styles.notice}>
          ПТТ без зіставленого агента: {data.metadata.unmatched_routes}. Ці
          борги доступні керівнику для перевірки.
        </p>
      )}
      {data && (
        <section className={styles.summary} aria-label="Підсумки дебіторки">
          {[
            ['Сальдо', data.totals.balance],
            ['Борг', data.totals.debt],
            ['Прострочка 14+', data.totals.overdue, 'overdue'],
            ['Сальдо 21+', data.totals.penalty, 'penalty'],
            [
              'Штраф ТП · 1%',
              data.totals.penaltyAmount ??
                Math.round(data.totals.penalty * 100 * 0.01) / 100,
            ],
            ['Переплата', data.totals.prepayment],
          ].map(([label, value, kind]) => (
            <article key={label}>
              <span>{label}</span>
              <strong>
                {currency(Number(value)).replace(/\s(?=[^\d\s]+$)/u, ' ')}
                {kind && <span className={`${styles.debtShare} ${kind === 'overdue' ? styles.overdueShare : styles.penaltyShare}`} title="Частка від загальної суми боргу">
                  {' '}({formatDebtShare(Number(value), data.totals.debt)})
                </span>}
              </strong>
            </article>
          ))}
        </section>
      )}

      {!store && <form
        className={styles.filters}
        onSubmit={event => {
          event.preventDefault();
          setFilters(previous => ({
            ...previous,
            search: search.trim(),
            minDays: minDaysInput.trim() === '' ? undefined : Math.max(0, Math.floor(Number(minDaysInput))),
            page: 1,
          }));
        }}
      >
        {user?.role !== 'agent' && <div className={styles.representativeFilter}>
          <span id="representatives-label">Торговий представник/ПТТ</span>
          <details ref={pickerRef} className={styles.picker}>
            <summary>
              {filters.representatives.length
                ? `Вибрано: ${filters.representatives.length}`
                : 'Усі доступні'}
              <span aria-hidden="true">⌄</span>
            </summary>
            <div
              className={styles.pickerPanel}
              role="group"
              aria-labelledby="representatives-label"
            >
              <button
                type="button"
                className={styles.clearFilter}
                onClick={() =>
                  setFilters(previous => ({
                    ...previous,
                    representatives: [],
                    page: 1,
                  }))
                }
              >
                Усі доступні / скинути
              </button>
              {representatives.map(option => (
                <label
                  className={styles.checkOption}
                  key={representativeKey(option)}
                >
                  <input
                    type="checkbox"
                    checked={filters.representatives.some(
                      value =>
                        representativeKey(value) === representativeKey(option)
                    )}
                    onChange={() => toggleRepresentative(option)}
                  />
                  <span>
                    <strong>{option.agent || 'Без представника'}</strong>
                    <small>{option.route}</small>
                  </span>
                </label>
              ))}
            </div>
          </details>
        </div>}
        <label className={styles.search}>
          ТТ або накладна
          <input
            type="search"
            enterKeyHint="search"
            value={search}
            onChange={event => setSearch(event.target.value)}
            placeholder="Назва ТТ або номер накладної"
            maxLength={200}
          />
        </label>
        <label className={styles.search}>
          Більш як (днів)
          <input type="number" inputMode="numeric" min="0" step="1" placeholder="Наприклад, 14"
            value={minDaysInput} onChange={event => setMinDaysInput(event.target.value)}
            aria-label="Показати накладні, яким більш як зазначена кількість днів" />
        </label>
        <button type="submit">Знайти</button>
        <fieldset className={styles.statusFilters}>
          <legend>Статуси накладних</legend>
          <label className={styles.statusOption}>
            <input
              type="checkbox"
              checked={filters.statuses.length === allStatuses.length}
              onChange={event =>
                setFilters(previous => ({
                  ...previous,
                  statuses: event.target.checked ? allStatuses : [],
                  page: 1,
                }))
              }
            />
            Усі
          </label>
          {allStatuses.map(status => (
            <label
              key={status}
              className={`${styles.statusOption} ${styles[status]}`}
            >
              <input
                type="checkbox"
                checked={filters.statuses.includes(status)}
                onChange={() => toggleStatus(status)}
              />
              {labels[status]}
            </label>
          ))}
        </fieldset>
      </form>}
      {data && <p role="status">{query.dataUpdatedAt > 1 ? `Дані станом на ${new Date(query.dataUpdatedAt).toLocaleString('uk-UA')}` : 'Збережені дані (час оновлення невідомий)'}{query.isFetching ? ' · Оновлюємо…' : query.isError ? ' · Не вдалося оновити' : ''}</p>}
      {query.isPending ? (
        <Loader />
      ) : data && !data.metadata ? (
        <p className={styles.empty}>
          Дебіторку ще не імпортовано. Завантажте файл «8.xlsx» у папку
          дебіторки на Google Drive.
        </p>
      ) : (
        data && (
          <>
            <p className={styles.hint}>
              Накладних за фільтром: {data.pagination.total} · ТТ за пошуком:{' '}
              {data.totals.stores}
            </p>
            <div className={styles.storeGroups}>
              {groups.map(group => (
                <section
                  key={group.key}
                  className={styles.storeGroup}
                  aria-label={group.store}
                >
                  <header className={styles.storeHeading}>
                    <div>
                      <h2>{group.store}</h2>
                      <p>
                        {group.agent || 'Агента не зіставлено'} · {group.route}
                      </p>
                      {group.network && (
                        <span className={styles.network}>Мережа</span>
                      )}
                    </div>
                    <div className={styles.storeTotal}>
                      <span>
                        {group.balance !== null && group.balance < 0
                          ? 'Переплата ТТ'
                          : 'Заборгованість ТТ'}
                      </span>
                      <strong>
                        {group.balance === null
                          ? '—'
                          : currency(Math.abs(group.balance))}
                      </strong>
                      <small>За всіма накладними ТТ</small>
                    </div>
                  </header>
                  <div className={styles.tableWrap}>
                    <table>
                      <caption className={styles.srOnly}>
                        Накладні: {group.store}
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col">Накладна</th>
                          <th scope="col">Дата</th>
                          <th scope="col">Днів</th>
                          <th scope="col">Статус</th>
                          <th scope="col" className={styles.amount}>
                            Сума документа
                          </th>
                          <th scope="col" className={styles.amount}>
                            Сальдо
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {group.rows.map(row => (
                          <tr key={row.id} className={styles[row.status]}>
                            <td
                              data-label="Накладна"
                              className={styles.invoiceNumber}
                            >
                              <button type="button" className={styles.invoiceLink}
                                onClick={() => setActiveInvoice(row)}>{row.number}</button>
                              {row.type === 'return' && (
                                <small>Повернення</small>
                              )}
                            </td>
                            <td data-label="Дата">{shortDate(row.date)}</td>
                            <td data-label="Днів">{row.days}</td>
                            <td
                              data-label="Статус"
                              className={styles.statusCell}
                            >
                              <span>{labels[row.status]}</span>
                            </td>
                            <td
                              data-label="Сума документа"
                              className={styles.amount}
                            >
                              {row.amount === null ? '—' : currency(row.amount)}
                            </td>
                            <td data-label="Сальдо" className={styles.amount}>
                              <strong>{currency(row.balance)}</strong>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              ))}
              {!data.rows.length && (
                <p className={styles.empty}>
                  {!filters.statuses.length
                    ? 'Оберіть хоча б один статус накладних.'
                    : 'За цими фільтрами накладних немає.'}
                </p>
              )}
            </div>
            {!store && <nav className={styles.pagination} aria-label="Сторінки дебіторки">
              <button
                type="button"
                disabled={filters.page <= 1 || query.isFetching}
                onClick={() =>
                  setFilters(value => ({ ...value, page: value.page - 1 }))
                }
              >
                Назад
              </button>
              <span>
                {data.pagination.page} / {Math.max(1, data.pagination.pages)}
              </span>
              <button
                type="button"
                disabled={
                  filters.page >= data.pagination.pages || query.isFetching
                }
                onClick={() =>
                  setFilters(value => ({ ...value, page: value.page + 1 }))
                }
              >
                Далі
              </button>
            </nav>}
          </>
        )
      )}
      {activeInvoice && <InvoiceModal invoice={activeInvoice} email={user?.email} onClose={() => setActiveInvoice(null)} />}
    </section>
  );
}
