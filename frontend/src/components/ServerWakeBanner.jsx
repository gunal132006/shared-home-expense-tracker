import { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import { Loader2 } from 'lucide-react';

const COLD_START_THRESHOLD_MS = 3000;

export default function ServerWakeBanner() {
  const [isWakingUp, setIsWakingUp] = useState(false);
  const [progress, setProgress] = useState(12);
  const pendingCountRef = useRef(0);
  const slowTimerRef = useRef(null);

  useEffect(() => {
    const clearSlowTimer = () => {
      if (slowTimerRef.current) {
        clearTimeout(slowTimerRef.current);
        slowTimerRef.current = null;
      }
    };

    const startSlowTimerIfNeeded = () => {
      if (slowTimerRef.current || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        return;
      }
      slowTimerRef.current = setTimeout(() => {
        if (pendingCountRef.current > 0 && (typeof navigator === 'undefined' || navigator.onLine)) {
          setIsWakingUp(true);
        }
      }, COLD_START_THRESHOLD_MS);
    };

    const handleRequestSettled = () => {
      pendingCountRef.current = Math.max(0, pendingCountRef.current - 1);
      if (pendingCountRef.current === 0) {
        clearSlowTimer();
      }
    };

    const hideWakeBanner = () => {
      setIsWakingUp(false);
      setProgress(12);
    };

    const reqInterceptor = axios.interceptors.request.use((config) => {
      const url = config?.url || '';
      if (url.includes('/api/')) {
        pendingCountRef.current += 1;
        startSlowTimerIfNeeded();
      }
      return config;
    });

    const resInterceptor = axios.interceptors.response.use(
      (response) => {
        const url = response?.config?.url || '';
        if (url.includes('/api/')) {
          handleRequestSettled();
          hideWakeBanner();
        }
        return response;
      },
      (error) => {
        const url = error?.config?.url || '';
        if (url.includes('/api/')) {
          handleRequestSettled();
          const status = error?.response?.status;
          const isOnline = typeof navigator === 'undefined' || navigator.onLine;
          // Express responded with an application HTTP status (e.g., 400/401/403/404) -> server is awake
          if (status && status < 500) {
            hideWakeBanner();
          } else if (isOnline && (!error?.response || status === 502 || status === 503 || status === 504)) {
            // Transient gateway/network error while online indicates cold start
            setIsWakingUp(true);
          }
        }
        return Promise.reject(error);
      }
    );

    const handleOffline = () => {
      clearSlowTimer();
      hideWakeBanner();
    };

    window.addEventListener('offline', handleOffline);

    return () => {
      clearSlowTimer();
      axios.interceptors.request.eject(reqInterceptor);
      axios.interceptors.response.eject(resInterceptor);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!isWakingUp) return;

    const interval = setInterval(() => {
      setProgress((prev) => {
        if (prev >= 90) return 90;
        const step = prev < 50 ? 4 : prev < 75 ? 2 : 0.8;
        return Math.min(90, prev + step);
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [isWakingUp]);

  if (!isWakingUp) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="bg-apple-blue text-white text-xs font-semibold px-4 py-2.5 shadow-sm z-50 relative overflow-hidden"
    >
      <div className="flex items-center justify-center gap-2 max-w-2xl mx-auto">
        <Loader2 size={14} className="animate-spin shrink-0" aria-hidden="true" />
        <span className="text-center">
          Waking up household server… this usually takes ~30 seconds
        </span>
      </div>
      <div
        className="absolute bottom-0 left-0 h-0.5 bg-white/80 transition-all duration-700 ease-out"
        style={{ width: `${progress}%` }}
        aria-hidden="true"
      />
    </div>
  );
}
