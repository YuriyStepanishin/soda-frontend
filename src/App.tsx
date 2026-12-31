import { lazy, Suspense, useEffect, useState } from 'react';

import { useQueryClient } from '@tanstack/react-query';
import {
  dictionarySections,
  type DictionarySection,
} from './components/DictionaryEditor/dictionarySections';

const DictionaryEditor = lazy(
  () => import('./components/DictionaryEditor/DictionaryEditor')
);

const MotivationPage = lazy(
  () => import('./components/MotivationPage/MotivationPage')
);
const ReceivablesPage = lazy(
  () => import('./components/ReceivablesPage/ReceivablesPage')
);
const RouteSalesPage = lazy(() => import('./components/RouteSalesPage/RouteSalesPage'));
const AbcPage = lazy(() => import('./components/AbcPage/AbcPage'));
const TerritorySalesPage = lazy(() => import('./components/TerritorySalesPage/TerritorySalesPage'));
const CalendarPage = lazy(() => import('./components/CalendarPage/CalendarPage'));

const HomePage = lazy(() => import('./components/HomePage/HomePage'));

const StoreSelector = lazy(
  () => import('./components/StoreSelector/StoreSelector')
);

const ShowcasePromotion = lazy(
  () => import('./components/ShowcasePromotion/ShowcasePromotion')
);

const ReportBonusForm = lazy(
  () => import('./components/PhotoReport/PhotoReport')
);

const PhotoGallery = lazy(
  () => import('./components/PhotoGallery/PhotoGallery')
);
const LaskaPhotoReports = lazy(
  () => import('./components/LaskaPhotoReports/LaskaPhotoReports')
);
const LaskaPlanTargets = lazy(
  () => import('./components/LaskaPlanTargets/LaskaPlanTargets')
);

const SalesPage = lazy(() => import('./components/SalesPage/SalesPage'));

const SalesByDaysPage = lazy(
  () => import('./components/SalesByDaysPage/SalesByDaysPage')
);

const RouteHistoryPage = lazy(
  () => import('./components/RouteHistoryPage/RouteHistoryPage')
);

const ActiveCustomerBase = lazy(
  () => import('./components/ActiveCustomerBase/ActiveCustomerBase')
);

const ImplementationPage = lazy(
  () => import('./components/ImplementationPage/ImplementationPage')
);

const InfoBoardPage = lazy(
  () => import('./components/InfoBoardPage/InfoBoardPage')
);

const StoreCheckPage = lazy(
  () => import('./components/StoreCheckPage/StoreCheckPage')
);

const StoreCheckReviewPage = lazy(
  () => import('./components/StoreCheckReviewPage')
);

const PlanTargetsPage = lazy(
  () => import('./components/PlanTargetsPage/PlanTargetsPage')
);

import { NavigationProvider } from './components/Navigation/NavigationContext';
import AppShell, { type NavigationItem } from './components/AppShell/AppShell';
import Loader from './components/Loader/Loader';
import UserMenu from './components/UserMenu/UserMenu';
import AppDialog from './components/Navigation/AppDialog';

import { clearAuthSession, getAuthSession } from './api/auth';
import { apiGet } from './api/client';
import { salesOfflineScope } from './api/salesOffline';
import { startBackgroundSalesSync } from './api/backgroundSalesSync';
import { backDestination } from './utils/navigation';

import { useMessagesCenter } from './hooks/useMessagesCenter';

import {
  canAccessSection,
  getUserDepartment,
  getUserRole,
  getRoleLabel,
  type AppSection,
} from './config/userRoles';

import { backendFeatures } from './config/backendFeatures';

// App is the top-level flow coordinator:
// - keeps auth and navigation state
// - keeps currently selected tenant
// - enforces role/feature access
// - routes user to page-level lazy modules
//
// IMPORTANT:
// App does not contain company-specific sales pages.
// All companies use the same SalesPage.
// The active company is represented by activeDatabase.

