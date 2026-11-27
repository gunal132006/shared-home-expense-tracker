import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { useQueryClient } from '@tanstack/react-query';

const AuthContext = createContext();

const TOKEN_KEY = 'homesplit_auth_token';
const EXP_KEY = 'homesplit_auth_exp';

export function readStoredToken() {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    const exp = Number(localStorage.getItem(EXP_KEY) || 0);
    if (!token || !exp || Date.now() >= exp) {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(EXP_KEY);
      return null;
    }
    return token;
  } catch (_e) {
    return null;
  }
}

// Register request interceptor at module load so even initial mount queries include the Bearer token
axios.interceptors.request.use((config) => {
  const currentToken = readStoredToken();
  if (currentToken) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${currentToken}`;
  }
  return config;
});

export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const [token, setToken] = useState(() => readStoredToken());
  const [isPinModalOpen, setIsPinModalOpen] = useState(false);
  const [pinPromptReason, setPinPromptReason] = useState('');

  const clearSession = useCallback((reopenModal = false) => {
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(EXP_KEY);
    } catch (_e) {
      // Ignore storage errors
    }
    setToken(null);
    queryClient.clear();
    if (reopenModal) {
      setPinPromptReason('Enter Household PIN to unlock HomeSplit.');
      setIsPinModalOpen(true);
    }
  }, [queryClient]);

  const saveSession = useCallback((newToken, expiresAt) => {
    try {
      localStorage.setItem(TOKEN_KEY, newToken);
      localStorage.setItem(EXP_KEY, String(expiresAt));
    } catch (_e) {
      // Ignore storage errors
    }
    setToken(newToken);
    setIsPinModalOpen(false);
    setPinPromptReason('');
    // Immediately refetch all protected queries once unlocked
    queryClient.invalidateQueries();
  }, [queryClient]);

  const openPinModal = useCallback((reason = 'Enter Household PIN to unlock HomeSplit') => {
    setPinPromptReason(reason);
    setIsPinModalOpen(true);
  }, []);

  const closePinModal = useCallback(() => {
    setIsPinModalOpen(false);
    setPinPromptReason('');
  }, []);

  useEffect(() => {
    const resInterceptor = axios.interceptors.response.use(
      (response) => response,
      (error) => {
        const status = error?.response?.status;
        const url = error?.config?.url || '';
        if ((status === 401 || status === 403) && !url.includes('/api/auth/verify')) {
          try {
            localStorage.removeItem(TOKEN_KEY);
            localStorage.removeItem(EXP_KEY);
          } catch (_e) {
            // Ignore storage errors
          }
          setToken(null);
          setPinPromptReason(error?.response?.data?.error || 'Enter Household PIN to unlock HomeSplit.');
          setIsPinModalOpen(true);
        }
        return Promise.reject(error);
      }
    );

    return () => {
      axios.interceptors.response.eject(resInterceptor);
    };
  }, []);

  return (
    <AuthContext.Provider
      value={{
        token,
        isUnlocked: Boolean(token),
        isPinModalOpen,
        pinPromptReason,
        openPinModal,
        closePinModal,
        saveSession,
        lockSession: () => clearSession(true),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
