import { useEffect, useState } from 'react';
import { getSalesReadStatuses, OFFLINE_STATUS_EVENT } from '../../api/salesOffline';

type Props = {
  path: string;
  query: Record<string, string | number | boolean | undefined | null>;
  fetching: boolean;
  onRefresh: () => void;
};

export default function AnalyticsFreshness({ path, query, fetching, onRefresh }: Props) {
  const [, setVersion] = useState(0);
  useEffect(() => {
    const update = () => setVersion(value => value + 1);
    window.addEventListener(OFFLINE_STATUS_EVENT, update);
    return () => window.removeEventListener(OFFLINE_STATUS_EVENT, update);
  }, []);
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value != null && value !== '') params.set(key, String(value));
  }
  const [status] = getSalesReadStatuses([path + '?' + params.toString()]);
  const date = status && new Date(status.savedAt).toLocaleString('uk-UA', { timeZone: 'Europe/Kyiv' });
  return <div>
    <small role="status">{fetching ? (status ? 'Збережено · ' + date + ' · Оновлюємо…' : 'Оновлюємо дані…') : status ? (status.source === 'device' ? 'Кеш · ' : 'Отримано · ') + date : 'Час отримання невідомий'}</small>{' '}
    <button type="button" disabled={fetching} onClick={onRefresh}>Оновити</button>
  </div>;
}
