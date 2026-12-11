import { useEffect, useRef, useState, Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route, Link, useLocation, useNavigate } from 'react-router-dom';
import { Analytics } from '@vercel/analytics/react';
import { Home, Plus, List, ArrowLeftRight, Settings, RefreshCw } from 'lucide-react';
import { Toaster } from 'react-hot-toast';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'framer-motion';
import { MemberProvider, useMember } from './context/MemberContext';
import { MonthProvider } from './context/MonthContext';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider } from './context/AuthContext';
import PinModal from './components/PinModal';
import SwUpdatePrompt from './components/SwUpdatePrompt';
import OfflineBanner from './components/OfflineBanner';
import ServerWakeBanner from './components/ServerWakeBanner';
import ErrorBoundary from './components/ErrorBoundary';
import { checkAndRecoverSubscription } from './utils/push';
import { triggerHaptic } from './utils/haptics';
import DashboardSkeleton from './components/DashboardSkeleton';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const AddExpense = lazy(() => import('./pages/AddExpense'));
const ExpenseHistory = lazy(() => import('./pages/ExpenseHistory'));
const Settlement = lazy(() => import('./pages/Settlement'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const MonthlyAnalytics = lazy(() => import('./pages/MonthlyAnalytics'));
const ManageMembers = lazy(() => import('./pages/ManageMembers'));
const NotFound = lazy(() => import('./pages/NotFound'));

// Configure robust focus listener across mobile browsers, WebViews, and Android TWA
focusManager.setEventListener((handleFocus) => {
  if (typeof window !== 'undefined' && window.addEventListener) {
    const listener = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'hidden') {
        handleFocus(true);
      }
    };
    window.addEventListener('visibilitychange', listener, false);
    document.addEventListener('visibilitychange', listener, false);
    window.addEventListener('focus', listener, false);
    window.addEventListener('pageshow', listener, false);
    return () => {
      window.removeEventListener('visibilitychange', listener);
      document.removeEventListener('visibilitychange', listener);
      window.removeEventListener('focus', listener);
      window.removeEventListener('pageshow', listener);
    };
  }
});

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 10, // 10s fresh window avoids redundant refetches during rapid page switches
      gcTime: 1000 * 60 * 30, // 30 minutes garbage collection retention for instant transitions
      refetchOnWindowFocus: 'always', // Revalidate whenever app becomes active/focused
      refetchOnReconnect: 'always', // Revalidate as soon as network returns
      retry: (failureCount, error) => {
        const status = error?.response?.status;
        if (status && status >= 400 && status < 500) return false;
        return failureCount < 2;
      },
      retryDelay: (attemptIndex) => Math.min(3000 * (attemptIndex + 1), 8000),
    },
  },
});

function CrossDeviceSync() {
  useEffect(() => {
    const invalidateAllFinancialQueries = () => {
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      queryClient.invalidateQueries({ queryKey: ['settlement'] });
      queryClient.invalidateQueries({ queryKey: ['monthly-analytics'] });
      queryClient.invalidateQueries({ queryKey: ['members'] });
      queryClient.invalidateQueries({ queryKey: ['settings'] });
    };

    // 1. Service Worker push / notification-click broadcast
    let swHandler;
    if ('serviceWorker' in navigator) {
      swHandler = (event) => {
        if (event.data && (event.data.type === 'REFRESH_EXPENSES' || event.data.type === 'REFRESH_MEMBERS')) {
          invalidateAllFinancialQueries();
        }
      };
      navigator.serviceWorker.addEventListener('message', swHandler);
    }

    // 2. BroadcastChannel for same-device cross-tab / cross-window instant sync
    let bc;
    try {
      if ('BroadcastChannel' in window) {
        bc = new BroadcastChannel('homesplit_sync');
        bc.onmessage = (event) => {
          if (event.data && (event.data.type === 'EXPENSE_MUTATED' || event.data.type === 'MEMBERS_MUTATED')) {
            invalidateAllFinancialQueries();
          }
        };
      }
    } catch {
      // Ignore if unsupported
    }

    return () => {
      if (swHandler && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', swHandler);
      }
      if (bc) {
        bc.close();
      }
    };
  }, []);

  return null;
}

function PushRecovery() {
  const { activeMember } = useMember();
  useEffect(() => {
    if (!activeMember) return;
    
    const runRecovery = () => {
      checkAndRecoverSubscription(activeMember).catch(console.error);
    };

    if ('requestIdleCallback' in window) {
      const handle = window.requestIdleCallback(runRecovery, { timeout: 4000 });
      return () => window.cancelIdleCallback(handle);
    } else {
      const timer = setTimeout(runRecovery, 2000);
      return () => clearTimeout(timer);
    }
  }, [activeMember]);
  return null;
}

