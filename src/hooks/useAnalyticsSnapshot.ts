import { useEffect, useState } from 'react';
import { readAnalyticsSnapshot, salesOfflineScope } from '../api/salesOffline';

type Params = Record<string, string | number | boolean | undefined | null>;

export function useAnalyticsSnapshot<T>(path: string, params: Params, enabled: boolean): T | undefined {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value != null && value !== '') query.set(key, String(value));
  }
  query.sort();
  const request = path + '?' + query.toString();
  const scope = salesOfflineScope();
  const [snapshot, setSnapshot] = useState<{ request: string; scope: string; data: T }>();
  useEffect(() => {
    if (!enabled || !scope) return;
    const controller = new AbortController();
    void readAnalyticsSnapshot<T>(request, controller.signal).then(result => {
      if (result && !controller.signal.aborted && salesOfflineScope() === scope) {
        setSnapshot({ request, scope, data: result.data });
      }
    }).catch(() => { /* The live report remains available when disk access fails. */ });
    return () => controller.abort();
  }, [request, scope, enabled]);
  return enabled && snapshot?.request === request && snapshot.scope === scope ? snapshot.data : undefined;
}
