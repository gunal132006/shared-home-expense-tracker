import { useState, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { WifiOff } from 'lucide-react';

export default function OfflineBanner() {
  const queryClient = useQueryClient();
  const [isOffline, setIsOffline] = useState(() => (typeof navigator !== 'undefined' ? !navigator.onLine : false));

  useEffect(() => {
    const handleOffline = () => setIsOffline(true);
    const handleOnline = () => {
      setIsOffline(false);
      // Immediately revalidate financial data after reconnecting
      queryClient.invalidateQueries();
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [queryClient]);

  if (!isOffline) return null;

  return (
    <div
      role="alert"
      className="bg-apple-red text-white text-xs font-bold px-4 py-2.5 flex items-center justify-center gap-2 shadow-sm z-50"
    >
      <WifiOff size={14} aria-hidden="true" />
      <span>You are offline — changes cannot be saved until reconnected.</span>
    </div>
  );
}
