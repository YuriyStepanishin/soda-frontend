import { useQuery } from '@tanstack/react-query';
import { android, serial, sqlite } from '../../api/androidSales';
import { ApiError, apiGet } from '../../api/client';
import { salesOfflineScope, readSalesSettings, saveSalesSettings, getSalesReadStatuses } from '../../api/salesOffline';
type Rep={code:string;name:string;turnover:number|null;overdue:number;penalty:number;facts:{scope:string;metric:string;target:number;actual:number|null}[]};
import { useState, type ReactNode } from 'react';

import OfflinePanel from './OfflinePanel';
import AnimatedSales from './AnimatedSales';
import styles from './HomePage.module.css';

const kyivMonth = (time: number) => new Intl.DateTimeFormat('uk-UA',{timeZone:'Europe/Kyiv',year:'numeric',month:'2-digit'}).format(time);

async function snapshot<T>(scope:string|null, name:string, signal:AbortSignal, read:()=>Promise<T>) {
  const key = scope+'\nhttps://soda.invalid/dashboard/'+name;
  const current = () => !!scope && !signal.aborted && salesOfflineScope()===scope;
  try {
    const value = await read();
    const status=getSalesReadStatuses(['/api/laska/plan-targets/dashboard'])[0];
    const savedAt = status?.savedAt ?? Date.now();
    if(status?.source==='device') {
      if(!current())throw new DOMException('Сесію змінено','AbortError');
      return {value,savedAt,local:true};
    }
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
    if(!(error instanceof TypeError || error instanceof ApiError || !navigator.onLine)) throw error;
    const row=await sqlite.get(key);
    if(!current() || !row || row.scope!==scope || Date.now()-row.savedAt>7*86400000 ||
       (kyivMonth(row.savedAt)!==kyivMonth(Date.now()))) throw error;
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
    queryKey:['go-team',scope,kyivMonth(Date.now())],
    enabled:!!scope && laska && (canOpenImplementation || canOpenReceivables),
    networkMode:'always', refetchOnReconnect:'always', staleTime:60000, retry:1,
    queryFn:({signal})=>snapshot(scope,'team-v1',signal,()=>apiGet<{team:Rep[]}>(
      '/api/laska/plan-targets/dashboard',{authenticated:true,signal}))
  });
  const [selection,setSelection]=useState(()=>readSalesSettings<string[]>('dashboard-team'));
  const team=report.isError ? [] : report.data?.value.team ?? [];
  const chosen=team.filter(r=>selection?.includes(r.code));
  const reps=chosen.length ? chosen : team;
  const facts=reps.flatMap(r=>r.facts).filter(f=>f.target>0);
  const display=(metric:string)=>{
    const list=facts.filter(f=>f.scope==='Тоннаж' && f.metric===metric);
    if(!list.length || list.length!==reps.length || list.some(f=>f.actual==null)) return '—';
    const plan=list.reduce((s,f)=>s+f.target,0);
    const actual=list.reduce((s,f)=>s+Number(f.actual),0);
    return actual.toLocaleString('uk-UA',{maximumFractionDigits:1})+' / '+plan.toLocaleString('uk-UA')+' · '+(100*actual/plan).toFixed(1).replace('.',',')+'%';
  };
  const total=(field:'turnover'|'overdue'|'penalty')=>!reps.length||reps.some(r=>r[field]==null)?null:reps.reduce((n,r)=>n+Number(r[field]),0);
  const money = (v?:number|null)=>v==null?'—':v.toLocaleString('uk-UA',{maximumFractionDigits:2})+' ₴';

  const withVersion = (iconPath: string) => `${iconPath}?v=${__APP_VERSION__}`;
  const [section] = useState<'home' | 'analytics' | 'photos' | 'orders' | 'calendar'>('home');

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
          <OfflinePanel key={scope} laska={laska} />
          {laska && team.length>1 && <details className={styles.team}>
            <summary>ПТТ · {reps.map(r=>r.code.replace('ПТТ-','')).join(', ')} ▾</summary>
            {team.map(r=><label key={r.code}>
              <input type="checkbox" checked={reps.includes(r)} disabled={reps.length===1&&reps.includes(r)}
                onChange={()=>{const next=(reps.includes(r)?reps.filter(x=>x!==r):[...reps,r]).map(x=>x.code);
                  setSelection(next);saveSalesSettings('dashboard-team',next)}}/>
              {r.code} · {r.name}</label>)}
          </details>}
          {laska && team.length===1 && <small>{team[0].code} · {team[0].name}</small>}
          {laska && canOpenImplementation && <>
            <button className={styles.total} onClick={onOpenImplementation}>Продажі за місяць<AnimatedSales key={[scope,kyivMonth(Date.now()),...reps.map(r=>r.code).sort()].join('|')} value={total('turnover')} loading={report.isLoading}/></button>
            <button className={styles.row} onClick={onOpenImplementation}>{renderIcon('target')}Тоннаж, кг <b>{display('kg')}</b></button>
            <button className={styles.row} onClick={canOpenActiveCustomerBase?onOpenActiveCustomerBase:onOpenImplementation}>{renderIcon('active-customer-base')}АКБ <b>{display('tt')}</b></button>
            <button className={styles.row} onClick={onOpenImplementation}>{renderIcon('implementation')}KPI виконано <b>{facts.length ? facts.filter(f=>f.actual!=null&&f.actual>=f.target).length+' / '+facts.length : '—'}</b></button>
          </>}
          {laska && canOpenReceivables &&
            <button className={`${styles.row} ${styles.debtRow}`} onClick={onOpenReceivables}>
              {renderIcon('warning')}<span>Борги 14+</span>
              <b className={styles.debtValues}>
                <span>{money(total('overdue'))}</span>
                <small>(21+: {money(total('penalty'))})</small>
              </b>
            </button>}
          {laska && report.data?.local && <small>Збережені дані · {new Date(report.data.savedAt).toLocaleString('uk-UA')}</small>}
          {laska && (report.isError || report.isSuccess&&!team.length) && <button className={styles.row} onClick={()=>void report.refetch()}>Показники недоступні · Повторити</button>}

          <div className={styles.quick}>
            {canOpenDictionaries && <button onClick={onOpenDictionaries}>{renderIcon('dictionaries')}Довідники</button>}
            <button onClick={()=>window.dispatchEvent(new CustomEvent('soda:open-section',{detail:'Фотозвіт'}))}>{renderIcon('camera')}Фотозвіт</button>
            <button onClick={()=>window.dispatchEvent(new CustomEvent('soda:open-section',{detail:'Аналітика'}))}>{renderIcon('sales')}Аналітика</button>
            {onOpenCalendar && <button onClick={onOpenCalendar}>{renderIcon('receivables')}Календар</button>}
          </div>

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
