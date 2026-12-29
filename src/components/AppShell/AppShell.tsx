import { android } from '../../api/androidSales';
import OfflinePanel from '../HomePage/OfflinePanel';
import {salesOfflineScope} from '../../api/salesOffline';
import { sodaUpdate } from '../../api/androidUpdate';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import DateTime from '../DateTime/DateTime';
import ThemeSwitcher from './ThemeSwitcher';
import SectionIcon from './SectionIcon';
import { checkForUpdate, installUpdate, manualUpdateMode } from '../AppUpdateNotice';
import { useNavigationBack } from '../Navigation/useNavigationBack';
import styles from './AppShell.module.css';

export type NavigationItem = {
  id: string;
  label: string;
  symbol: 'home' | 'sales' | 'days' | 'stores' | 'debt' | 'more';
  onClick: () => void;
  group?:
    | 'Аналітика'
    | 'Фотозвіт'
    | 'Дебіторка'
    | 'Замовлення'
    | 'Мій календар'
    | 'Довідники';
};
type Props = {
  children: ReactNode;
  items: NavigationItem[];
  active: string;
  account: ReactNode;
  tenant: string;
  locationUser: string | null;
  navigationKey: string;
  viewTitle?: string;
};

const sections = [
  {
    label: 'Замовлення',
    icon: 'dictionaries',
    direct: true,
    inDevelopment: true,
  },
  { label: 'Аналітика', icon: 'sales', direct: false },
  { label: 'Довідники', icon: 'dictionaries', direct: false },
  { label: 'Дебіторка', icon: 'receivables', direct: true },
  { label: 'Фотозвіт', icon: 'gallery', direct: false },
  {
    label: 'Мій календар',
    icon: 'sales-by-days',
    direct: true,
    inDevelopment: true,
  },
] as const;