export default function App() {
  const queryClient = useQueryClient();

  const [page, setPage] = useState<
    | 'home'
    | 'sales'
    | 'sales-by-days'
    | 'route-history'
    | 'route-sales'
    | 'abc'
    | 'territory-sales'
    | 'active-customer-base'
    | 'implementation'
    | 'store-check'
    | 'store-check-review'
    | 'messages'
    | 'plan-targets'
    | 'motivation'
    | 'receivables'
    | 'calendar'
    | 'dictionaries'
    | 'photo-reports'
    | 'photo-gallery'
  >('home');
  const [dictionarySection, setDictionarySection] =
    useState<DictionarySection>('products');

  const [email, setEmail] = useState<string | null>(
    () => getAuthSession()?.email ?? null
  );
  const [salesByDaysOrigin, setSalesByDaysOrigin] = useState<'home' | 'sales'>(
    'home'
  );

  const [activeDatabase, setActiveDatabase] = useState<string>(() => {
    const user = getAuthSession()?.user;
    return user?.role === 'admin' ? 'laska' : (user?.tenant ?? '');
  });

  useEffect(() => {
    if (activeDatabase) localStorage.setItem('activeTenant', activeDatabase);
    else localStorage.removeItem('activeTenant');
  }, [activeDatabase]);

  useEffect(() => {
    if (!email || !activeDatabase) return;
    const refresh = () => {
      for(const key of ['go-team','go-execution','go-debt','laska-execution','laska-calendar','receivables','laska-route-sales','laska-territory'])
        void queryClient.invalidateQueries({queryKey:[key]});
    };
    if(activeDatabase==='laska') {
      void import('./components/LaskaPhotoReports/LaskaPhotoReports')
        .then(mod=>mod.processPhotoOutbox()).catch(()=>{});
    }
    const refreshExecution = () => {
      for (const key of ['laska-execution', 'go-execution']) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    };
    window.addEventListener('go:execution-updated', refreshExecution);
    const stop=startBackgroundSalesSync();
    window.addEventListener('go:new-data',refresh);
    return () => {
      stop();
      window.removeEventListener('go:new-data', refresh);
      window.removeEventListener('go:execution-updated', refreshExecution);
    };
  }, [email, activeDatabase,queryClient]);

  const [isUserMenuOpen, setIsUserMenuOpen] = useState(
    () => !email || !activeDatabase
  );
  const [logoutPending, setLogoutPending] = useState(false);
  const [sessionNotice, setSessionNotice] = useState(false);

  useEffect(() => {
    const expired = () => {
      if (!getAuthSession()) return;
      clearAuthSession();
      setEmail(null);
      setIsUserMenuOpen(true);
      setSessionNotice(true);
    };
    window.addEventListener('soda:session-expired', expired);
    return () => window.removeEventListener('soda:session-expired', expired);
  }, []);

  const [showStoreSelector, setShowStoreSelector] = useState(false);

  const [reportType, setReportType] = useState<'display' | 'bonus' | null>(
    null
  );

  const [showGallery, setShowGallery] = useState(false);

  const [selectedStore, setSelectedStore] = useState<{
    department: string;
    representative: string;
    store: string;
  } | null>(null);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [page, showGallery, showStoreSelector, selectedStore]);

  const messagesCenter = useMessagesCenter(email);

  const userRole = getUserRole(email);
  const userDepartment = getUserDepartment(email);

  const canEditDictionaries =
    activeDatabase === 'laska' && userRole === 'admin';
  const canOpenMotivation =
    activeDatabase === 'laska' &&
    ['admin', 'manager'].includes(getAuthSession()?.user.role ?? '');
  const canUseLaskaTools =
    activeDatabase === 'laska' &&
    ['admin', 'manager', 'supervisor', 'agent'].includes(
      userRole ?? getAuthSession()?.user.role ?? ''
    );
  useEffect(() => {
    if (!email || !canUseLaskaTools) return;
    const scope = salesOfflineScope();
    if (!scope) return;
    let stopped = false;
    const current = () => !stopped && navigator.onLine && salesOfflineScope() === scope;
    const timer = window.setTimeout(() => {
      void (async () => {
        if (!current()) return;
        await queryClient.prefetchQuery({
          queryKey: ['laska-route-sales', email, '', '', '', 'uah'],
          queryFn: ({ signal }) => apiGet('/api/laska/route-sales', { authenticated: true, signal, query: { metric: 'uah' } }),
          staleTime: 5 * 60_000, gcTime: 60 * 60_000, retry: false,
        });
      })();
    }, 2000);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [email, canUseLaskaTools, queryClient]);

  const canOpenLaskaGallery =
    activeDatabase === 'laska' && canAccessSection(userRole, 'gallery');
  const canOpenReceivables =
    activeDatabase === 'laska' &&
    !!email &&
    ['admin', 'manager', 'supervisor', 'agent'].includes(
      userRole ?? getAuthSession()?.user.role ?? ''
    );

  const canOpenDictionaries = activeDatabase === 'laska' && Boolean(userRole);

  const canAccess = (section: AppSection) =>
    canAccessSection(userRole, section);

  function resetToHome() {
    setPage('home');
    setShowStoreSelector(false);
    setReportType(null);
    setShowGallery(false);
    setSelectedStore(null);
  }

  function navigateBack() {
    const destination = backDestination({
      page,
      salesByDaysOrigin,
      showGallery,
      showStoreSelector,
      hasSelectedStore: !!selectedStore,
    });
    if (destination === 'close-gallery') {
      setShowGallery(false);
      return;
    }
    if (destination === 'select-store') {
      setSelectedStore(null);
      return;
    }
    if (destination === 'close-selector') {
      setShowStoreSelector(false);
      setReportType(null);
      return;
    }
    if (destination === 'sales') {
      setPage('sales');
      return;
    }
    resetToHome();
  }

  function handleLogin(nextEmail: string) {
    setEmail(nextEmail);

    const session = getAuthSession();

    // Admin must explicitly select a working company after signing in.
    // tenantAdmin identifies the credential store, not a default company.
    const user = session?.user;

    const tenant = user?.role === 'admin' ? 'laska' : (user?.tenant ?? '');

    setActiveDatabase(tenant);

    if (tenant) {
      localStorage.setItem('activeTenant', tenant);
    } else {
      localStorage.removeItem('activeTenant');
    }

    queryClient.clear();

    setIsUserMenuOpen(!tenant);
  }

  async function performLogout() {
    setLogoutPending(false);
    await queryClient.cancelQueries();
    clearAuthSession();

    setEmail(null);
    setActiveDatabase('');
    localStorage.removeItem('activeTenant');

    void queryClient.clear();

    resetToHome();

    setIsUserMenuOpen(true);
  }

  function handleLogout() {
    setLogoutPending(true);
  }

  /**
   * Centralized authorization for protected sections.
   */
  function runProtectedAction(action: () => void, section?: AppSection) {
    if (!email) {
      setIsUserMenuOpen(true);
      return;
    }

    if (!activeDatabase) {
      setIsUserMenuOpen(true);
      return;
    }

    if (section && !canAccess(section)) {
      return;
    }

    action();
  }

  function renderPage() {
    if (page === 'abc' && canUseLaskaTools && canAccess('sales') && email) {
      return <Suspense fallback={<Loader />}><AbcPage key={email} /></Suspense>;
    }
    if (page === 'territory-sales' && canUseLaskaTools && email) {
      return <Suspense fallback={<Loader />}><TerritorySalesPage key={email} email={email} /></Suspense>;
    }
    if (page === 'route-sales' && canUseLaskaTools && email) {
      return <Suspense fallback={<Loader />}><RouteSalesPage key={email} email={email} /></Suspense>;
    }
    if (page === 'calendar' && canUseLaskaTools && email) {
      return <Suspense fallback={<Loader />}><CalendarPage email={email} /></Suspense>;
    }
    if (
      email &&
      ((page === 'photo-reports' && canUseLaskaTools) ||
        (page === 'photo-gallery' && canOpenLaskaGallery))
    ) {
      return (
        <Suspense fallback={<Loader />}>
          <LaskaPhotoReports
            key={`${email}:${page}`}
            email={email}
            mode={page === 'photo-reports' ? 'create' : 'gallery'}
          />
        </Suspense>
      );
    }
    if ((page === 'plan-targets' || page === 'implementation') && canUseLaskaTools) {
      return (
        <Suspense fallback={<Loader />}>
          <LaskaPlanTargets
            key={page}
            execution={page === 'implementation'}
            canEdit={['admin', 'manager'].includes(userRole ?? '')}
          />
        </Suspense>
      );
    }
    if (page === 'dictionaries' && canOpenDictionaries && email) {
      return (
        <Suspense fallback={<Loader />}>
          <DictionaryEditor
            key={email}
            email={email}
            canEdit={canEditDictionaries}
            kind={dictionarySection}
          />
        </Suspense>
      );
    }
    if (page === 'receivables' && canOpenReceivables) {
      return (
        <Suspense fallback={<Loader />}>
          <ReceivablesPage
            key={`${activeDatabase}:${email}`}
            onBack={() => setPage('home')}
          />
        </Suspense>
      );
    }
    /**
     * PHOTO GALLERY
     *
     * This module is currently available only for OLGATORG.
     * This is a feature limitation, not tenant routing.
     */
    if (
      showGallery &&
      activeDatabase === 'olgatorg' &&
      canAccess('gallery') &&
      backendFeatures.gallery
    ) {
      return (
        <>
          <Suspense fallback={<Loader />}>
            <PhotoGallery onBack={() => setShowGallery(false)} />
          </Suspense>
        </>
      );
    }

    /**
     * SALES
     *
     * IMPORTANT:
     * There is ONE SalesPage for ALL companies.
     *
     * SalesPage/backend work with the currently selected
     * activeDatabase.
     *
     * No:
     *   laska-sales
     *   olgatorg-sales
     *   company3-sales
     *
     * This is what makes the architecture scalable.
     */
    if (page === 'sales' && canAccess('sales')) {
      return (
        <>
          <Suspense fallback={<Loader />}>
            <SalesPage
              onBack={() => setPage('home')}
              onOpenSalesByDays={() => {
                setSalesByDaysOrigin('sales');
                setPage('sales-by-days');
              }}
            />
          </Suspense>
        </>
      );
    }

    if (page === 'sales-by-days' && canAccess('sales')) {
      return (
        <>
          <Suspense fallback={<Loader />}>
            <SalesByDaysPage
              key={activeDatabase}
              database={activeDatabase}
              onBack={() => setPage(salesByDaysOrigin)}
            />
          </Suspense>
        </>
      );
    }

    /**
     * ROUTE HISTORY
     */
    if (page === 'route-history' && canAccess('route-history')) {
      return (
        <>
          <Suspense fallback={<Loader />}>
            <RouteHistoryPage
              key={activeDatabase}
              onBack={() => setPage('home')}
              database={activeDatabase}
            />
          </Suspense>
        </>
      );
    }

    /**
     * ACTIVE CUSTOMER BASE
     */
    if (
      page === 'active-customer-base' &&
      activeDatabase === 'olgatorg' &&
      canAccess('active-customer-base')
    ) {
      return (
        <>
          <Suspense fallback={<Loader />}>
            <ActiveCustomerBase onBack={() => setPage('home')} />
          </Suspense>
        </>
      );
    }

    /**
     * IMPLEMENTATION
     */
    if (
      page === 'implementation' &&
      activeDatabase === 'olgatorg' &&
      canAccess('implementation')
    ) {
      return (
        <>
          <Suspense fallback={<Loader />}>
            <ImplementationPage onBack={() => setPage('home')} />
          </Suspense>
        </>
      );
    }

    /**
     * STORE CHECK
     */
    if (
      page === 'store-check' &&
      activeDatabase === 'olgatorg' &&
      backendFeatures.storeCheckCreate
    ) {
      return (
        <>
          <Suspense fallback={<Loader />}>
            <StoreCheckPage onBack={() => setPage('home')} />
          </Suspense>
        </>
      );
    }

    /**
     * STORE CHECK REVIEW
     */
    if (
      page === 'store-check-review' &&
      activeDatabase === 'olgatorg' &&
      backendFeatures.storeCheckReview
    ) {
      return (
        <>
          <Suspense fallback={<Loader />}>
            <StoreCheckReviewPage onBack={() => setPage('home')} />
          </Suspense>
        </>
      );
    }

    /**
     * PLAN TARGETS
     */
    if (
      page === 'plan-targets' &&
      activeDatabase === 'olgatorg' &&
      canAccess('plan-targets') &&
      backendFeatures.planTargets
    ) {
      return (
        <>
          <Suspense fallback={<Loader />}>
            <PlanTargetsPage onBack={() => setPage('home')} />
          </Suspense>
        </>
      );
    }

    if (page === 'motivation' && canOpenMotivation) {
      return (
        <Suspense fallback={<Loader />}>
          <MotivationPage
            key={activeDatabase}
            database={activeDatabase}
            onBack={() => setPage('home')}
          />
        </Suspense>
      );
    }

    /**
     * MESSAGES
     */
    if (
      page === 'messages' &&
      activeDatabase === 'olgatorg' &&
      email &&
      canAccess('messages') &&
      backendFeatures.messages
    ) {
      return (
        <>
          <Suspense fallback={<Loader />}>
            <InfoBoardPage
              userEmail={email}
              onBack={() => setPage('home')}
              messagesCenter={messagesCenter}
            />
          </Suspense>
        </>
      );
    }

    /**
     * HOME
     */
    if (!showStoreSelector) {
      return (
        <>
          <Suspense fallback={<Loader />}>
            <HomePage
              onOpenDisplay={() =>
                runProtectedAction(() => {
                  setReportType('display');
                  setShowStoreSelector(true);
                }, 'display-report')
              }
              onOpenBonus={() =>
                runProtectedAction(() => {
                  setReportType('bonus');
                  setShowStoreSelector(true);
                }, 'bonus-report')
              }
              onOpenGallery={() =>
                runProtectedAction(() => setShowGallery(true), 'gallery')
              }
              /**
               * ONE sales page for ALL tenants.
               *
               * No tenant-specific page names here.
               */
              onOpenSales={() =>
                runProtectedAction(() => setPage('sales'), 'sales')
              }
              onOpenDictionaries={() =>
                runProtectedAction(() =>
                  window.dispatchEvent(
                    new CustomEvent('soda:open-section', { detail: 'Довідники' })
                  )
                )
              }
              canOpenDictionaries={canOpenDictionaries}
              onOpenMotivation={() =>
                runProtectedAction(() => setPage('motivation'))
              }
              canOpenMotivation={canOpenMotivation}
              onOpenReceivables={() =>
                runProtectedAction(() => setPage('receivables'))
              }
              onOpenCalendar={canUseLaskaTools ? () => runProtectedAction(() => setPage('calendar')) : undefined}
              canOpenReceivables={canOpenReceivables}
              activeDatabase={activeDatabase}
              onOpenRouteHistory={() =>
                runProtectedAction(
                  () => setPage('route-history'),
                  'route-history'
                )
              }
              onOpenSalesByDays={() =>
                runProtectedAction(() => {
                  setSalesByDaysOrigin('home');
                  setPage('sales-by-days');
                }, 'sales')
              }
              onOpenActiveCustomerBase={() =>
                runProtectedAction(
                  () => setPage('active-customer-base'),
                  'active-customer-base'
                )
              }
              onOpenImplementation={() =>
                runProtectedAction(
                  () => setPage('implementation'),
                  activeDatabase === 'laska' ? undefined : 'implementation'
                )
              }
              onOpenStoreCheck={() =>
                runProtectedAction(() => setPage('store-check'))
              }
              onOpenStoreCheckReview={() =>
                runProtectedAction(() => setPage('store-check-review'))
              }
              onOpenPlanTargets={() =>
                runProtectedAction(
                  () => setPage('plan-targets'),
                  activeDatabase === 'laska' ? undefined : 'plan-targets'
                )
              }
              canOpenPlanTargets={
                activeDatabase === 'laska'
                  ? canUseLaskaTools
                  : canAccess('plan-targets') && backendFeatures.planTargets
              }
              onOpenMessages={() =>
                runProtectedAction(() => setPage('messages'), 'messages')
              }
              unreadMessagesCount={messagesCenter.unreadCount}
              canOpenGallery={canAccess('gallery') && backendFeatures.gallery}
              canOpenLaskaGallery={canOpenLaskaGallery}
              canOpenPhotoReports={canUseLaskaTools}
              onOpenPhotoReports={() =>
                runProtectedAction(() => setPage('photo-reports'))
              }
              onOpenLaskaGallery={() =>
                runProtectedAction(() => setPage('photo-gallery'))
              }
              canOpenSales={canAccess('sales')}
              canOpenSalesByDays={canAccess('sales')}
              canOpenRouteHistory={canAccess('route-history')}
              canOpenActiveCustomerBase={canAccess('active-customer-base')}
              canOpenMessages={
                canAccess('messages') && backendFeatures.messages
              }
              canOpenImplementation={canUseLaskaTools || (activeDatabase === 'olgatorg' && canAccess('implementation'))}
              canOpenBonusReport={canAccess('bonus-report')}
              canOpenDisplayReport={canAccess('display-report')}
              canOpenStoreCheck={backendFeatures.storeCheckCreate}
              canOpenStoreCheckReview={backendFeatures.storeCheckReview}
            />
          </Suspense>
        </>
      );
    }

    /**
     * STORE SELECTOR
     */
    if (!selectedStore) {
      return (
        <>
          <Suspense fallback={<Loader />}>
            <StoreSelector
              source={reportType === 'bonus' ? 'bonus' : 'sales'}
              onSelect={store => setSelectedStore(store)}
              onBack={() => {
                setShowStoreSelector(false);
                setReportType(null);
              }}
            />
          </Suspense>
        </>
      );
    }

    /**
     * REPORT FORMS
     */
    return (
      <>
        <Suspense fallback={<Loader />}>
          {reportType === 'display' ? (
            <ShowcasePromotion
              storeData={selectedStore}
              onBack={() => setSelectedStore(null)}
            />
          ) : (
            <ReportBonusForm
              storeData={selectedStore}
              onBack={() => setSelectedStore(null)}
            />
          )}
        </Suspense>
      </>
    );
  }

  const navigation: NavigationItem[] = [
    { id: 'home', label: 'Головна', symbol: 'home', onClick: resetToHome },
  ];
  if (canUseLaskaTools) {
    navigation.push({
      id: 'calendar',
      label: 'Мій календар',
      symbol: 'days',
      group: 'Мій календар',
      onClick: () => runProtectedAction(() => {
        resetToHome();
        setPage('calendar');
      }),
    });
  }
  if (canUseLaskaTools)
    navigation.push({
      id: 'implementation',
      label: 'Виконання',
      symbol: 'sales',
      onClick: () => runProtectedAction(() => {
        resetToHome();
        setPage('implementation');
      }),
    });
  if (canUseLaskaTools)
    navigation.push({
      id: 'plan-targets',
      group: 'Аналітика',
      label: 'Планування',
      symbol: 'more',
      onClick: () =>
        runProtectedAction(() => {
          resetToHome();
          setPage('plan-targets');
        }),
    });
  if (canOpenLaskaGallery)
    navigation.push({
      id: 'photo-gallery',
      label: 'Галерея',
      symbol: 'more',
      group: 'Фотозвіт',
      onClick: () =>
        runProtectedAction(() => {
          resetToHome();
          setPage('photo-gallery');
        }),
    });
  if (canOpenDictionaries) {
    for (const section of dictionarySections) {
      navigation.push({
        id: `dictionary-${section.id}`,
        label: section.label,
        symbol: 'more',
        group: 'Довідники',
        onClick: () =>
          runProtectedAction(() => {
            resetToHome();
            setDictionarySection(section.id);
            setPage('dictionaries');
          }),
      });
    }
  }
  if (canOpenReceivables)
    navigation.push({
      id: 'receivables',
      label: 'Дебіторка',
      symbol: 'debt',
      onClick: () =>
        runProtectedAction(() => {
          resetToHome();
          setPage('receivables');
        }),
    });
  if (canAccess('sales')) {
    navigation.push({
      id: 'sales',
      label: 'Продажі',
      symbol: 'sales',
      onClick: () =>
        runProtectedAction(() => {
          resetToHome();
          setPage('sales');
        }, 'sales'),
    });
    navigation.push({
      id: 'sales-by-days',
      label: 'Продажі по днях',
      symbol: 'days',
      onClick: () =>
        runProtectedAction(() => {
          resetToHome();
          setSalesByDaysOrigin('home');
          setPage('sales-by-days');
        }, 'sales'),
    });
  }
  if (canUseLaskaTools && canAccess('sales')) navigation.push({
    id: 'abc', label: 'ABC-аналіз', symbol: 'sales', group: 'Аналітика',
    onClick: () => runProtectedAction(() => { resetToHome(); setPage('abc'); }, 'sales'),
  });
  if (canUseLaskaTools) navigation.push({
    id: 'route-sales', label: 'Продажі по маршрутах', symbol: 'sales', group: 'Аналітика',
    onClick: () => runProtectedAction(() => { resetToHome(); setPage('route-sales'); }),
  });
  if (canUseLaskaTools) navigation.push({
    id: 'territory-sales', label: 'Розвиток території', symbol: 'sales', group: 'Аналітика',
    onClick: () => runProtectedAction(() => { resetToHome(); setPage('territory-sales'); }),
  });
  if (canAccess('route-history'))
    navigation.push({
      id: 'route-history',
      label: 'Торгові точки',
      symbol: 'stores',
      onClick: () =>
        runProtectedAction(() => {
          resetToHome();
          setPage('route-history');
        }, 'route-history'),
    });
  if (canOpenMotivation)
    navigation.push({
      id: 'motivation',
      label: 'Контроль мотивації',
      symbol: 'sales',
      onClick: () =>
        runProtectedAction(() => {
          resetToHome();
          setPage('motivation');
        }),
    });
  if (activeDatabase === 'olgatorg') {
    const extraSections: {
      id: AppSection;
      page: typeof page;
      label: string;
      enabled: boolean;
    }[] = [
      {
        id: 'active-customer-base',
        page: 'active-customer-base',
        label: 'Активна клієнтська база',
        enabled: true,
      },
      {
        id: 'implementation',
        page: 'implementation',
        label: 'Виконання плану',
        enabled: true,
      },
      {
        id: 'plan-targets',
        page: 'plan-targets',
        label: 'Планові показники',
        enabled: backendFeatures.planTargets,
      },
      {
        id: 'messages',
        page: 'messages',
        label: 'Повідомлення',
        enabled: backendFeatures.messages,
      },
    ];
    for (const section of extraSections)
      if (section.enabled && canAccess(section.id))
        navigation.push({
          id: section.page,
          label: section.label,
          symbol: 'more',
          onClick: () =>
            runProtectedAction(() => {
              resetToHome();
              setPage(section.page);
            }, section.id),
        });
  }
  // One navigation hierarchy for desktop, tablet and mobile.
  for (const item of navigation) {
    if (item.id === 'receivables') item.group = 'Дебіторка';
    else if (item.id !== 'home' && !(canUseLaskaTools && item.id === 'implementation') && !item.group) item.group = 'Аналітика';
  }
  if (canUseLaskaTools) {
    navigation.push({
      id: 'photo-reports',
      label: 'Додати фотозвіт',
      symbol: 'more',
      group: 'Фотозвіт',
      onClick: () =>
        runProtectedAction(() => {
          resetToHome();
          setPage('photo-reports');
        }),
    });
  }
  if (activeDatabase === 'olgatorg') {
    if (canAccess('gallery') && backendFeatures.gallery)
      navigation.push({
        id: 'gallery',
        label: 'Галерея',
        symbol: 'more',
        group: 'Фотозвіт',
        onClick: () =>
          runProtectedAction(() => {
            resetToHome();
            setShowGallery(true);
          }, 'gallery'),
      });
    if (canAccess('bonus-report'))
      navigation.push({
        id: 'bonus-report',
        label: 'Додати фотозвіт',
        symbol: 'more',
        group: 'Фотозвіт',
        onClick: () =>
          runProtectedAction(() => {
            resetToHome();
            setReportType('bonus');
            setShowStoreSelector(true);
          }, 'bonus-report'),
      });
    if (canAccess('display-report'))
      navigation.push({
        id: 'display-report',
        label: 'Фото акції',
        symbol: 'more',
        group: 'Фотозвіт',
        onClick: () =>
          runProtectedAction(() => {
            resetToHome();
            setReportType('display');
            setShowStoreSelector(true);
          }, 'display-report'),
      });
    if (backendFeatures.storeCheckCreate)
      navigation.push({
        id: 'store-check',
        label: 'Додати StoreCheck',
        symbol: 'more',
        group: 'Фотозвіт',
        onClick: () =>
          runProtectedAction(() => {
            resetToHome();
            setPage('store-check');
          }),
      });
    if (backendFeatures.storeCheckReview)
      navigation.push({
        id: 'store-check-review',
        label: 'Перегляд StoreCheck',
        symbol: 'more',
        group: 'Фотозвіт',
        onClick: () =>
          runProtectedAction(() => {
            resetToHome();
            setPage('store-check-review');
          }),
      });
  }
  return (
    <NavigationProvider
      enabled={!!email}
      hasBack={page !== 'home' || showGallery || showStoreSelector}
      onBack={navigateBack}
    >
      <AppShell
        items={navigation}
        active={
          page === 'dictionaries' ? `dictionary-${dictionarySection}` : page
        }
        tenant={activeDatabase}
        locationUser={email}
        navigationKey={`${page === 'dictionaries' ? dictionarySection : page}:${showGallery}:${showStoreSelector}:${selectedStore?.store ?? ''}`}
        viewTitle={
          showGallery
            ? 'Фотогалерея'
            : showStoreSelector
              ? selectedStore
                ? 'Фотозвіт'
                : 'Вибір торгової точки'
              : undefined
        }
        account={
          <UserMenu
            compact
            email={email}
            roleLabel={userRole ? getRoleLabel(userRole) : undefined}
            departmentLabel={userDepartment ?? undefined}
            activeDatabase={activeDatabase}
            canSwitchDatabase={false}
            onSelectDatabase={async tenantId => {
              if (tenantId !== 'laska') return;
              await queryClient.cancelQueries();
              queryClient.clear();
              resetToHome();
              setActiveDatabase(tenantId);
              localStorage.setItem('activeTenant', tenantId);
            }}
            isOpen={isUserMenuOpen}
            onOpen={() => setIsUserMenuOpen(true)}
            onClose={() => {
              if (!email || activeDatabase) setIsUserMenuOpen(false);
            }}
            onLogin={handleLogin}
            onLogout={handleLogout}
          />
        }
      >
        {renderPage()}
        {logoutPending && (
          <AppDialog
            title="Вийти з SODA?"
            message="Для продовження роботи потрібно буде увійти знову. Незбережені дані форми можуть бути втрачені."
            onClose={() => setLogoutPending(false)}
            onConfirm={() => void performLogout()}
            confirmLabel="Вийти"
            destructive
          />
        )}
        {sessionNotice && (
          <AppDialog
            title="Сесія завершилася"
            message="Увійдіть у SODA повторно, щоб продовжити роботу."
            onClose={() => setSessionNotice(false)}
          />
        )}
      </AppShell>
    </NavigationProvider>
  );
}
