import { useEffect, useRef, useState, type ReactNode } from 'react';
import styles from './CalendarPage.module.css';

export default function CalendarStoreCard({ storageKey, heading, children }: {
  storageKey: string; heading: ReactNode; children: ReactNode;
}) {
  const [marked, setMarked] = useState(() => {
    try { return localStorage.getItem(storageKey) === '1'; } catch { return false; }
  });
  useEffect(() => {
    try { setMarked(localStorage.getItem(storageKey) === '1'); } catch { /* Storage is optional. */ }
    const reload = () => {
      try { setMarked(localStorage.getItem(storageKey) === '1'); } catch { /* Storage is optional. */ }
    };
    window.addEventListener('storage', reload);
    window.addEventListener('calendar-marks-migrated', reload);
    return () => {
      window.removeEventListener('storage', reload);
      window.removeEventListener('calendar-marks-migrated', reload);
    };
  }, [storageKey]);
  const timer = useRef<number | undefined>(undefined);
  const origin = useRef({ x: 0, y: 0 });
  const held = useRef(false);
  function cancel() { window.clearTimeout(timer.current); }
  useEffect(() => cancel, []);
  function toggle() {
    const next = !marked;
    setMarked(next);
    try {
      if (next) localStorage.setItem(storageKey, '1');
      else localStorage.removeItem(storageKey);
    } catch { /* The mark stays visible while this card is mounted. */ }
  }
  return <details className={styles.store}>
    <summary className={styles.identity}
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0) return;
        cancel();
        held.current = false;
        origin.current = { x: event.clientX, y: event.clientY };
        timer.current = window.setTimeout(() => { held.current = true; toggle(); }, 550);
      }}
      onPointerMove={event => {
        if (Math.hypot(event.clientX - origin.current.x, event.clientY - origin.current.y) > 10) cancel();
      }}
      onPointerCancel={cancel} onPointerUp={cancel} onPointerLeave={cancel}
      onContextMenu={event => event.preventDefault()}
      onClick={event => {
        if (held.current && event.detail !== 0) event.preventDefault();
        held.current = false;
      }}>
      {heading}
      <span className={styles.indicators}>
        {marked && <span className={styles.visitCheck} role="img" aria-label="Відмічено">✓</span>}
        <span className={styles.chevron} aria-hidden="true">⌄</span>
      </span>
    </summary>
    {children}
  </details>;
}
