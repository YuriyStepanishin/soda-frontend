import { useEffect, useRef, type ReactNode } from 'react';
import styles from './CalendarPage.module.css';

export default function CalendarStoreCard({ marked, onToggle, heading, children }: {
  marked: boolean; onToggle: () => void; heading: ReactNode; children: ReactNode;
}) {
  const timer = useRef<number | undefined>(undefined);
  const origin = useRef({ x: 0, y: 0 });
  const held = useRef(false);
  function cancel() { window.clearTimeout(timer.current); }
  useEffect(() => cancel, []);
  return <details className={styles.store}>
    <summary className={styles.identity}
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0) return;
        cancel();
        held.current = false;
        origin.current = { x: event.clientX, y: event.clientY };
        timer.current = window.setTimeout(() => { held.current = true; onToggle(); }, 550);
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