function TopMemberSelector() {
  const location = useLocation();
  const { activeMember, setActiveMember, MEMBERS } = useMember();
  
  // Hide member selector on Add Expense, Settings, and 404 screens
  if (['/add', '/settings', '/settings/members'].includes(location.pathname)) return null;

  return (
    <div className="pt-[calc(env(safe-area-inset-top,0px)+1rem)] md:pt-6 pb-3 px-2 bg-apple-bg/85 backdrop-blur-md sticky top-0 z-40 border-b border-apple-border/50">
      <div className="relative">
        <div
          className="flex overflow-x-auto hide-scrollbar gap-2.5 px-3 pr-8 snap-x pb-1 md:justify-center"
          role="tablist"
          aria-label="Select household member"
        >
          {MEMBERS.map(member => {
            const isActive = activeMember === member;
            return (
              <motion.button
                whileTap={{ scale: 0.95 }}
                key={member}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  triggerHaptic('light');
                  setActiveMember(member);
                }}
                className={`snap-center shrink-0 min-h-[44px] rounded-full px-5 py-2.5 font-bold text-sm transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue ${
                  isActive 
                    ? 'bg-apple-text text-apple-card shadow-apple-lg' 
                    : 'bg-apple-card text-apple-textMuted hover:bg-apple-card/80 border border-apple-border/50'
                }`}
              >
                {member}
              </motion.button>
            );
          })}
        </div>
        <div className="pointer-events-none absolute top-0 right-0 bottom-1 w-8 bg-gradient-to-l from-apple-bg to-transparent md:hidden" aria-hidden="true" />
      </div>
    </div>
  );
}

function BottomNav() {
  const location = useLocation();
  if (location.pathname === '/add') return null;
  
  const navItems = [
    { path: '/', icon: Home, label: 'Home' },
    { path: '/history', icon: List, label: 'History' },
    { path: '/add', icon: Plus, label: 'Add Expense', primary: true },
    { path: '/settlement', icon: ArrowLeftRight, label: 'Settle' },
    { path: '/settings', icon: Settings, label: 'Settings' },
  ];

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed bottom-0 left-0 right-0 z-50 px-4 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] pt-6 bg-gradient-to-t from-apple-bg via-apple-bg/90 to-transparent pointer-events-none"
    >
      <div className="max-w-md mx-auto pointer-events-auto">
        <div className="glass-nav rounded-full shadow-apple-xl px-2 py-2 flex justify-between items-center relative">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = location.pathname === item.path;
            
            if (item.primary) {
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  aria-label="Add Expense"
                  className="relative z-10 -top-6 min-w-[56px] min-h-[56px] flex items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue"
                  onClick={() => triggerHaptic('medium')}
                >
                  <motion.div 
                    whileTap={{ scale: 0.9 }}
                    className="bg-apple-blue text-white rounded-full p-4 shadow-apple-glow transition-colors duration-200"
                  >
                    <Icon size={28} strokeWidth={2.5} aria-hidden="true" />
                  </motion.div>
                </Link>
              );
            }

            return (
              <Link 
                key={item.path} 
                to={item.path} 
                aria-label={item.label}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => { if(!isActive) triggerHaptic('light'); }}
                className="flex flex-col items-center justify-center min-w-[56px] min-h-[48px] px-2 rounded-full relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue"
              >
                <motion.div whileTap={{ scale: 0.85 }} className="flex flex-col items-center justify-center w-full h-full">
                  <Icon 
                    size={22} 
                    aria-hidden="true"
                    className={`transition-colors duration-200 ${isActive ? 'text-apple-blue stroke-[2.5px]' : 'text-apple-textMuted stroke-2'}`}
                  />
                  <span className={`text-[10px] font-semibold mt-1 transition-colors duration-200 ${isActive ? 'text-apple-blue' : 'text-apple-textMuted'}`}>
                    {item.label}
                  </span>
                </motion.div>
              </Link>
            );
          })}
        </div>
      </div>
    </nav>
  );
}

function ScrollToTop({ scrollContainerRef }) {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    if (scrollContainerRef?.current) {
      scrollContainerRef.current.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
  }, [pathname, scrollContainerRef]);
  return null;
}

function AnimatedRoutes() {
  const location = useLocation();
  const navigate = useNavigate();

  return (
    <ErrorBoundary resetKey={location.pathname} onGoHome={() => navigate('/')}>
      <AnimatePresence mode="wait" initial={false}>
        <Routes location={location} key={location.pathname}>
          <Route path="/" element={<PageWrapper><Dashboard /></PageWrapper>} />
          <Route path="/add" element={<PageWrapper isModal><AddExpense /></PageWrapper>} />
          <Route path="/history" element={<PageWrapper><ExpenseHistory /></PageWrapper>} />
          <Route path="/settlement" element={<PageWrapper><Settlement /></PageWrapper>} />
          <Route path="/analytics" element={<PageWrapper><MonthlyAnalytics /></PageWrapper>} />
          <Route path="/insights" element={<PageWrapper><MonthlyAnalytics /></PageWrapper>} />
          <Route path="/settings" element={<PageWrapper><SettingsPage /></PageWrapper>} />
          <Route path="/settings/members" element={<PageWrapper><ManageMembers /></PageWrapper>} />
          <Route path="*" element={<PageWrapper><NotFound /></PageWrapper>} />
        </Routes>
      </AnimatePresence>
    </ErrorBoundary>
  );
}

