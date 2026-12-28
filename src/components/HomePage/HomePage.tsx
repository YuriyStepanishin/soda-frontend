import { useQuery } from '@tanstack/react-query';
import { android, serial, sqlite } from '../../api/androidSales';
import { ApiError, apiGet } from '../../api/client';
import { salesOfflineScope } from '../../api/salesOffline';
import { fetchReceivables } from '../../api/receivables';
import { useState, type ReactNode } from 'react';

import styles from './HomePage.module.css';

const kyivMonth = (time: number) => new Intl.DateTimeFormat('uk-UA',{timeZone:'Europe/Kyiv',year:'numeric',month:'2-digit'}).format(time);

async function snapshot<T>(scope:string|null, name:string, signal:AbortSignal, read:()=>Promise<T>) {
  const key = scope+'\nhttps://soda.invalid/dashboard/'+name;
  const current = () => !!scope && !signal.aborted && salesOfflineScope()===scope;
  try {
    if (!navigator.onLine) throw new TypeError('Офлайн');
    const value = await read();
    const savedAt = Date.now();
    if (android && scope && current()) {
      await serial(async()=>{
        if(current()) await sqlite.save([{key,scope,savedAt,data:value,bytes:JSON.stringify(value).length*2}]);
      }).catch(()=>{});
    }
    if(!current()) throw new DOMException('Сесію змінено','AbortError');
    return {value,savedAt,local:false};
  } catch(error) {
    if(!android || !current()) throw error;
    if(error instanceof ApiError && error.status>=400 && error.status<500) {
      await serial(()=>sqlite.remove('id',key)).catch(()=>{});
      throw error;
    }
    if(!(error instanceof TypeError || error instanceof ApiError)) throw error;
    const row=await sqlite.get(key);
    if(!current() || !row || row.scope!==scope || Date.now()-row.savedAt>7*86400000 ||
       (name==='execution' && kyivMonth(row.savedAt)!==kyivMonth(Date.now()))) throw error;
    return {value:row.data as T,savedAt:row.savedAt,local:true};
  }
}

type MenuItem = {
  key: string;
  label: string;
  icon: string;
  onClick: () => void;
  visible: boolean;
  badge?: number | null;
};

interface Props {
  onOpenDisplay: () => void;
  onOpenBonus: () => void;
  onOpenGallery: () => void;
  onOpenPhotoReports: () => void;
  onOpenLaskaGallery: () => void;
  onOpenDictionaries: () => void;
  canOpenDictionaries: boolean;
  onOpenSales: () => void;
  onOpenSalesByDays: () => void;
  onOpenRouteHistory: () => void;
  activeDatabase: string;
  onOpenMotivation: () => void;
  canOpenMotivation: boolean;
  onOpenReceivables: () => void;
  onOpenCalendar?: () => void;
  canOpenReceivables: boolean;

  onOpenActiveCustomerBase: () => void;
  onOpenImplementation: () => void;
  onOpenStoreCheck: () => void;
  onOpenStoreCheckReview: () => void;
  onOpenMessages: () => void;
  unreadMessagesCount: number;
  onOpenPlanTargets: () => void;
  canOpenPlanTargets: boolean;
  canOpenDisplayReport: boolean;
  canOpenBonusReport: boolean;
  canOpenGallery: boolean;
  canOpenLaskaGallery: boolean;
  canOpenPhotoReports: boolean;
  canOpenSales: boolean;
  canOpenSalesByDays: boolean;
  canOpenRouteHistory: boolean;

  canOpenActiveCustomerBase: boolean;
  canOpenImplementation: boolean;
  canOpenMessages: boolean;
  canOpenStoreCheck: boolean;
  canOpenStoreCheckReview: boolean;
}

