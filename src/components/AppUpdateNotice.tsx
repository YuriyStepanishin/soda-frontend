import { android } from '../api/androidSales';
import { useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

const CHECK_INTERVAL_MS = 5 * 60 * 1000;

let pending: Promise<boolean> | undefined;
let lastCheck = 0;
let notify: ((ready: boolean) => void) | undefined;
let manualCheck = false;
// Workbox reloads the page when the user installs an update. Keep the manual
// choice across that reload, but only for this tab / standalone app session.
const manualSessionKey = 'soda:manual-update-session';
let manualSession = false;
try {
  manualSession = window.sessionStorage.getItem(manualSessionKey) === '1';
} catch { /* Storage may be blocked. Keep the in-memory guard. */ }

function backgroundBlocked() {
  return manualCheck || manualSession || installing;
}
let apply: ReturnType<typeof registerSW> | undefined;
let installing = false;

function waitUntilInstalled(worker: ServiceWorker): Promise<void> {
  return new Promise((resolve, reject) => {
    const finish = () => {
      window.clearTimeout(timer);
      worker.removeEventListener('statechange', changed);
    };
    const changed = () => {
      if (worker.state === 'installing' || worker.state === 'parsed') return;
      finish();
      if (worker.state === 'redundant') reject(new Error('Завантаження перервано. Повторіть перевірку.'));
      else resolve();
    };
    const timer = window.setTimeout(() => {
      finish();
      reject(new Error('Завантаження триває. Повторіть перевірку пізніше.'));
    }, 30000);
    worker.addEventListener('statechange', changed);
    changed();
  });
}

async function inspectWorker() {
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return false;
  if (!reg.waiting && !reg.installing) await reg.update();
  const worker = reg.installing;
  if (worker && navigator.serviceWorker.controller) await waitUntilInstalled(worker);
  return Boolean(reg.waiting && navigator.serviceWorker.controller);
}

export async function checkForUpdate(manual = false): Promise<boolean> {
  if (!manual && backgroundBlocked()) return false;
  if (!('serviceWorker' in navigator) || !navigator.onLine || installing) return false;
  if (!pending) {
    if (!manual && Date.now() - lastCheck < 30000) return false;
    lastCheck = Date.now();
    let timer: number | undefined;
    pending = Promise.race([
      inspectWorker(),
      new Promise<boolean>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error('Перевірка затягнулася. Повторіть спробу.')), 35000);
      }),
    ]).finally(() => {
      window.clearTimeout(timer);
      pending = undefined;
    });
  }
  const ready = await pending;
  if (manual) {
    manualSession = true;
    notify?.(false);
    try { window.sessionStorage.setItem(manualSessionKey, '1'); } catch { /* In-memory guard remains active. */ }
  }
  return ready;
}

export function manualUpdateMode(active: boolean) {
  manualCheck = active;
  if (active) notify?.(false);
}

export async function installUpdate() {
  if (!apply || installing) throw new Error('Оновлення вже виконується або ще не готове.');
  installing = true;
  let timer: number | undefined;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration?.waiting) throw new Error('Повторіть перевірку оновлення.');
    const timeout = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(new Error('Не вдалося перезапустити SODA. Повторіть перевірку.')), 20000);
    });
    // Workbox performs the single reload on controller change.
    await Promise.race([apply(true).then(() => timeout), timeout]);
  } finally {
    window.clearTimeout(timer);
    installing = false;
  }
}

export default function AppUpdateNotice() {
  const [updateReady, setUpdateReady] = useState(false);
  const [applying, setApplying] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    if (android) {
      // The installed APK already includes its assets. Remove only service worker
      // registration; the SQLite and photo outbox databases remain untouched.
      void navigator.serviceWorker.getRegistration().then(reg => reg?.unregister()).catch(()=>{});
      return;
    }
    notify = ready => setUpdateReady(ready);
    if (!apply) {
      lastCheck = Date.now();
      apply = registerSW({
        immediate: true,
        onNeedRefresh() {
          if (backgroundBlocked()) return;
          void navigator.serviceWorker.getRegistration().then(reg => {
            if (!backgroundBlocked() && reg?.waiting) notify?.(true);
          }).catch(() => {});
        },
        onRegisterError(error) { console.warn('SODA: помилка реєстрації', error); },
      });
    }
    if (manualSession) return () => { notify = undefined; };
    const check = () => { if (!backgroundBlocked()) void checkForUpdate().catch(error => console.warn('SODA: помилка перевірки', error)); };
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
        if (installing) return;
        setFailed(false);
        setApplying(true);
        void installUpdate().catch(error => {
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