function PageWrapper({ children, isModal }) {
  return (
    <motion.div
      initial={isModal ? { opacity: 0, y: '100%' } : { opacity: 0, scale: 0.99 }}
      animate={isModal ? { opacity: 1, y: 0 } : { opacity: 1, scale: 1 }}
      exit={isModal ? { opacity: 0, y: '100%' } : { opacity: 0, scale: 0.99 }}
      transition={{ type: "spring", stiffness: 320, damping: 32 }}
      className="h-full w-full"
    >
      {children}
    </motion.div>
  );
}

function AppShell({ scrollContainerRef }) {
  const location = useLocation();
  const [pullDistance, setPullDistance] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const touchStartYRef = useRef(null);
  const isPullingRef = useRef(false);

  const canPullToRefresh = () => {
    if (location.pathname === '/add' || isRefreshing) return false;
    if (typeof document !== 'undefined' && document.querySelector('[role="dialog"]')) return false;
    const windowAtTop = typeof window === 'undefined' || window.scrollY <= 0;
    const containerAtTop = !scrollContainerRef.current || scrollContainerRef.current.scrollTop <= 0;
    return windowAtTop && containerAtTop;
  };

  const handleTouchStart = (e) => {
    if (!e.touches || e.touches.length !== 1 || !canPullToRefresh()) {
      touchStartYRef.current = null;
      isPullingRef.current = false;
      return;
    }
    touchStartYRef.current = e.touches[0].clientY;
    isPullingRef.current = true;
  };

  const handleTouchMove = (e) => {
    if (!isPullingRef.current || touchStartYRef.current === null || !e.touches || e.touches.length !== 1) return;
    if (!canPullToRefresh()) {
      isPullingRef.current = false;
      setPullDistance(0);
      return;
    }
    const deltaY = e.touches[0].clientY - touchStartYRef.current;
    if (deltaY > 0) {
      setPullDistance(Math.min(84, deltaY * 0.45));
    } else {
      isPullingRef.current = false;
      setPullDistance(0);
    }
  };

  const handleTouchEnd = async () => {
    if (!isPullingRef.current) return;
    isPullingRef.current = false;
    touchStartYRef.current = null;

    if (pullDistance >= 56 && canPullToRefresh()) {
      setIsRefreshing(true);
      setPullDistance(48);
      triggerHaptic('light');
      try {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['expenses'] }),
          queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
          queryClient.invalidateQueries({ queryKey: ['settlement'] }),
          queryClient.invalidateQueries({ queryKey: ['monthly-analytics'] }),
          queryClient.invalidateQueries({ queryKey: ['settled-months'] }),
        ]);
      } finally {
        setTimeout(() => {
          setIsRefreshing(false);
          setPullDistance(0);
        }, 350);
      }
    } else {
      setPullDistance(0);
    }
  };

  const showIndicator = pullDistance > 10 || isRefreshing;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.35 }}
      className="min-h-[100dvh] w-full max-w-md md:max-w-3xl lg:max-w-5xl mx-auto bg-apple-bg relative selection:bg-apple-blue/20 flex flex-col md:shadow-2xl overflow-x-hidden transition-colors duration-300"
    >
      <Toaster position="top-center" toastOptions={{ 
        className: '!bg-[#1D1D1F] dark:!bg-white dark:!text-[#1D1D1F] !text-white !rounded-full !px-6 !py-3 font-semibold text-sm backdrop-blur-md border border-white/10 dark:border-black/10 shadow-apple-lg',
        duration: 3000
      }} />
      <PinModal />
      <SwUpdatePrompt />
      <OfflineBanner />
      <ServerWakeBanner />
      <TopMemberSelector />
      <main
        ref={scrollContainerRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        className="flex-1 overflow-y-auto pb-36 relative"
      >
        {showIndicator && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center justify-center overflow-hidden transition-all duration-150"
            style={{ height: `${Math.max(36, pullDistance)}px` }}
          >
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-apple-card border border-apple-border/60 shadow-sm text-xs font-bold text-apple-textMuted">
              <RefreshCw
                size={13}
                className={`text-apple-blue ${isRefreshing ? 'animate-spin' : ''}`}
                style={!isRefreshing ? { transform: `rotate(${Math.round(pullDistance * 4)}deg)` } : undefined}
                aria-hidden="true"
              />
              <span>
                {isRefreshing
                  ? 'Refreshing...'
                  : pullDistance >= 56
                    ? 'Release to refresh'
                    : 'Pull to refresh'}
              </span>
            </div>
          </div>
        )}
        <Suspense fallback={<DashboardSkeleton />}>
          <AnimatedRoutes />
        </Suspense>
      </main>
      <BottomNav />
    </motion.div>
  );
}

function App() {
  const scrollContainerRef = useRef(null);

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <AuthProvider>
            <MemberProvider>
              <PushRecovery />
              <CrossDeviceSync />
              <MonthProvider>
                <Router>
                  <ScrollToTop scrollContainerRef={scrollContainerRef} />
                  <AppShell scrollContainerRef={scrollContainerRef} />
                  <Analytics />
                </Router>
              </MonthProvider>
            </MemberProvider>
          </AuthProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default App;
