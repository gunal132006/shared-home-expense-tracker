import { useState, useEffect, useRef, useCallback } from 'react';
import axios from 'axios';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2, AlertCircle, RefreshCw, X } from 'lucide-react';

const COLD_START_THRESHOLD_MS = 3000;
const WAKE_TIMEOUT_MS = 65000;
const PROBE_DELAYS_MS = [3000, 6000, 10000, 15000, 20000];
const PROBE_REQUEST_TIMEOUT_MS = 10000;

export default function ServerWakeBanner() {
  const queryClient = useQueryClient();
  // 'idle' | 'waking' | 'timeout'
  const [wakeState, setWakeState] = useState('idle');
  const [progress, setProgress] = useState(12);

  const wakeStateRef = useRef('idle');
  const pendingCountRef = useRef(0);
  const slowTimerRef = useRef(null);
  const timeoutTimerRef = useRef(null);
  const probeTimerRef = useRef(null);
  const probeAttemptRef = useRef(0);
  const isMountedRef = useRef(true);

  const setBannerState = useCallback((nextState) => {
    wakeStateRef.current = nextState;
    setWakeState(nextState);
    if (nextState === 'idle') {
      setProgress(12);
    }
  }, []);

  const clearAllTimers = useCallback(() => {
    if (slowTimerRef.current) {
      clearTimeout(slowTimerRef.current);
      slowTimerRef.current = null;
    }
    if (timeoutTimerRef.current) {
      clearTimeout(timeoutTimerRef.current);
      timeoutTimerRef.current = null;
    }
    if (probeTimerRef.current) {
      clearTimeout(probeTimerRef.current);
      probeTimerRef.current = null;
    }
    probeAttemptRef.current = 0;
  }, []);

  const hideBanner = useCallback(() => {
    clearAllTimers();
    setBannerState('idle');
  }, [clearAllTimers, setBannerState]);

  const scheduleNextProbe = useCallback(() => {
    const runProbe = () => {
      if (!isMountedRef.current || wakeStateRef.current !== 'waking') return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;

      const attemptIndex = probeAttemptRef.current;
      if (attemptIndex >= PROBE_DELAYS_MS.length) {
        return;
      }

      const delay = PROBE_DELAYS_MS[attemptIndex];
      probeAttemptRef.current += 1;

      probeTimerRef.current = setTimeout(async () => {
        if (!isMountedRef.current || wakeStateRef.current !== 'waking') return;
        if (typeof navigator !== 'undefined' && !navigator.onLine) return;

        try {
          await axios.get('/api/health', {
            timeout: PROBE_REQUEST_TIMEOUT_MS,
            _isWakeProbe: true,
          });
          if (!isMountedRef.current) return;
          hideBanner();
          queryClient.invalidateQueries();
        } catch (err) {
          if (!isMountedRef.current || wakeStateRef.current !== 'waking') return;
          const status = err?.response?.status;
          if (status && status >= 400 && status < 500) {
            hideBanner();
            return;
          }
          runProbe();
        }
      }, delay);
    };

    runProbe();
  }, [hideBanner, queryClient]);

  const enterWakingState = useCallback(() => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (wakeStateRef.current === 'waking') return;

    if (slowTimerRef.current) {
      clearTimeout(slowTimerRef.current);
      slowTimerRef.current = null;
    }
    if (timeoutTimerRef.current) {
      clearTimeout(timeoutTimerRef.current);
      timeoutTimerRef.current = null;
    }
    if (probeTimerRef.current) {
      clearTimeout(probeTimerRef.current);
      probeTimerRef.current = null;
    }

    probeAttemptRef.current = 0;
    setProgress(12);
    setBannerState('waking');

    timeoutTimerRef.current = setTimeout(() => {
      if (!isMountedRef.current || wakeStateRef.current !== 'waking') return;
      clearAllTimers();
      setBannerState('timeout');
    }, WAKE_TIMEOUT_MS);

    scheduleNextProbe();
  }, [clearAllTimers, scheduleNextProbe, setBannerState]);

  const handleManualRetry = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    enterWakingState();
    try {
      await axios.get('/api/health', {
        timeout: PROBE_REQUEST_TIMEOUT_MS,
        _isWakeProbe: true,
      });
      if (!isMountedRef.current) return;
      hideBanner();
      queryClient.invalidateQueries();
    } catch (err) {
      if (!isMountedRef.current) return;
      const status = err?.response?.status;
      if (status && status >= 400 && status < 500) {
        hideBanner();
      }
    }
  }, [enterWakingState, hideBanner, queryClient]);

  useEffect(() => {
    isMountedRef.current = true;

    const startSlowTimerIfNeeded = () => {
      if (
        slowTimerRef.current ||
        wakeStateRef.current !== 'idle' ||
        (typeof navigator !== 'undefined' && !navigator.onLine)
      ) {
        return;
      }
      slowTimerRef.current = setTimeout(() => {
        if (
          pendingCountRef.current > 0 &&
          wakeStateRef.current === 'idle' &&
          (typeof navigator === 'undefined' || navigator.onLine)
        ) {
          enterWakingState();
        }
      }, COLD_START_THRESHOLD_MS);
    };

    const handleRequestSettled = () => {
      pendingCountRef.current = Math.max(0, pendingCountRef.current - 1);
      if (pendingCountRef.current === 0 && slowTimerRef.current) {
        clearTimeout(slowTimerRef.current);
        slowTimerRef.current = null;
      }
    };

    const reqInterceptor = axios.interceptors.request.use((config) => {
      if (config?._isWakeProbe) return config;
      const url = config?.url || '';
      if (url.includes('/api/')) {
        pendingCountRef.current += 1;
        startSlowTimerIfNeeded();
      }
      return config;
    });

    const resInterceptor = axios.interceptors.response.use(
      (response) => {
        if (response?.config?._isWakeProbe) return response;
        const url = response?.config?.url || '';
        if (url.includes('/api/')) {
          handleRequestSettled();
          hideBanner();
        }
        return response;
      },
      (error) => {
        if (error?.config?._isWakeProbe) return Promise.reject(error);
        const url = error?.config?.url || '';
        if (url.includes('/api/')) {
          handleRequestSettled();
          if (axios.isCancel(error) || error?.code === 'ERR_CANCELED') {
            return Promise.reject(error);
          }

          const status = error?.response?.status;
          const isOnline = typeof navigator === 'undefined' || navigator.onLine;

          // Any 4xx (e.g., 400, 401, 403, 404) means Express responded -> server is awake
          if (status && status >= 400 && status < 500) {
            hideBanner();
          } else if (
            isOnline &&
            wakeStateRef.current === 'idle' &&
            (!error?.response || status === 502 || status === 503 || status === 504)
          ) {
            enterWakingState();
          }
        }
        return Promise.reject(error);
      }
    );

    const handleOffline = () => {
      pendingCountRef.current = 0;
      hideBanner();
    };

    window.addEventListener('offline', handleOffline);

    return () => {
      isMountedRef.current = false;
      clearAllTimers();
      axios.interceptors.request.eject(reqInterceptor);
      axios.interceptors.response.eject(resInterceptor);
      window.removeEventListener('offline', handleOffline);
    };
  }, [clearAllTimers, enterWakingState, hideBanner]);

  useEffect(() => {
    if (wakeState !== 'waking') return;

    const interval = setInterval(() => {
      setProgress((prev) => {
        if (prev >= 92) return 92;
        const step = prev < 50 ? 3.5 : prev < 75 ? 1.5 : 0.6;
        return Math.min(92, prev + step);
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [wakeState]);

  if (wakeState === 'idle') return null;

  if (wakeState === 'timeout') {
    return (
      <div
        role="alert"
        aria-live="assertive"
        className="bg-amber-600 text-white text-xs font-semibold px-4 py-2.5 shadow-sm z-50 relative"
      >
        <div className="flex items-center justify-between gap-2 max-w-2xl mx-auto">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle size={14} className="shrink-0" aria-hidden="true" />
            <span className="truncate sm:whitespace-normal">
              Server is taking longer than usual.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleManualRetry}
              className="inline-flex items-center gap-1 bg-white/20 hover:bg-white/30 active:bg-white/35 text-white px-2.5 py-1 rounded-full font-bold transition-colors cursor-pointer"
            >
              <RefreshCw size={12} aria-hidden="true" />
              <span>Retry now</span>
            </button>
            <button
              type="button"
              onClick={hideBanner}
              aria-label="Dismiss server warning"
              className="p-1 rounded-full hover:bg-white/20 transition-colors cursor-pointer"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    );
  }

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