export default function AppShell({
  children,
  items,
  active,
  account,
  tenant,
  locationUser,
  navigationKey,
  viewTitle,
}: Props) {
  const content = useRef<HTMLElement>(null);
  const [updateState, setUpdateState] = useState<
    'idle' | 'checking' | 'ready' | 'current' | 'offline' | 'error'
  >('idle');
  const [updateMessage, setUpdateMessage] = useState('');
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [photoPercent, setPhotoPercent] = useState<number | null>(null);
  useEffect(() => {
    const onPhotoProgress = (event: Event) =>
      setPhotoPercent((event as CustomEvent<number>).detail);
    window.addEventListener('soda:laska-photo-progress', onPhotoProgress);
    return () =>
      window.removeEventListener('soda:laska-photo-progress', onPhotoProgress);
  }, []);
  useEffect(() => {
    if (photoPercent !== 100) return;
    const timer = window.setTimeout(() => setPhotoPercent(null), 3000);
    return () => window.clearTimeout(timer);
  }, [photoPercent]);
  const compareVersions = (a: string, b: string): number => {
    const parse = (value: string) =>
      /^v?(\d+)\.(\d+)\.(\d+)$/.exec(value.trim())?.slice(1).map(Number);
    const left = parse(a);
    const right = parse(b);
    if (!left || !right) return 0;
    for (let index = 0; index < 3; index += 1) {
      if (left[index] !== right[index])
        return left[index] > right[index] ? 1 : -1;
    }
    return 0;
  };
  const handleRefreshApp = async () => {
    if (updateState === 'checking') return;
    if (!android && updateAvailable && !('serviceWorker' in navigator)) {
      window.location.reload();
      return;
    }
    setUpdateState('checking');
    if (android) {
      if (!navigator.onLine) {
        setUpdateState('offline');
        setUpdateMessage('Немає інтернету. Спробуйте пізніше.');
        return;
      }
      try {
        if (updateAvailable) {
          setUpdateMessage('Завантажуємо оновлення… 0%');
          const listener = await sodaUpdate.addListener('progress', ({ percent }) =>
            setUpdateMessage('Завантажуємо оновлення… ' + percent + '%'));
          try {
            const result = await sodaUpdate.install();
            setUpdateAvailable(result.state !== 'current');
            setUpdateState(result.state === 'current' ? 'current' : 'ready');
            setUpdateMessage(result.state === 'permission'
              ? 'Дозвольте встановлення з SODA GO у налаштуваннях Android, поверніться й натисніть «Оновити».'
              : result.state === 'installer'
              ? 'Підтвердьте встановлення в Android. Локальні дані залишаться.'
              : 'У вас актуальна версія SODA GO.');
          } finally { await listener.remove(); }
        } else {
          setUpdateMessage('Перевіряємо версію SODA GO…');
          const result = await sodaUpdate.check();
          setUpdateAvailable(result.available);
          setUpdateState(result.available ? 'ready' : 'current');
          setUpdateMessage(result.available
            ? 'Доступна версія ' + result.version + '. Натисніть «Оновити».'
            : 'У вас актуальна версія ' + __APP_VERSION__ + '.');
        }
      } catch (error) {
        setUpdateState('error');
        setUpdateMessage(error instanceof Error ? error.message : 'Не вдалося оновити SODA GO. Спробуйте ще раз.');
      }
      return;
    }
    setUpdateMessage(updateAvailable ? 'Встановлюємо оновлення…' : 'Перевіряємо версію на сервері…');
    manualUpdateMode(true);
    try {
      if (updateAvailable) {
        await installUpdate();
        return;
      }
      if (!navigator.onLine) {
        setUpdateState('offline');
        setUpdateMessage('Немає інтернету. Перевірку оновлень відкладено.');
        return;
      }
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 12000);
      let payload: { version?: string };
      try {
        const response = await fetch('/version.json?check=' + Date.now(), {
          cache: 'no-store', signal: controller.signal,
        });
        if (!response.ok) throw new Error('Не вдалося отримати версію сервера');
        payload = await response.json();
      } finally {
        window.clearTimeout(timer);
      }
      if (!payload.version) throw new Error('Відсутній номер версії');
      if ('serviceWorker' in navigator) {
        setUpdateMessage(compareVersions(payload.version, __APP_VERSION__) > 0
          ? 'Завантажуємо версію ' + payload.version + '…'
          : 'Перевіряємо готовність оновлення…');
        if (await checkForUpdate(true)) {
          setUpdateAvailable(true);
          setUpdateState('ready');
          setUpdateMessage('Оновлення готове. Збережіть зміни перед перезапуском.');
          return;
        }
        if (compareVersions(payload.version, __APP_VERSION__) > 0) {
          setUpdateState('ready');
          setUpdateMessage('Нова версія ще не готова. Повторіть перевірку пізніше.');
          return;
        }
      }
      if (compareVersions(payload.version, __APP_VERSION__) > 0) {
        setUpdateAvailable(true);
        setUpdateState('ready');
        setUpdateMessage(
          'Доступна версія ' +
            payload.version +
            '. Натисніть «Оновити».'
        );
      } else {
        setUpdateAvailable(false);
        setUpdateState('current');
        setUpdateMessage('У вас актуальна версія ' + __APP_VERSION__ + '.');
      }
    } catch (error) {
      setUpdateAvailable(false);
      setUpdateState('error');
      setUpdateMessage(
        error instanceof Error && error.name === 'AbortError'
          ? 'Сервер не відповів за 12 секунд. Повторіть перевірку.'
          : error instanceof Error ? error.message : 'Помилка перевірки оновлення'
      );
    } finally {
      manualUpdateMode(false);
    }
  };

  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [expandedSection, setExpandedSection] = useState<
    NavigationItem['group'] | null
  >();
  const [sectionLanding, setSectionLanding] = useState<string | null>(null);
  const showSectionLanding = useCallback((label: string) => {
    setExpandedSection(undefined);
    setSectionLanding(label);
    setMenuOpen(false);
  }, []);
  useEffect(() => {
    const fromHome = (event: Event) =>
      showSectionLanding((event as CustomEvent<string>).detail);
    window.addEventListener('soda:open-section', fromHome);
    return () => window.removeEventListener('soda:open-section', fromHome);
  }, [showSectionLanding]);
  const back = useNavigationBack();
  const previousGroup=useRef<string|null>(null);
  useEffect(()=>{
    const closeLayer=(event:Event)=>{
      if(menuOpen){event.preventDefault();setMenuOpen(false)}
      else if(sectionLanding){event.preventDefault();setSectionLanding(null)}
    };
    window.addEventListener('go:back-layer',closeLayer);
    return ()=>window.removeEventListener('go:back-layer',closeLayer);
  },[menuOpen,sectionLanding]);
  useEffect(() => {
    const restore=active==='home' && !viewTitle ? previousGroup.current : null;
    setSectionLanding(restore);
    if(restore) previousGroup.current=null;
  }, [navigationKey,active,viewTitle]);
  useEffect(() => {
    content.current?.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [navigationKey, sectionLanding]);
  const activeItem = items.find(item => item.id === active);
  const title =
    sectionLanding || viewTitle || activeItem?.label || 'Робочий простір';
  const activeSection =
    sectionLanding ?? (viewTitle ? 'Фотозвіт' : activeItem?.group);
  const sidebarSection =
    expandedSection === undefined ? activeSection : expandedSection;
  const landingItems = items.filter(item => item.group === sectionLanding);
  const isHome = active === 'home' && !viewTitle && !sectionLanding;
  const navigate = (item: NavigationItem) => {
    previousGroup.current=item.id==='home'?null:sectionLanding;
    setExpandedSection(undefined);
    setSectionLanding(null);
    setMenuOpen(false);
    item.onClick();
  };
  const openSection = ({ label, direct }: (typeof sections)[number]) => {
    const entries = items.filter(item => item.group === label);
    if (direct && entries.length === 1) {
      navigate(entries[0]);
      return;
    }
    showSectionLanding(label);
  };
  const goHome = () => {
    previousGroup.current=null;
    setExpandedSection(undefined);
    setSectionLanding(null);
    items.find(item => item.id === 'home')?.onClick();
  };
  useEffect(() => {
    if (updateState !== 'current') return;
    const timer = window.setTimeout(() => {
      setUpdateMessage('');
      setUpdateState('idle');
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [updateState]);

  return (
    <div className={styles.shell}>
      <a href="#soda-main" className={styles.skipLink}>
        Перейти до вмісту
      </a>
      <header className={styles.topbar}>
        {(back || active !== 'home' || sectionLanding) && (
          <nav className={styles.returnNavigation} aria-label="Повернення">
            <button
              type="button"
              className={styles.back}
              onClick={
                sectionLanding
                  ? () => setSectionLanding(null)
                  : (back?.onBack ?? goHome)
              }
              aria-label="Назад"
              title="Назад"
            >
              <svg
                viewBox="0 0 24 24"
                width="22"
                height="22"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <path d="m14 6-6 6 6 6M8 12h13" />
              </svg>
              <span>Назад</span>
            </button>
            <button
              type="button"
              className={styles.back}
              onClick={goHome}
              aria-label="Головна"
              title="Головна"
            >
              <svg
                viewBox="0 0 24 24"
                width="22"
                height="22"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M3 10 12 3l9 7v11h-6v-7H9v7H3Z" />
              </svg>
              <span>Головна</span>
            </button>
          </nav>
        )}
        <div className={styles.heading}>
          <strong>{isHome ? <>SODA <span style={{color:'var(--go)'}}>GO</span></> : title}</strong>
          <small>{tenant ? tenant.toUpperCase() : 'SODA GO'}</small>
        </div>
        {isHome && <OfflinePanel key={salesOfflineScope()} laska={tenant==='laska'}/>}
        {photoPercent !== null && (
          <span className={styles.photoProgress} role="status">
            Фото {photoPercent}% <progress max={100} value={photoPercent} />
          </span>
        )}
        <div className={styles.toolbar}>
          <div className={isHome ? undefined : styles.secondaryClock}>
            <DateTime locationUser={locationUser} />
          </div>
          <button
            type="button"
            className={styles.menuButton}
            onClick={() => setMenuOpen(value => !value)}
            aria-label="Меню"
            aria-expanded={menuOpen}
            aria-controls="soda-section-menu"
          >
            <span aria-hidden="true">☰</span>
            <span className={styles.menuButtonLabel}> Меню</span>
          </button>
        </div>
        <nav
          id="soda-section-menu"
          className={styles.sectionMenu}
          aria-label="Меню SODA GO"
          hidden={!menuOpen}
          aria-hidden={!menuOpen}
        >
          <div className={styles.menuSections}>
            <button
              type="button"
              className={styles.menuLink}
              onClick={() => navigate(items[0])}
            >
              ⌂ Головна
            </button>
            {sections.map(section => (
              <div key={section.label} className={styles.menuGroup}>
                <button
                  type="button"
                  className={styles.menuLink}
                  onClick={() => openSection(section)}
                  aria-current={
                    activeSection === section.label ? 'page' : undefined
                  }
                >
                  {section.label}
                </button>
              </div>
            ))}
          </div>
          <div className={styles.menuGroup} onClick={() => setMenuOpen(false)}>
            {account}
          </div>
          <div className={styles.menuTheme}>
            <span>Оформлення</span>
            <ThemeSwitcher />
          </div>
          <div className={styles.menuUpdate}>
            <button
              type="button"
              className={styles.menuLink}
              disabled={updateState === 'checking'}
              aria-busy={updateState === 'checking'}
              onClick={() => void handleRefreshApp()}
            >
              {updateState === 'checking'
                ? (updateAvailable ? 'Оновлення…' : 'Перевірка…')
                : updateAvailable
                  ? 'Оновити'
                  : 'Перевірити оновлення'}
            </button>
            {updateMessage && (
              <span role="status" aria-live="polite">
                {updateMessage}
              </span>
            )}
          </div>
          <div className={styles.menuVersion}>SODA GO · v{__APP_VERSION__}</div>
        </nav>
      </header>
      <div className={styles.workspace}>
        <aside className={styles.sidebar} data-collapsed={sidebarCollapsed}>
          <button
            type="button"
            className={styles.sidebarToggle}
            aria-expanded={!sidebarCollapsed}
            aria-controls="soda-sidebar-sections"
            aria-label={
              sidebarCollapsed ? 'Розгорнути бічне меню' : 'Згорнути бічне меню'
            }
            title={
              sidebarCollapsed ? 'Розгорнути бічне меню' : 'Згорнути бічне меню'
            }
            onClick={() => setSidebarCollapsed(value => !value)}
          >
            <svg
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <path d="M9 4v16m8-11-3 3 3 3" />
            </svg>
          </button>
          <nav
            id="soda-sidebar-sections"
            className={styles.sidebarSections}
            aria-label="Розділи SODA GO"
          >
            {sections.map((section, index) => {
              const entries = items.filter(
                item => item.group === section.label
              );
              const hasChildren = !section.direct && entries.length > 0;
              const expanded =
                hasChildren &&
                !sidebarCollapsed &&
                sidebarSection === section.label;
              const listId = `soda-sidebar-group-${index}`;
              return (
                <div className={styles.sidebarGroup} key={section.label}>
                  <button
                    type="button"
                    className={styles.sidebarLink}
                    data-active={activeSection === section.label}
                    aria-current={
                      !hasChildren && activeSection === section.label
                        ? 'page'
                        : undefined
                    }
                    aria-expanded={hasChildren ? expanded : undefined}
                    aria-controls={hasChildren ? listId : undefined}
                    aria-label={section.label}
                    title={sidebarCollapsed ? section.label : undefined}
                    onClick={() => {
                      if (!hasChildren) {
                        openSection(section);
                        return;
                      }
                      setSidebarCollapsed(false);
                      setExpandedSection(expanded ? null : section.label);
                    }}
                  >
                    <SectionIcon id={section.icon} />
                    <span className={styles.sidebarLabel}>{section.label}</span>
                    {hasChildren && (
                      <span
                        className={styles.sidebarChevron}
                        aria-hidden="true"
                      >
                        {expanded ? '▾' : '▸'}
                      </span>
                    )}
                  </button>
                  {hasChildren && (
                    <div
                      id={listId}
                      className={styles.sidebarChildren}
                      hidden={!expanded}
                    >
                      {entries.map(item => (
                        <button
                          type="button"
                          key={item.id}
                          className={styles.sidebarChild}
                          aria-current={
                            item === activeItem && !sectionLanding
                              ? 'page'
                              : undefined
                          }
                          onClick={() => navigate(item)}
                        >
                          <SectionIcon id={item.id} />
                          <span>{item.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
        </aside>
        <main
          id="soda-main"
          ref={content}
          tabIndex={-1}
          className={styles.content}
        >
          {isHome && (
            <div className={styles.workspacePrompt}>
              <p>
                {sidebarSection
                  ? 'Оберіть підрозділ у бічному меню.'
                  : 'Оберіть розділ у бічному меню.'}
              </p>
            </div>
          )}
          {sectionLanding ? (
            <section className={styles.sectionLanding}>
              <h1>{sectionLanding}</h1>
              {landingItems.length ? (
                <>
                  <p className={styles.desktopSectionHint}>
                    Оберіть підрозділ у бічному меню.
                  </p>
                  <div className={styles.sectionEntries}>
                    {landingItems.map(item => (
                      <button
                        type="button"
                        key={item.id}
                        onClick={() => navigate(item)}
                      >
                        <span className={styles.sectionIcon}>
                          <SectionIcon id={item.id} />
                        </span>
                        <span>{item.label}</span>
                        <span
                          className={styles.sectionArrow}
                          aria-hidden="true"
                        >
                          ›
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <p>
                  {sections.some(
                    section =>
                      'inDevelopment' in section &&
                      section.label === sectionLanding
                  )
                    ? 'У розробці'
                    : 'У цьому розділі поки немає доступних сторінок.'}
                </p>
              )}
            </section>
          ) : (
            children
          )}
        </main>
      </div>
    </div>
  );
}
