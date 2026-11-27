import { useLocation } from 'react-router-dom';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { RefreshCw, X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

export default function SwUpdatePrompt() {
  const location = useLocation();
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (registration) {
        // Check for SW updates periodically (every 30 minutes) without aggressive polling
        setInterval(() => {
          registration.update().catch(() => {});
        }, 30 * 60 * 1000);
      }
    },
  });

  // Never interrupt an active Add Expense form
  if (!needRefresh || location.pathname === '/add') return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, height: 0 }}
        animate={{ opacity: 1, height: 'auto' }}
        exit={{ opacity: 0, height: 0 }}
        role="status"
        aria-live="polite"
        className="w-full px-4 pt-[calc(env(safe-area-inset-top,0px)+0.5rem)] pb-1 z-40"
      >
        <div className="max-w-lg mx-auto bg-[#1D1D1F] dark:bg-white text-white dark:text-[#1D1D1F] rounded-2xl px-4 py-2.5 shadow-apple-lg border border-white/15 dark:border-black/10 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold tracking-tight">Update available</p>
            <p className="text-[11px] opacity-80 truncate">Reload to get the latest HomeSplit.</p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => updateServiceWorker(true)}
              className="bg-apple-blue text-white text-xs font-bold px-3.5 min-h-[36px] rounded-full flex items-center gap-1.5 active:scale-95 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue"
            >
              <RefreshCw size={13} aria-hidden="true" />
              <span>Update</span>
            </button>
            <button
              type="button"
              aria-label="Dismiss update notification"
              onClick={() => setNeedRefresh(false)}
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full opacity-70 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