export default function HomePage({
  onOpenDisplay,
  onOpenBonus,
  onOpenGallery,
  onOpenPhotoReports,
  onOpenLaskaGallery,
  onOpenDictionaries,
  canOpenDictionaries,
  onOpenSales,
  onOpenSalesByDays,
  onOpenRouteHistory,
  activeDatabase,
  onOpenMotivation,
  canOpenMotivation,
  onOpenReceivables,
  onOpenCalendar,
  canOpenReceivables,

  onOpenActiveCustomerBase,
  onOpenImplementation,
  onOpenStoreCheck,
  onOpenStoreCheckReview,
  onOpenMessages,
  unreadMessagesCount,
  onOpenPlanTargets,
  canOpenPlanTargets,
  canOpenDisplayReport,
  canOpenBonusReport,
  canOpenGallery,
  canOpenLaskaGallery,
  canOpenPhotoReports,
  canOpenSales,
  canOpenSalesByDays,
  canOpenRouteHistory,

  canOpenActiveCustomerBase,
  canOpenImplementation,
  canOpenMessages,
  canOpenStoreCheck,
  canOpenStoreCheckReview,
}: Props) {
  const scope = salesOfflineScope();
  const laska = activeDatabase === 'laska';
  const report = useQuery({
    queryKey:['go-execution',scope],
    enabled:!!scope && laska && canOpenImplementation, networkMode:"always", refetchOnReconnect:"always", staleTime:60000, retry:false,
    queryFn:({signal})=>snapshot(scope,"execution",signal,async()=>{const result=await apiGet<{turnover:number|null;facts:Array<{scope:string;metric:string;actual:number|null;target:number}>}>('/api/laska/plan-targets/execution?key=',{authenticated:true,signal}); return {turnover:result.turnover,facts:result.facts.filter(f=>!f.scope).map(({metric,target,actual})=>({metric,target,actual}))};})
  });
  const debts = useQuery({
    queryKey:['go-debt',scope],
    enabled:!!scope && laska && canOpenReceivables, networkMode:"always", refetchOnReconnect:"always", staleTime:60000, retry:false,
    queryFn:({signal})=>snapshot(scope,"debt",signal,async()=>(await fetchReceivables({representatives:[],statuses:[],search:'',page:1},signal)).totals.overdue)
  });
  const facts = report.isError ? [] : report.data?.value.facts ?? [];
  const plan = facts.find(f=>f.metric==='grn');
  const percent = plan && plan.target>0 && plan.actual!=null ? Math.round(100*plan.actual/plan.target) : null;
  const money = (v?:number|null)=>v==null?'—':v.toLocaleString('uk-UA',{maximumFractionDigits:2})+' ₴';
  const [more,setMore]=useState(false);
  const withVersion = (iconPath: string) => `${iconPath}?v=${__APP_VERSION__}`;
  const [section, setSection] = useState<'home' | 'analytics' | 'photos' | 'orders' | 'calendar'>('home');

  const iconPaths: Record<string, ReactNode> = {
    home: <path d="M3 10 12 3l9 7v11h-6v-7H9v7H3Z"/>,
    camera: <><path d="M3 7h4l2-3h6l2 3h4v13H3Z"/><circle cx="12" cy="13" r="4"/></>,
    pin: <><path d="M12 22S4 14 4 9a8 8 0 0 1 16 0c0 5-8 13-8 13Z"/><circle cx="12" cy="9" r="2.5"/></>,
    warning: <path d="m12 3 10 17H2ZM12 9v4m0 3v.2"/>,
    target: <><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12 22 2"/></>,
    dictionaries: (
      <>
        <rect x="3" y="4" width="8" height="16" rx="1" />
        <rect x="13" y="4" width="8" height="16" rx="1" />
        <path d="M5 8h4M15 8h4M5 12h4M15 12h4" />
      </>
    ),
    receivables: (
      <>
        <rect x="3" y="5" width="18" height="15" rx="2" />
        <path d="M3 10h18M7 3v4M17 3v4M7 15h4M15 15h2" />
      </>
    ),
    motivation: (
      <>
        <path d="m3 17 6-6 4 4 8-9" />
        <path d="M15 6h6v6" />
      </>
    ),
    sales: (
      <>
        <path d="M4 20V12M10 20V7M16 20v-5M22 20V3" />
      </>
    ),
    'route-history': (
      <>
        <path d="M6 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM18 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />
        <path d="M9 16h5a4 4 0 0 0 4-4v-2" />
      </>
    ),
    gallery: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <circle cx="8" cy="8" r="1.5" />
        <path d="m3 17 6-6 4 4 3-3 5 5" />
      </>
    ),
    'sales-by-days': (
      <>
        <path d="M3 3v18h18M7 15l4-5 4 3 5-7" />
      </>
    ),
    'active-customer-base': (
      <>
        <path d="M4 20V5h16v15M8 9h8M8 13h8M8 17h5" />
      </>
    ),
    messages: (
      <>
        <path d="M4 4h16v13H8l-4 4zM8 9h8M8 13h5" />
      </>
    ),
    implementation: (
      <>
        <path d="M3 21h18M5 17v-4m5 4V9m5 8v-5m-5-7 3 3 7-6" />
      </>
    ),
    'store-check-review': (
      <>
        <rect x="5" y="4" width="14" height="17" rx="2" />
        <path d="M9 4V2h6v2M8 12l3 3 5-6" />
      </>
    ),
    'plan-targets': (
      <>
        <circle cx="12" cy="12" r="9" />
        <circle cx="12" cy="12" r="5" />
        <circle cx="12" cy="12" r="1" />
      </>
    ),
    bonus: (
      <>
        <path d="M3 7h4l2-3h6l2 3h4v13H3z" />
        <circle cx="12" cy="13" r="4" />
      </>
    ),
    display: (
      <>
        <path d="m3 11 13-6v14L3 14zM7 15l2 6h4l-2-5M16 10h4" />
      </>
    ),
    'store-check': (
      <>
        <rect x="5" y="4" width="14" height="17" rx="2" />
        <path d="M9 4V2h6v2M8 12l3 3 5-6" />
      </>
    ),
  };
  const renderIcon = (key: string) => (
    <svg
      width="28"
      height="28"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {iconPaths[key] ?? iconPaths.dictionaries}
    </svg>
  );

  const topMenuItems: MenuItem[] = [
    {
      key: 'dictionaries',
      label: 'Довідники',
      icon: withVersion('/icons/ClientProduct.svg'),
      onClick: onOpenDictionaries,
      visible: canOpenDictionaries,
    },
    {
      key: 'receivables',
      label: 'Дебіторка',
      icon: withVersion('/icons/calendar-icon-64.svg'),
      onClick: onOpenReceivables,
      visible: canOpenReceivables,
    },
    {
      key: 'motivation',
      label: 'Контроль мотивації',
      icon: withVersion('/icons/implementation.svg'),
      onClick: onOpenMotivation,
      visible: activeDatabase === 'laska' && canOpenMotivation,
    },
    {
      key: 'sales',
      label: 'Продажі',
      icon: withVersion('/icons/chart-icon-64.svg'),
      onClick: onOpenSales,
      visible: canOpenSales,
    },
    {
      key: 'route-history',
      label: 'Історія продажів',
      icon: withVersion('/icons/ClientProduct.svg'),
      onClick: onOpenRouteHistory,
      visible: canOpenRouteHistory,
    },
    {
      key: 'gallery',
      label: 'Галерея',
      icon: withVersion('/icons/gallery-icon-64.svg'),
      onClick: activeDatabase === 'laska' ? onOpenLaskaGallery : onOpenGallery,
      visible: activeDatabase === 'laska'
        ? canOpenLaskaGallery
        : activeDatabase === 'olgatorg' && canOpenGallery,
    },
    {
      key: 'photo-report',
      label: 'Фотозвіт',
      icon: withVersion('/icons/gallery-icon-64.svg'),
      onClick: onOpenPhotoReports,
      visible: activeDatabase === 'laska' && canOpenPhotoReports,
    },
    {
      key: 'sales-by-days',
      label: 'Продажі по днях',
      icon: withVersion('/icons/calendar-icon-64.svg'),
      onClick: onOpenSalesByDays,
      visible: canOpenSalesByDays,
    },
    {
      key: 'active-customer-base',
      label: 'Цілі маршрута',
      icon: withVersion('/icons/calendar-icon-64.svg'),
      onClick: onOpenActiveCustomerBase,
      visible: activeDatabase === 'olgatorg' && canOpenActiveCustomerBase,
    },
    {
      key: 'messages',
      label: 'Дошка інформації',
      icon: withVersion('/icons/message-icon-64.svg'),
      onClick: onOpenMessages,
      badge: unreadMessagesCount > 0 ? unreadMessagesCount : null,
      visible: activeDatabase === 'olgatorg' && canOpenMessages,
    },
    {
      key: 'implementation',
      label: 'Виконання показників',
      icon: withVersion('/icons/implementation.svg'),
      onClick: onOpenImplementation,
      visible: activeDatabase === 'olgatorg' && canOpenImplementation,
    },
    {
      key: 'store-check-review',
      label: 'Перегляд StoreCheck',
      icon: withVersion('/icons/storecheck.svg'),
      onClick: onOpenStoreCheckReview,
      visible: activeDatabase === 'olgatorg' && canOpenStoreCheckReview,
    },
    {
      key: 'plan-targets',
      label: activeDatabase === 'laska' ? 'Планування' : 'Планові показники',
      icon: withVersion('/icons/icons_planning.svg'),
      onClick: onOpenPlanTargets,
      visible: (activeDatabase === 'olgatorg' || activeDatabase === 'laska') && canOpenPlanTargets,
    },
  ];

  const bottomMenuItems: MenuItem[] = [
    { key: 'bonus', label: 'Фотозвіт', icon: withVersion('/icons/camera-icon-64.svg'), onClick: onOpenPhotoReports, visible: activeDatabase === 'laska' && canOpenPhotoReports },
    {
      key: 'bonus',
      label: 'Додавання фотозвіту',
      icon: withVersion('/icons/camera-icon-64.svg'),
      onClick: onOpenBonus,
      visible: activeDatabase === 'olgatorg' && canOpenBonusReport,
    },
    {
      key: 'display',
      label: 'Додавання фотозвіту для Акція на представленність',
      icon: withVersion('/icons/promo-icon-64.svg'),
      onClick: onOpenDisplay,
      visible: activeDatabase === 'olgatorg' && canOpenDisplayReport,
    },
    {
      key: 'store-check',
      label: 'Додавання StoreCheck',
      icon: withVersion('/icons/storecheck.svg'),
      onClick: onOpenStoreCheck,
      visible: activeDatabase === 'olgatorg' && canOpenStoreCheck,
    },
  ];

  const descriptions: Record<string, string> = {
    sales: 'Показники, фільтри та звіти',
    'sales-by-days': 'Динаміка продажів і графіки',
    'route-history': 'Торгові точки та історія замовлень',
    motivation: 'Перевірки та результати команди',
    gallery: 'Фото та результати перевірок',
    messages: 'Повідомлення для команди',
  };
  return (
    <div className={styles.container}>
      {section === 'home' ? (
        <div className={styles.go}>
          <div className={styles.line}><span>Панель продажів</span><span>{new Date().toLocaleDateString('uk-UA',{day:'numeric',month:'long'})}</span></div>
          {laska && canOpenImplementation && <>
            <button className={styles.total} onClick={onOpenImplementation}>Продажі за місяць<strong>{report.isLoading?'…':money(report.isError?null:report.data?.value.turnover)}</strong></button>
            <button className={styles.row} onClick={onOpenImplementation}>{renderIcon('target')}План <b>{percent==null?'—':percent+'%'}</b>
              {percent!=null && <progress max="100" value={Math.min(100,Math.max(0,percent))}/>}</button>
            <button className={styles.row} onClick={canOpenActiveCustomerBase?onOpenActiveCustomerBase:onOpenImplementation}>{renderIcon('active-customer-base')}АКБ <b>{facts.find(f=>f.metric==='tt')?.actual ?? '—'}</b></button>
          </>}
          {laska && canOpenReceivables && <button className={styles.row} onClick={onOpenReceivables}>{renderIcon('warning')}Борги 14+ <b style={{color:'var(--gold)'}}>{debts.isLoading?'…':money(debts.isError?null:debts.data?.value)}</b></button>}
          {laska && canOpenImplementation && !report.isError && report.data?.local && <small>Продажі з телефону · {new Date(report.data.savedAt).toLocaleString('uk-UA')}</small>}
          {laska && canOpenReceivables && !debts.isError && debts.data?.local && <small>Борги з телефону · {new Date(debts.data.savedAt).toLocaleString('uk-UA')}</small>}
          {(report.isError || debts.isError) && <small>Частина показників недоступна</small>}
          <div className={styles.quick}>
            {canOpenRouteHistory && <button onClick={onOpenRouteHistory}>{renderIcon('pin')}Маршрут</button>}
            <button onClick={()=>window.dispatchEvent(new CustomEvent('soda:open-section',{detail:'Фотозвіт'}))}>{renderIcon('camera')}Фотозвіт</button>
            <button onClick={()=>window.dispatchEvent(new CustomEvent('soda:open-section',{detail:'Аналітика'}))}>{renderIcon('sales')}Аналітика</button>
            {onOpenCalendar && <button onClick={onOpenCalendar}>{renderIcon('receivables')}Календар</button>}
          </div>
          <nav className={styles.dock} aria-label="Швидка навігація">
            <button aria-current={!more?'page':undefined} onClick={()=>{setMore(false);window.scrollTo(0,0)}}>{renderIcon('home')}Головна</button>
            {canOpenSales && <button onClick={onOpenSales}>{renderIcon('sales')}Продажі</button>}
            {canOpenRouteHistory && <button onClick={onOpenRouteHistory}>{renderIcon('active-customer-base')}Клієнти</button>}
            <button aria-expanded={more} onClick={()=>{setMore(!more); if(!more) requestAnimationFrame(()=>document.getElementById('go-more')?.scrollIntoView({block:'start'}))}}><span>•••</span>Більше</button>
          </nav>
          {more && <section id="go-more" className={styles.grid} aria-label="Розділи SODA">
          {([
            ['orders', 'Замовлення', 'У розробці'],
            ['implementation', 'Виконання', 'План, факт і активні торгові точки'],
            ['analytics', 'Аналітика', 'Продажі, звіти та показники'],
            ['dictionaries', 'Довідники', 'Товари, маршрути, обладнання і прайс'],
            ['receivables', 'Дебіторка', 'Заборгованість та накладні'],
            ['photos', 'Фотозвіт', 'Створення, галерея та перевірки'],
            ['calendar', 'Мій календар', onOpenCalendar ? 'Маршрут і торгові точки на день' : 'У розробці'],
          ] as const).filter(([key]) => key !== 'implementation' || (activeDatabase === 'laska' && canOpenImplementation)).map(([key, label, description]) => (
            <button key={key} type="button" className={styles.card}
              disabled={key === 'receivables' && !canOpenReceivables}
              onClick={() => {
                setSection('home');
                if (key === 'implementation') onOpenImplementation();
                else if (key === 'receivables') onOpenReceivables();
                else if (key === 'calendar' && onOpenCalendar) onOpenCalendar();
                else if (key === 'dictionaries') onOpenDictionaries();
                else window.dispatchEvent(new CustomEvent('soda:open-section', { detail: ({ analytics: 'Аналітика', photos: 'Фотозвіт', orders: 'Замовлення', calendar: 'Мій календар' } as Record<string,string>)[key] }));
              }}>
              <span className={styles.iconWrap}>{renderIcon(key === 'implementation' ? 'implementation' : key === 'receivables' ? 'receivables' : key === 'dictionaries' ? 'dictionaries' : key === 'photos' ? 'gallery' : key === 'analytics' ? 'sales' : key === 'calendar' ? 'sales-by-days' : 'dictionaries')}</span>
              <span className={styles.cardCopy}><strong>{label}</strong><small>{description}</small></span>
              <span className={styles.arrow} aria-hidden="true">›</span>
            </button>
          ))}
        </section>}
        </div>
      ) : (
        <section className={styles.subsection} aria-label="Підрозділи SODA">
          <div className={styles.sectionHeader}>
            
            <h2>{section === 'analytics' ? 'Аналітика' : section === 'photos' ? 'Фотозвіт' : section === 'orders' ? 'Замовлення' : 'Мій календар'}</h2>
          </div>
          {(section === 'orders' || section === 'calendar') ? <p className={styles.placeholder}>У розробці</p> : (
            <div className={styles.grid}>
              {(section === 'analytics'
                ? topMenuItems.filter(item => item.visible && item.key !== 'receivables' && item.key !== 'dictionaries' && item.key !== 'gallery' && item.key !== 'photo-report')
                : [...topMenuItems.filter(item => item.visible && (item.key === 'gallery' || item.key === 'photo-report')), ...bottomMenuItems.filter(item => item.visible && item.key !== 'bonus')]
              ).map((item, index) => (
                <button type="button" key={`${item.key}-${index}`} onClick={item.onClick} className={styles.card}>
                  <span className={styles.iconWrap}>{renderIcon(item.key)}</span>
                  <span className={styles.cardCopy}><strong>{item.label}</strong><small>{descriptions[item.key] ?? 'Відкрити розділ'}</small></span>
                  {item.badge ? <span className={styles.badge}>{item.badge}</span> : <span className={styles.arrow} aria-hidden="true">›</span>}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

    </div>
  );
}
