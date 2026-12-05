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
    const saved = readSalesSettings<{ data: unknown }>(name);
    if (saved && saved.data !== undefined && query.state.data === undefined) {
      // Mark restored data stale so the observer immediately revalidates it.
      query.setState({ data: saved.data, dataUpdatedAt: 1, status: 'success' });
    }
  } else if (event.type === 'updated' && event.action.type === 'success' &&
    queryScopes.get(query) === scope && query.state.data !== undefined) {
    saveSalesSettings(name, { data: query.state.data });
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
