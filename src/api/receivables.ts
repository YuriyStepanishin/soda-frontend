import { apiGet, apiPostJson, getActiveTenant } from './client';
export type DebtStatus = 'current' | 'overdue' | 'penalty' | 'prepayment';
export type Receivable = {
  id: number;
  route: string;
  store: string;
  agent: string | null;
  department: string | null;
  date: string;
  number: string;
  type: string;
  days: number;
  amount: number | null;
  balance: number;
  storeBalance: number;
  network: boolean;
  status: DebtStatus;
};
export type ReceivablesResponse = {
  metadata: {
    file_name: string;
    modified_time: string;
    report_date: string;
    imported_at: string;
    row_count?: number;
    unmatched_routes?: number;
    control_difference?: number | null;
  } | null;
  options: { agent: string | null; route: string }[];
  totals: {
    balance: number;
    debt: number;
    prepayment: number;
    overdue: number;
    penalty: number;
    penaltyAmount: number;
    stores: number;
  };
  rows: Receivable[];
  pagination: { page: number; limit: number; total: number; pages: number };
};
export type ReceivableInvoice = {
  store: string;
  date: string;
  number: string;
  amount: number | null;
  itemsTotal: number | null;
  items: {
    id: string;
    code: string | null;
    name: string;
    quantity: number | null;
    price: number | null;
    amount: number | null;
  }[];
};
export type DebtRepresentative = { agent: string | null; route: string };
export type DebtFilters = {
  representatives: DebtRepresentative[];
  search: string;
  storeCode?: string;
  storeAgent?: string;
  statuses: DebtStatus[];
  minDays?: number;
  page: number;
};
function requireLaska() {
  if (getActiveTenant() !== 'laska') throw new Error('Оберіть компанію Ласка');
}
export function fetchReceivables(query: DebtFilters, signal?: AbortSignal) {
  requireLaska();
  return apiGet<ReceivablesResponse>('/api/laska/receivables', {
    query: {
      ...query,
      representatives: JSON.stringify(query.representatives),
      statuses: JSON.stringify(query.statuses),
    },
    authenticated: true,
    signal,
  });
}
export function importReceivables() {
  requireLaska();
  return apiPostJson<
    {
      found: number;
      processed: number;
      inserted?: number;
      skippedOlder?: boolean;
      cleanupErrors?: { message: string }[];
    },
    Record<string, never>
  >(
    '/api/laska/receivables/import',
    {},
    { authenticated: true, tenant: 'laska' }
  );
}

export function fetchReceivableInvoice({ id, date, number, store, route }: Receivable, signal?: AbortSignal) {
  requireLaska();
  return apiGet<ReceivableInvoice>(`/api/laska/receivables/invoices/${id}`, {
    query: { date, number, store, route },
    authenticated: true,
    signal,
  });
}
