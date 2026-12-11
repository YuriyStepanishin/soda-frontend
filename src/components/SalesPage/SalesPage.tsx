import { reorderVisibleParameters } from '../../utils/reportHierarchy';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import { prepareSalesReportFile } from '../../utils/exportSalesToExcel';
import type { ResultsExportParams } from '../../utils/exportSalesToExcel';
import type { ReportExportRow } from '../../utils/exportSalesToExcel';
import type { PreparedReportFile } from '../../utils/reportDelivery';
import SalesExcelActions from '../SalesExcelActions';
import {
  fetchSalesFilters,
  fetchSalesReport,
  fetchSalesComparison,
} from '../../api/fetchSales';
import { getActiveTenant } from '../../api/client';
import { queryKeys } from '../../api/queryKeys';
import {
  getCurrentAuthorizedEmail,
  getUserRepresentative,
  getUserRole,
} from '../../config/userRoles';
import styles from './SalesPage.module.css';
import BackButton from '../BackButton/BackButton';
import Loader from '../Loader/Loader';
import { getAuthSession } from '../../api/auth';
import { readSalesSettings, saveSalesSettings, salesOfflineScope } from '../../api/salesOffline';
import SalesFilters from '../SalesFilters/SalesFilters';
import SalesDetailed from '../SalesDetailed/SalesDetailed';
import SalesComparison from '../SalesComparison/SalesComparison';
import { previousYearDate, salesPeriod, type SalesPeriodGrouping, type SalesPeriodPreset } from '../../utils/salesPeriods';
import { useSalesFilters } from '../../hooks/useSalesFilters';

type SalesPageProps = {
  onBack: () => void;
  onOpenSalesByDays: () => void;
};

const HIERARCHY_LABELS: Record<string, string> = {
  group: 'Група',
  subgroup: 'Підгрупа',
  brand: 'ТМ',
  product: 'Товар',
  date: 'Дата',
  store: 'ТТ',
  department: 'Відділ',
  agent: 'ТП',
};

