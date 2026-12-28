import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import App from './App';
import AppUpdateNotice from './components/AppUpdateNotice';
import './index.css';
import { initializeTheme } from './theme/theme';
import { readSalesSettings, saveSalesSettings, salesOfflineScope } from './api/salesOffline';

initializeTheme();

// Shared query client for all screens: controls caching, retries, and stale data strategy.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      networkMode: 'offlineFirst',
      staleTime: 1000 * 60 * 10,
      gcTime: 1000 * 60 * 30,
      retry: 2,
      refetchOnWindowFocus: false,
    },
    mutations: {
      retry: 0,
      onError: error => {
        console.error('React Query mutation error:', error);
      },
    },
  },
});

// Persist only reviewed read-only queries, using the existing session/tenant/role scope.
// Never persist mutations, authentication, invoice details or photo uploads.
const persistentReadKeys = new Set([
  'laska-calendar-filters', 'laska-calendar', 'laska-route-sales',
  'sales-by-days', 'sales-by-days-filters', 'motivation', 'photo-reports', 'receivables', 'equipment-stores',
]);
const queryScopes = new WeakMap<object, string>();
queryClient.getQueryCache().subscribe(event => {
  const query = event.query;
  if (!persistentReadKeys.has(String(query.queryKey[0]))) return;
  const scope = salesOfflineScope();
  if (!scope) return;
  const name = 'query-cache:' + query.queryHash;
  if (event.type === 'added') {
    queryScopes.set(query, scope);
    const saved = readSalesSettings<{ data: unknown; updatedAt?: number }>(name);
    if (saved && saved.data !== undefined && query.state.data === undefined) {
      // Mark restored data stale so the observer immediately revalidates it.
      query.setState({ data: saved.data, dataUpdatedAt: saved.updatedAt ?? 1, status: 'success', isInvalidated: true });
    }
  } else if (event.type === 'updated' && event.action.type === 'success' &&
    queryScopes.get(query) === scope && query.state.data !== undefined) {
    saveSalesSettings(name, { data: query.state.data, updatedAt: query.state.dataUpdatedAt });
  } else if (event.type === 'updated' && event.action.type === 'error') {
    const error = query.state.error;
    const status = error && typeof error === 'object' && 'status' in error ? Number(error.status) : 0;
    if (status === 401 || status === 403) {
      saveSalesSettings(name, null);
      query.setState({ data: undefined, dataUpdatedAt: 0 });
    }
  }
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  // Provider stack: router for navigation, React Query for server state.
  <BrowserRouter>
    <QueryClientProvider client={queryClient}>
      <App />
      <AppUpdateNotice />
    </QueryClientProvider>
  </BrowserRouter>
);
