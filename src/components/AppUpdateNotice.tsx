import { useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

const CHECK_INTERVAL_MS = 5 * 60 * 1000;

let pending: Promise<boolean> | undefined;
let lastCheck = 0;
let notify: (() => void) | undefined;
let apply: ReturnType<typeof registerSW> | undefined;
let installing = false;

export function checkForUpdate(manual = false): Promise<boolean> {
  if (pending) return pending;
  if (!('serviceWorker' in navigator) || !navigator.onLine || installing ||
      (!manual && Date.now() - lastCheck < 30000)) return Promise.resolve(false);
  lastCheck = Date.now();
  pending = (async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return false;
    if (!reg.waiting && !reg.installing) await reg.update();
    if (reg.waiting && navigator.serviceWorker.controller) {
      if (manual) notify?.();
      return true;
    }
    return Boolean(reg.installing && navigator.serviceWorker.controller);
  })().finally(() => { pending = undefined; });
  return pending;
}

export default function AppUpdateNotice() {
  const [updateReady, setUpdateReady] = useState(false);
  const [applying, setApplying] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    notify = () => { if (!installing) setUpdateReady(true); };
    if (!apply) {
      lastCheck = Date.now();
      apply = registerSW({
        immediate: true,
        onNeedRefresh() { notify?.(); },
        onRegisterError(error) { console.warn('SODA: помилка реєстрації', error); },
      });
    }
    const check = () => { void checkForUpdate().catch(error => console.warn('SODA: помилка перевірки', error)); };
    const timer = window.setInterval(check, CHECK_INTERVAL_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      notify = undefined;
      window.clearInterval(timer);
      window.removeEventListener('online', check);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  if (!updateReady) return null;
  return (
    <div role="status" aria-live="polite" style={{
      position: 'fixed', bottom: 16, left: 16, right: 16, zIndex: 9999,
      maxWidth: 460, margin: '0 auto', padding: 16, borderRadius: 14,
      background: '#102743', color: '#fff', boxShadow: '0 6px 28px #0006',
      display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
    }}>
      <span style={{ flex: '1 1 190px' }}>Оновлення SODA завантажено. Збережіть незавершену роботу перед перезапуском.</span>
      {failed && <span role="alert">Оновлення не вдалося. Спробуйте ще раз.</span>}
      <button type="button" disabled={applying} onClick={() => {
        if (!apply || installing) return;
        installing = true;
        setFailed(false);
        setApplying(true);
        // Workbox reloads on controlling. Do not reload a second time here.
        void apply(true).catch(error => {
          installing = false;
          setFailed(true);
          console.error('SODA: не вдалося застосувати оновлення', error);
          setApplying(false);
        });
      }} style={{ padding: '10px 14px', borderRadius: 8, border: 0, fontWeight: 700 }}>
        {applying ? 'Оновлення…' : 'Оновити'}
      </button>
      <button type="button" disabled={applying} onClick={() => setUpdateReady(false)}
        style={{ background: 'transparent', border: '1px solid #ffffff70', borderRadius: 8, color: '#fff', padding: '9px 12px' }}>
        Пізніше
      </button>
    </div>
  );
}