export default function SalesPage({
  onBack,
  onOpenSalesByDays,
}: SalesPageProps) {
  const authEmail = getCurrentAuthorizedEmail();
  const userRole = getUserRole(authEmail);
  const ownRepresentative = getUserRepresentative(authEmail) ?? '';
  const isSupervisor = userRole === 'supervisor';
  const isAgent = userRole === 'agent';
  const canViewVmd = ['admin', 'manager', 'supervisor'].includes(getAuthSession()?.user.role ?? '');
  const activeTenant = getActiveTenant();
  const authScope = JSON.stringify(getAuthSession()?.user ?? null);
  const isLaska = activeTenant === 'laska';

  const {
    filters,
    updateFilters,
    applyFilters,
    backendFilters,
    options,
    setOptions,
  } = useSalesFilters();

  const [metrics, setMetrics] = useState({
    quantity: true,
    weight: true,
    amount: true,
    sku: true,
    stores: true,
    vmd: false,
  });
  const [isReportReady, setIsReportReady] = useState(false);
  const [periodGrouping, setPeriodGrouping] = useState<SalesPeriodGrouping>(() => {
    const saved = readSalesSettings<{ periodGrouping?: SalesPeriodGrouping }>('sales')?.periodGrouping;
    return saved === 'week' || saved === 'month' ? saved : 'date';
  });
  const [compareLastYear, setCompareLastYear] = useState(false);
  const [comparePeriods, setComparePeriods] = useState(false);
  const [manualCompareDates, setCompareDates] = useState({ dateFrom: '', dateTo: '' });
  const compareDates = compareLastYear ? {
    dateFrom: filters.dateFrom ? previousYearDate(filters.dateFrom) : '',
    dateTo: filters.dateTo ? previousYearDate(filters.dateTo) : '',
  } : manualCompareDates;

  const chooseGrouping = (grouping: SalesPeriodGrouping) => {
    setPeriodGrouping(grouping);
    setOptions(previous => ({ ...previous, showDates: true }));
  };

  const choosePeriod = (preset: SalesPeriodPreset) => {
    updateFilters(salesPeriod(preset));
    chooseGrouping(preset === 'year' ? 'month' : 'date');
    setHierarchyOrder(previous => ['date', ...previous.filter(field => field !== 'date')]);
  };
  const [exportError, setExportError] = useState('');
  const [prepared, setPrepared] = useState<{ input: ResultsExportParams; file: PreparedReportFile } | null>(null);
  const exportController = useRef<AbortController | null>(null);
  const [visibleExportRows, setVisibleExportRows] = useState<{ source: ReportExportRow[]; rows: ReportExportRow[] } | null>(null);
  const handleVisibleRowsChange = useCallback((rows: ReportExportRow[], source: ReportExportRow[]) => {
    setVisibleExportRows(previous => previous?.rows === rows && previous.source === source ? previous : { rows, source });
  }, []);
  useEffect(() => () => exportController.current?.abort(), [activeTenant]);

  const numberFormatter = useMemo(
    () =>
      new Intl.NumberFormat('uk-UA', {
        maximumFractionDigits: 2,
      }),
    []
  );

  const hasDateFrom = Boolean(filters.dateFrom);
  const hasDateTo = Boolean(filters.dateTo);
  const isValidPeriod =
    !hasDateFrom || !hasDateTo || filters.dateFrom <= filters.dateTo;
  const hasInvalidDateRange =
    hasDateFrom && hasDateTo && filters.dateFrom > filters.dateTo;
  const compareDateError = comparePeriods && (!compareDates.dateFrom || !compareDates.dateTo)
    ? 'Вкажіть обидві дати другого періоду.'
    : comparePeriods && compareDates.dateFrom > compareDates.dateTo
      ? 'Дата «від» другого періоду більша за дату «до».'
      : '';
  const validComparison = !comparePeriods || !compareDateError;

  const handleUpdateFilters = (values: Partial<typeof filters>) => {
    const nextValues = { ...values };

    if ('department' in values) {
      nextValues.agent = [];
      nextValues.stores = [];
    }

    if ('agent' in values) {
      nextValues.stores = [];
    }

    if ('groups' in values) {
      nextValues.subgroups = [];
      nextValues.brands = [];
      nextValues.products = [];
    }

    if ('subgroups' in values) {
      nextValues.brands = [];
      nextValues.products = [];
    }

    if ('brands' in values) {
      nextValues.products = [];
    }

    updateFilters(nextValues);
  };

  const safeBackendFilters = useMemo(() => {
    const nextFilters = { ...backendFilters };

    if (!isLaska) {
      Reflect.deleteProperty(nextFilters, 'groups');
      Reflect.deleteProperty(nextFilters, 'subgroups');
      Reflect.deleteProperty(nextFilters, 'packings');
    }

    if (hasInvalidDateRange) {
      Reflect.deleteProperty(nextFilters, 'dateFrom');
      Reflect.deleteProperty(nextFilters, 'dateTo');
    }

    return nextFilters;
  }, [backendFilters, hasInvalidDateRange, isLaska]);

  const liveFilterQuery = useMemo(() => {
    const nextFilters = { ...filters };

    if (!isLaska) {
      Reflect.deleteProperty(nextFilters, 'groups');
      Reflect.deleteProperty(nextFilters, 'subgroups');
      Reflect.deleteProperty(nextFilters, 'packings');
    }

    if (hasInvalidDateRange) {
      Reflect.deleteProperty(nextFilters, 'dateFrom');
      Reflect.deleteProperty(nextFilters, 'dateTo');
    }

    return nextFilters;
  }, [filters, hasInvalidDateRange, isLaska]);

  const [hierarchyOrder, setHierarchyOrder] = useState(() => {
    const defaults = Object.keys(HIERARCHY_LABELS);
    try {
      const saved: unknown = JSON.parse(localStorage.getItem('soda:sales:hierarchy-order') || 'null');
      if (Array.isArray(saved)) return [...new Set([...saved.filter((field): field is string => typeof field === 'string' && field in HIERARCHY_LABELS), ...defaults])];
    } catch { /* Use the default order if browser storage is unavailable. */ }
    return defaults;
  });
  const reportFields = useMemo(() => {
    const fields: string[] = [];

    if (isLaska && options.showGroups) fields.push('group');
    if (isLaska && options.showSubgroups) fields.push('subgroup');
    if (options.showBrands) fields.push('brand');
    if (options.showProducts) fields.push('product');
    if (options.showDates) fields.push('date');
    if (options.showByStore) fields.push('store');
    if (options.showByDepartment) fields.push('department');
    if (options.showByAgent) fields.push('agent');

    return hierarchyOrder.filter(field => fields.includes(field)).map(field => field === 'date' ? periodGrouping : field);
  }, [
    hierarchyOrder,
    periodGrouping,
    isLaska,
    options.showByAgent,
    options.showByDepartment,
    options.showByStore,
    options.showBrands,
    options.showDates,
    options.showGroups,
    options.showProducts,
    options.showSubgroups,
  ]);

  const reportQuery = useMemo(
    () => ({
      ...safeBackendFilters,
      reportBy: reportFields.join(','),
    }),
    [safeBackendFilters, reportFields]
  );

  const reportKey = [queryKeys.sales, activeTenant, authScope, 'report', reportQuery];
  const { data: reportData, isFetching: reportFetching, error: reportError } = useQuery({
    queryKey: reportKey,
    networkMode: 'always',
    refetchOnReconnect: 'always',
    retry: false,
    queryFn: ({ signal }) => fetchSalesReport(reportQuery, signal),
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: true,
    refetchInterval: 15 * 60 * 1000,
    enabled: isReportReady && isValidPeriod && !comparePeriods,
  });

  const compareQuery = useMemo(() => ({
    ...reportQuery,
    // Keep the first period from the applied sales filters.
    // The second period is passed separately to /api/sales/compare.
    compareDateFrom: compareDates.dateFrom,
    compareDateTo: compareDates.dateTo,
  }), [reportQuery, compareDates.dateFrom, compareDates.dateTo]);
  const { data: compareData, isFetching: compareFetching, error: compareError } = useQuery({
    queryKey: [queryKeys.sales, activeTenant, authScope, 'compare', compareQuery],
    networkMode: 'always',
    refetchOnReconnect: 'always',
    retry: false,
    queryFn: ({ signal }) => fetchSalesComparison(compareQuery, signal),
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: true,
    refetchInterval: 15 * 60 * 1000,
    enabled: isReportReady && comparePeriods && validComparison && isValidPeriod,
  });

  useEffect(() => {
    if (isReportReady && reportData && !reportFetching && !reportError) saveSalesSettings('sales', { filters, options, periodGrouping });
  }, [isReportReady, reportData, reportFetching, reportError, filters, options, periodGrouping]);

  const [debouncedFilterQuery, setDebouncedFilterQuery] = useState(liveFilterQuery);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedFilterQuery(liveFilterQuery), 250);
    return () => window.clearTimeout(timer);
  }, [liveFilterQuery]);
  const filterCacheScope = salesOfflineScope();
  const filterCacheName = `sales-filter-options:${JSON.stringify(debouncedFilterQuery)}`;
  const { data: filtersData, isFetching: filtersFetching, error: filtersError } = useQuery({
    queryKey: ['sales-filters', activeTenant, authScope, debouncedFilterQuery, filterCacheScope],
    networkMode: 'always',
    refetchOnReconnect: 'always',
    retry: false,
    queryFn: async ({ signal }) => {
      const result = await fetchSalesFilters(debouncedFilterQuery, signal);
      if (!signal.aborted && filterCacheScope && salesOfflineScope() === filterCacheScope) {
        saveSalesSettings(filterCacheName, result);
      }
      return result;
    },
    staleTime: 1000 * 60 * 5,
    enabled: isValidPeriod && !isReportReady,
    refetchOnWindowFocus: true,
    refetchInterval: 15 * 60 * 1000,
    placeholderData: (previous, previousQuery) =>
      readSalesSettings<Awaited<ReturnType<typeof fetchSalesFilters>>>(filterCacheName) ??
      (filterCacheScope && previousQuery?.queryKey[4] === filterCacheScope ? previous : undefined),
  });


  const {
    brands = [],
    groups = [],
    subgroups = [],
    stores = [],
    products = [],
    departments = [],
    agents = [],
  } = filtersData ?? {};

  const detailedRows = reportData?.rows ?? [];
  const detailedTotals = reportData?.totals ?? {
    id: 'total',
    label: 'Разом',
    quantity: 0,
    stores: 0,
    weight: 0,
    amount: 0,
    sku: 0,
  };

  const format = (n: number) => numberFormatter.format(n);

  const handleEditReport = () => {
    exportController.current?.abort();
    setPrepared(null);
    setExportError('');
    setIsReportReady(false);
  };

  const handleGenerateReport = () => {
    if (comparePeriods && (!filters.dateFrom || !filters.dateTo)) return;
    if (!isValidPeriod || !validComparison || !reportFields.length) return;

    applyFilters();
    setIsReportReady(true);
  };

  const selectedSummary = useMemo(() => {
    const period =
      filters.dateFrom || filters.dateTo
        ? `${filters.dateFrom || '...'} — ${filters.dateTo || '...'}`
        : 'Усі дати';
    const parts = [period];

    if (filters.department.length)
      parts.push(`Відділ: ${filters.department.join(', ')}`);
    if (filters.agent.length) parts.push(`ТП: ${filters.agent.join(', ')}`);
    if (isLaska && filters.groups.length)
      parts.push(`Груп: ${filters.groups.length}`);
    if (isLaska && filters.subgroups.length)
      parts.push(`Підгруп: ${filters.subgroups.length}`);
    if (filters.stores.length) parts.push(`ТТ: ${filters.stores.length}`);
    if (filters.brands.length) parts.push(`ТМ: ${filters.brands.length}`);
    if (filters.products.length)
      parts.push(`Товарів: ${filters.products.length}`);
    if (comparePeriods) parts.push(`Порівняння: ${compareDates.dateFrom} — ${compareDates.dateTo}`);
    parts.push(
      `Ієрархія: ${reportFields.map(field => (HIERARCHY_LABELS[field] ?? (field === 'week' ? 'Тиждень' : 'Місяць'))).join(' → ')}`
    );

    return parts;
  }, [filters, isLaska, reportFields, comparePeriods, compareDates]);

  const reportTitle = 'Звіт по вибраній ієрархії';
  const exportInput = useMemo<ResultsExportParams | null>(() => !comparePeriods && reportData && isReportReady && !reportFetching && !reportError ? ({
    rows: visibleExportRows?.source === reportData.rows ? visibleExportRows.rows : reportData.rows,
    totals: reportData.totals, metrics, title: reportTitle,
    reportMeta: selectedSummary.slice(1), tenant: activeTenant,
    dateFrom: backendFilters.dateFrom, dateTo: backendFilters.dateTo,
  }) : null, [comparePeriods, reportData, isReportReady, reportFetching, reportError, visibleExportRows, metrics, selectedSummary, activeTenant, backendFilters.dateFrom, backendFilters.dateTo]);
  const exportFile = prepared?.input === exportInput ? prepared.file : null;

  useEffect(() => {
    if (!exportInput) return;
    const controller = new AbortController();
    exportController.current = controller;
    const prepare = () => {
      if (controller.signal.aborted) return;
      setExportError('');
      void prepareSalesReportFile({ ...exportInput, signal: controller.signal }).then(file => {
        if (!controller.signal.aborted) setPrepared({ input: exportInput, file });
      }).catch(error => {
        if (!controller.signal.aborted) setExportError(error instanceof Error ? error.message : 'Не вдалося підготувати Excel');
      });
    };
    const idle = typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(prepare, { timeout: 1500 }) : null;
    const timer = idle === null ? window.setTimeout(prepare, 100) : null;
    return () => {
      controller.abort();
      if (idle !== null) window.cancelIdleCallback(idle);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [exportInput]);

  const handleBack = () => {
    if (isReportReady) {
      handleEditReport();
      return;
    }

    onBack();
  };

  return (
    <div className={styles.container}>
      <BackButton onBack={handleBack} label={isReportReady ? 'До параметрів' : 'До головної'} />
      {!isReportReady && filtersFetching && !filtersData && <Loader inline label="Завантаження фільтрів…" />}
      {!isReportReady && filtersError ? <p role="alert">{filtersError.message}</p> : null}
      <div className={`${styles.desktopLayout} ${!isReportReady ? styles.configurationLayout : ''}`}>
        {!isReportReady ? (
          <SalesFilters
            filters={filters}
            updateFilters={handleUpdateFilters}
            departments={departments}
            agents={agents}
            stores={stores}
            brands={brands}
            groups={groups}
            subgroups={subgroups}
            products={products}
            identityOptions={filtersData?.identityOptions}
            isLaska={isLaska}
            showDepartment={!isSupervisor && !isAgent}
            showAgent={!isAgent}
            hierarchyOrder={hierarchyOrder}
            onHierarchyOrderChange={ordered => {
              setHierarchyOrder(previous => {
                const next = reorderVisibleParameters(previous, ordered);
                try { localStorage.setItem('soda:sales:hierarchy-order', JSON.stringify(next)); } catch { /* Keep order for this session. */ }
                return next;
              });
            }}
            options={options}
            metrics={metrics}
            canViewVmd={canViewVmd}
            onChangeOptions={setOptions}
            onChangeMetrics={setMetrics}
            onApplyFilters={handleGenerateReport}
            onOpenSalesByDays={onOpenSalesByDays}
            periodGrouping={periodGrouping}
            onGroupingChange={chooseGrouping}
            onPeriodPreset={choosePeriod}
            compareLastYear={compareLastYear}
            onCompareLastYear={() => {
              setCompareLastYear(true);
              setComparePeriods(true);
            }}
            comparePeriods={comparePeriods}
            onComparePeriodsChange={checked => {
              setComparePeriods(checked);
              if (!checked) setCompareLastYear(false);
            }}
            compareDateFrom={compareDates.dateFrom}
            compareDateTo={compareDates.dateTo}
            onCompareDatesChange={values => {
              setCompareLastYear(false);
              setCompareDates({ ...compareDates, ...values });
            }}
            compareDateError={compareDateError || (comparePeriods && (!filters.dateFrom || !filters.dateTo) ? 'Для порівняння вкажіть також обидві дати першого періоду.' : '')}
            dateError={
              hasInvalidDateRange
                ? 'Дата "від" не може бути більшою за дату "до".'
                : undefined
            }
          />
        ) : (
          <section className={styles.reportBar}>
            <div className={styles.reportSummary}>
              {selectedSummary.map(item => (
                <span key={item}>{item}</span>
              ))}
            </div>

            <div className={styles.reportActions}>
              <button type="button" onClick={handleEditReport}>
                Змінити
              </button>
              {!comparePeriods && <SalesExcelActions file={exportFile} preparing={Boolean(exportInput && !exportFile && !exportError)} />}
            </div>
            {exportError ? <p role="alert">{exportError}</p> : null}
          </section>
        )}

        <div className={styles.reportContent}>
          {isReportReady && (reportFetching || (comparePeriods && compareFetching)) ? <Loader inline label="Формування звіту…" /> : null}
          {isReportReady && comparePeriods && compareError ? <p role="alert">Не вдалося завантажити другий період: {compareError.message}</p> : null}
          {isReportReady && reportError ? <p role="alert">{reportError.message}</p> : null}
          {isReportReady && comparePeriods && compareData && !compareError ? (
            <SalesComparison first={compareData.first} second={compareData.second} fields={reportFields} metrics={metrics} format={format}
              firstLabel={`${backendFilters.dateFrom || 'початок'} — ${backendFilters.dateTo || 'сьогодні'}`}
              secondLabel={`${compareDates.dateFrom} — ${compareDates.dateTo}`}
              alignDates={compareLastYear ? { first: backendFilters.dateFrom, second: compareDates.dateFrom } : undefined}
              agentLabel={filters.agent.length ? filters.agent.join(', ') : ownRepresentative || 'Усі торгові агенти'} />
          ) : isReportReady && reportData && !reportError && !comparePeriods ? (
            <SalesDetailed
              hierarchyFields={reportFields}
              rows={detailedRows}
              totals={detailedTotals}
              metrics={metrics}
              format={format}
              title={reportTitle}
              reportMeta={selectedSummary}
              onVisibleRowsChange={handleVisibleRowsChange}
            />
          ) : !isReportReady ? (
            <div className={styles.emptyReport}>
              Оберіть фільтри, параметри та показники, потім натисніть
              «Сформувати».
            </div>
          ) : null}
        </div>
      </div>

    </div>
  );
}
