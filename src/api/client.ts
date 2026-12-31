import { API_BASE_URL, AUTH_TOKEN_KEY, AUTH_USER_KEY } from './config';
import { offlineSalesGet, markSalesChanged } from './salesOffline';

type QueryValue = string | number | boolean | undefined | null;

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(AUTH_TOKEN_KEY);
}

export function getActiveTenant(): string | null {
  if (typeof window === 'undefined') return null;

  const userRaw = window.localStorage.getItem(AUTH_USER_KEY);

  if (userRaw) {
    try {
      const user = JSON.parse(userRaw) as {
        role?: string;
        tenant?: string;
      };

      if (user.role !== 'admin' && user.tenant) {
        return ['olgatorg', 'laska'].includes(user.tenant) ? user.tenant : null;
      }
    } catch {
      // Fall through to active tenant.
    }
  }

  const tenant = window.localStorage.getItem('activeTenant');
  return tenant && ['olgatorg', 'laska'].includes(tenant) ? tenant : null;
}

function buildUrl(path: string, query?: Record<string, QueryValue>): string {
  const url = new URL(path, API_BASE_URL);

  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value == null || value === '') continue;
      url.searchParams.set(key, String(value));
    }
  }

  return url.toString();
}

async function parseResponse<T>(response: Response): Promise<T> {
  const raw = await response.text();
  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');

  const payload = isJson && raw ? (JSON.parse(raw) as unknown) : null;

  if (!response.ok) {
    const messageFromPayload =
      payload &&
      typeof payload === 'object' &&
      'message' in payload &&
      typeof (payload as Record<string, unknown>).message === 'string'
        ? ((payload as Record<string, unknown>).message as string)
        : null;

    if (response.status === 401) window.dispatchEvent(new Event('soda:session-expired'));
    throw new ApiError(
      response.status === 401 ? 'Сесія завершилася. Увійдіть у застосунок повторно.' : messageFromPayload || `HTTP ${response.status}`,
      response.status
    );
  }

  return payload as T;
}

export async function apiGet<T>(
  path: string,
  options?: {
    query?: Record<string, QueryValue>;
    authenticated?: boolean;
    signal?: AbortSignal;
    forceRefresh?: boolean;
    networkOnly?: boolean;
  }
): Promise<T> {
  const headers = new Headers();

  if (options?.authenticated) {
    const token = getToken();

    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    const tenant = getActiveTenant();
    if (path.startsWith('/api/sales') && !tenant) {
      throw new ApiError('Оберіть компанію для роботи.', 400);
    }

    if (tenant) {
      headers.set('x-tenant-id', tenant);
    }
  }
  const url = buildUrl(path, options?.query);

  if (import.meta.env.DEV && path.startsWith('/api/sales')) {
    console.debug('[sales-api:get]', url, options?.query ?? {});
  }

  if (options?.authenticated) {
    if (options.networkOnly) return parseResponse<T>(await fetch(url, { headers, signal: options.signal, cache: "no-store" }));
    return offlineSalesGet<T>(path, url, headers, options.signal, parseResponse<T>, options.forceRefresh);
  }
  const response = await fetch(url, {
    method: 'GET',
    headers,
    signal: options?.signal,
  });

  return parseResponse<T>(response);
}

export async function apiPostJson<TResponse, TBody>(
  path: string,
  body: TBody,
  options?: { authenticated?: boolean; tenant?: string; signal?: AbortSignal }
): Promise<TResponse> {
  const headers = new Headers();
  headers.set('Content-Type', 'application/json');
  if (options?.tenant) headers.set('x-tenant-id', options.tenant);

  if (options?.authenticated) {
    const token = getToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(buildUrl(path), {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: options?.signal,
  });

  const result = await parseResponse<TResponse>(response);
  if (/^\/api\/(laska|motivation|sales)\//.test(path)) markSalesChanged();
  return result;
}

export async function apiPostFormData<TResponse>(
  path: string,
  body: FormData,
  options?: { authenticated?: boolean; tenant?: string }
): Promise<TResponse> {
  const headers = new Headers();
  if (options?.tenant) headers.set('x-tenant-id', options.tenant);

  if (options?.authenticated) {
    const token = getToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(buildUrl(path), {
    method: 'POST',
    headers,
    body,
  });

  const result = await parseResponse<TResponse>(response);
  if (/^\/api\/(laska|motivation|sales)\//.test(path)) markSalesChanged();
  return result;
}

export async function apiPutJson<TResponse, TBody>(
  path: string, body: TBody, options?: { authenticated?: boolean; tenant?: string },
): Promise<TResponse> {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (options?.tenant) headers.set('x-tenant-id', options.tenant);
  if (options?.authenticated) {
    const token = getToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
  }
  const result = await parseResponse<TResponse>(await fetch(buildUrl(path), {
    method: 'PUT', headers, body: JSON.stringify(body),
  }));
  markSalesChanged();
  return result;
}
