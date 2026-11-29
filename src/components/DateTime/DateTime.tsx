import { useEffect, useState } from 'react';
import { getSettlement } from '../../api/reverseLocation';
import styles from './DateTime.module.css';

const kyivTimeZone = 'Europe/Kyiv';
const timeFormatter = new Intl.DateTimeFormat('uk-UA', {
  timeZone: kyivTimeZone,
  timeStyle: 'medium',
  hourCycle: 'h23',
});
const dateFormatter = new Intl.DateTimeFormat('uk-UA', {
  timeZone: kyivTimeZone,
  dateStyle: 'full',
});
const compactDateFormatter = new Intl.DateTimeFormat('uk-UA', {
  timeZone: kyivTimeZone,
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

function Settlement() {
  const [name, setName] = useState('');

  useEffect(() => {
    if (!navigator.geolocation) return;

    const controller = new AbortController();
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        if (controller.signal.aborted) return;

        try {
          const place = await getSettlement(
            Number(coords.latitude.toFixed(4)),
            Number(coords.longitude.toFixed(4)),
            controller.signal,
          );
          if (!controller.signal.aborted && typeof place?.settlement === 'string') {
            setName(place.settlement.trim());
          }
        } catch {
          // The clock stays visible when the location lookup is unavailable.
        }
      },
      () => {},
      { timeout: 10_000, maximumAge: 300_000 },
    );

    return () => controller.abort();
  }, []);

  return name ? <span className={styles.city} title={name}>{name}</span> : null;
}

export default function DateTime({ locationUser }: { locationUser: string | null }) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timerId = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timerId);
  }, []);

  return (
    <div className={styles.clock}>
      {locationUser && <Settlement key={locationUser} />}
      <time className={styles.time} dateTime={now.toISOString()}>
        {timeFormatter.format(now)}
      </time>
      <span className={styles.date}>{dateFormatter.format(now)}</span>
      <span className={styles.compactDate}>{compactDateFormatter.format(now)}</span>
    </div>
  );
}
