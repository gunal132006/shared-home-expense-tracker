import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Home, Users, Moon, Info, ChevronRight, Bell, Lock, Unlock, X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useTheme } from '../context/ThemeContext';
import { useMember } from '../context/MemberContext';
import { useAuth } from '../context/AuthContext';

import { isPushSupported, unsubscribePush, urlBase64ToUint8Array } from '../utils/push';
import { triggerHaptic } from '../utils/haptics';

export default function SettingsPage() {
  const [rentDraft, setRentDraft] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isRentModalOpen, setIsRentModalOpen] = useState(false);
  const [isAboutModalOpen, setIsAboutModalOpen] = useState(false);
  const { isDarkMode, setIsDarkMode } = useTheme();
  const { activeMember } = useMember();
  const { isUnlocked, openPinModal, lockSession } = useAuth();
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);

  const { data: settings } = useQuery({
    queryKey: ['settings'],
    queryFn: async () => {
      const res = await axios.get('/api/settings');
      return res.data;
    }
  });

  const currentRent = settings?.monthly_rent ?? 17380;

  useEffect(() => {
    const checkPushState = async () => {
      if (isPushSupported()) {
        try {
          const registration = await navigator.serviceWorker.ready;
          const subscription = await registration.pushManager.getSubscription();
          setNotificationsEnabled(!!subscription);
        } catch {
          // Ignore push check errors on unsupported environments
        }
      }
    };
    checkPushState();
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (isRentModalOpen && !isSaving) setIsRentModalOpen(false);
        if (isAboutModalOpen) setIsAboutModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isRentModalOpen, isAboutModalOpen, isSaving]);

  const queryClient = useQueryClient();

  const openRentModal = () => {
    triggerHaptic('light');
    setRentDraft(String(currentRent));
    setIsRentModalOpen(true);
  };

  const handleSaveRent = async (e) => {
    e.preventDefault();
    const parsed = Number(rentDraft);
    if (rentDraft.trim() === '' || !Number.isFinite(parsed) || parsed < 0 || parsed > 10000000) {
      triggerHaptic('error');
      toast.error('Please enter a valid rent amount (0 or greater).');
      return;
    }

    setIsSaving(true);
    try {
      await axios.put('/api/settings', { monthly_rent: parsed });
      toast.success('Rent updated successfully');
      triggerHaptic('success');
      queryClient.invalidateQueries({ queryKey: ['settings'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['settlement'] });
      queryClient.invalidateQueries({ queryKey: ['monthly-analytics'] });

      try {
        if ('BroadcastChannel' in window) {
          const bc = new BroadcastChannel('homesplit_sync');
          bc.postMessage({ type: 'EXPENSE_MUTATED' });
          bc.close();
        }
      } catch {
        // Ignore BroadcastChannel errors
      }

      setIsRentModalOpen(false);
    } catch {
      triggerHaptic('error');
      toast.error('Failed to update rent');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleNotifications = async () => {
    if (!isPushSupported()) {
      triggerHaptic('error');
      toast.error('Push notifications are not supported on this browser.');
      return;
    }

    if (!isUnlocked) {
      openPinModal('Enter Household PIN to manage notifications');
      return;
    }

    try {
      if (notificationsEnabled) {
        await unsubscribePush(activeMember);
        setNotificationsEnabled(false);
        triggerHaptic('light');
        toast.success('Notifications disabled');
      } else {
        if (Notification.permission === 'denied') {
          triggerHaptic('error');
          toast.error('Notifications are blocked in your browser settings.');
          return;
        }

        const permission = await Notification.requestPermission();
        if (permission === 'granted') {
          const registration = await navigator.serviceWorker.ready;
          let publicVapidKey = import.meta.env.VITE_VAPID_PUBLIC_KEY;
          if (!publicVapidKey) {
            const { data } = await axios.get('/api/notifications/vapidPublicKey');
            publicVapidKey = data?.publicKey;
          }
          
          if (!publicVapidKey) {
            triggerHaptic('error');
            toast.error('Push notifications are not configured on the server.');
            return;
          }

          const subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(publicVapidKey)
          });

          await axios.post('/api/notifications/subscribe', {
            subscription: subscription.toJSON ? subscription.toJSON() : subscription,
            member_name: activeMember
          });

          setNotificationsEnabled(true);
          triggerHaptic('success');
          toast.success('Notifications enabled!');
        } else {
          triggerHaptic('error');
          toast.error('Notification permission denied.');
        }
      }
    } catch (error) {
      triggerHaptic('error');
      toast.error(error?.response?.data?.error || 'Failed to toggle notifications.');
    }
  };

  return (
    <div className="px-5 md:px-8 pt-8 md:pt-10 pb-20 max-w-2xl mx-auto">
      <h1 className="text-3xl font-black text-apple-text tracking-tight mb-8">Settings</h1>

      <div className="space-y-8">
        <div>
          <h2 className="text-xs font-bold text-apple-textMuted uppercase tracking-widest mb-3 ml-4">House Settings</h2>
          <div className="bg-apple-card rounded-[2rem] shadow-apple overflow-hidden transition-colors duration-300">
            <button
              type="button"
              onClick={openRentModal}
              aria-label={`Edit monthly rent, currently ₹${Number(currentRent).toLocaleString('en-IN')}`}
              className="w-full p-4 pl-5 min-h-[64px] flex justify-between items-center active:bg-apple-bg/50 transition-colors text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-apple-blue"
            >
              <div className="flex items-center gap-4">
                <div className="bg-apple-blue rounded-xl p-2.5 shadow-sm">
                  <Home size={20} className="text-white" strokeWidth={2.5} aria-hidden="true" />
                </div>
                <span className="font-bold text-apple-text text-lg tracking-tight">Monthly Rent</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-apple-textMuted text-lg">₹{Number(currentRent).toLocaleString('en-IN')}</span>
                <ChevronRight size={20} className="text-apple-textMuted/60" aria-hidden="true" />
              </div>
            </button>
          </div>
        </div>

        <div>
          <h2 className="text-xs font-bold text-apple-textMuted uppercase tracking-widest mb-3 ml-4">App Preferences</h2>
          <div className="bg-apple-card rounded-[2rem] shadow-apple overflow-hidden transition-colors duration-300">
            
            <button
              type="button"
              role="switch"
              aria-checked={isDarkMode}
              aria-label="Toggle Dark Mode"
              onClick={() => {
                triggerHaptic('light');
                setIsDarkMode(!isDarkMode);
              }}
              className="w-full p-4 pl-5 min-h-[64px] flex justify-between items-center border-b border-apple-border/50 active:bg-apple-bg/50 transition-colors cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-apple-blue"
            >
              <div className="flex items-center gap-4">
                <div className="bg-[#1D1D1F] dark:bg-white rounded-xl p-2.5 shadow-sm transition-colors">
                  <Moon size={20} className="text-white dark:text-[#1D1D1F] transition-colors" strokeWidth={2.5} aria-hidden="true" />
                </div>
                <span className="font-bold text-apple-text text-lg tracking-tight">Dark Mode</span>
              </div>
              <div className={`w-14 h-8 rounded-full flex items-center p-1 transition-colors duration-300 relative ${isDarkMode ? 'bg-apple-green' : 'bg-apple-border'}`}>
                <div className={`w-6 h-6 bg-white rounded-full shadow-sm transition-transform duration-300 absolute ${isDarkMode ? 'translate-x-6' : 'translate-x-0'}`}></div>
              </div>
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={notificationsEnabled}
              aria-label="Toggle Push Notifications"
              onClick={handleToggleNotifications}
              className="w-full p-4 pl-5 min-h-[64px] flex justify-between items-center border-b border-apple-border/50 transition-colors cursor-pointer active:bg-apple-bg/50 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-apple-blue"
            >
              <div className="flex items-center gap-4">
                <div className="bg-[#FF9500] rounded-xl p-2.5 shadow-sm transition-colors">
                  <Bell size={20} className="text-white transition-colors" strokeWidth={2.5} aria-hidden="true" />
                </div>
                <span className="font-bold text-apple-text text-lg tracking-tight">Notifications</span>
              </div>
              <div className={`w-14 h-8 rounded-full flex items-center p-1 transition-colors duration-300 relative ${notificationsEnabled ? 'bg-apple-green' : 'bg-apple-border'}`}>
                <div className={`w-6 h-6 bg-white rounded-full shadow-sm transition-transform duration-300 absolute ${notificationsEnabled ? 'translate-x-6' : 'translate-x-0'}`}></div>
              </div>
            </button>
            
            <Link 
              to="/settings/members" 
              onClick={() => triggerHaptic('light')}
              className="p-4 pl-5 min-h-[64px] flex justify-between items-center border-b border-apple-border/50 active:bg-apple-bg/50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-apple-blue"
            >
              <div className="flex items-center gap-4">
                <div className="bg-apple-green rounded-xl p-2.5 shadow-sm">
                  <Users size={20} className="text-white" strokeWidth={2.5} aria-hidden="true" />
                </div>
                <span className="font-bold text-apple-text text-lg tracking-tight">Manage Members</span>
              </div>
              <ChevronRight size={20} className="text-apple-textMuted/60" aria-hidden="true" />
            </Link>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                if (isUnlocked) {
                  lockSession();
                  toast.success('Household session locked');
                } else {
                  openPinModal('Enter Household PIN to unlock changes');
                }
              }}
              aria-label={isUnlocked ? 'Lock household session' : 'Unlock household session with PIN'}
              className="w-full p-4 pl-5 min-h-[64px] flex justify-between items-center border-b border-apple-border/50 active:bg-apple-bg/50 transition-colors cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-apple-blue"
            >
              <div className="flex items-center gap-4">
                <div className={`rounded-xl p-2.5 shadow-sm ${isUnlocked ? 'bg-apple-green' : 'bg-apple-blue'}`}>
                  {isUnlocked ? (
                    <Unlock size={20} className="text-white" strokeWidth={2.5} aria-hidden="true" />
                  ) : (
                    <Lock size={20} className="text-white" strokeWidth={2.5} aria-hidden="true" />
                  )}
                </div>
                <div>
                  <span className="font-bold text-apple-text text-lg tracking-tight block">Household PIN</span>
                  <span className="text-xs font-semibold text-apple-textMuted">
                    {isUnlocked ? 'Unlocked — tap to lock' : 'Locked — tap to unlock'}
                  </span>
                </div>
              </div>
              <ChevronRight size={20} className="text-apple-textMuted/60" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setIsAboutModalOpen(true);
              }}
              aria-label="About HomeSplit"
              className="w-full p-4 pl-5 min-h-[64px] flex justify-between items-center active:bg-apple-bg/50 transition-colors text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-apple-blue"
            >
              <div className="flex items-center gap-4">
                <div className="bg-apple-textMuted rounded-xl p-2.5 shadow-sm">
                  <Info size={20} className="text-white" strokeWidth={2.5} aria-hidden="true" />
                </div>
                <span className="font-bold text-apple-text text-lg tracking-tight">About</span>
              </div>
              <ChevronRight size={20} className="text-apple-textMuted/60" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="text-center pt-4 pb-6">
          <p className="text-sm font-bold text-apple-textMuted tracking-tight">HomeSplit — Shared Home Expense Tracker</p>
          <p className="text-xs font-semibold text-apple-textMuted/80 mt-1">Version 1.1.0 • PostgreSQL Edition</p>
          <p className="text-xs font-semibold text-apple-textMuted/80 mt-1">Developer: Gunal S</p>
        </div>
      </div>

      {/* MONTHLY RENT MODAL */}
      <AnimatePresence>
        {isRentModalOpen && (
          <div
            className="fixed inset-0 z-[150] flex items-center justify-center p-5 bg-black/60 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rent-modal-title"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 16 }}
              className="bg-apple-card rounded-[2rem] p-6 w-full max-w-sm shadow-apple-xl border border-apple-border/50"
            >
              <div className="flex justify-between items-center mb-5">
                <h3 id="rent-modal-title" className="text-xl font-black text-apple-text">Edit Monthly Rent</h3>
                <button
                  type="button"
                  onClick={() => setIsRentModalOpen(false)}
                  aria-label="Close Monthly Rent modal"
                  className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-full text-apple-textMuted hover:text-apple-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue"
                >
                  <X size={20} aria-hidden="true" />
                </button>
              </div>

              <form onSubmit={handleSaveRent} className="space-y-5">
                <div>
                  <label htmlFor="monthly-rent-input" className="block text-xs font-bold text-apple-textMuted uppercase tracking-wider mb-2">
                    Monthly Rent (₹)
                  </label>
                  <input
                    id="monthly-rent-input"
                    type="number"
                    min="0"
                    step="1"
                    inputMode="decimal"
                    value={rentDraft}
                    onChange={(e) => setRentDraft(e.target.value)}
                    autoFocus
                    required
                    className="apple-input font-black text-2xl !text-black dark:!text-white opacity-100"
                    style={{
                      WebkitTextFillColor: isDarkMode ? '#ffffff' : '#000000',
                      color: isDarkMode ? '#ffffff' : '#000000'
                    }}
                  />
                </div>

                <div className="flex gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setIsRentModalOpen(false)}
                    disabled={isSaving}
                    className="flex-1 min-h-[44px] py-3 rounded-full font-bold text-sm bg-apple-bg text-apple-text active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="flex-1 min-h-[44px] apple-btn-primary shadow-apple !py-3 !text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue"
                  >
                    {isSaving ? 'Saving...' : 'Save'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ABOUT MODAL */}
      <AnimatePresence>
        {isAboutModalOpen && (
          <div
            className="fixed inset-0 z-[150] flex items-center justify-center p-5 bg-black/60 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="about-modal-title"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 16 }}
              className="bg-apple-card rounded-[2rem] p-6 w-full max-w-sm shadow-apple-xl border border-apple-border/50"
            >
              <div className="flex justify-between items-center mb-4">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-2xl bg-apple-blue/15 text-apple-blue">
                    <Info size={20} strokeWidth={2.5} aria-hidden="true" />
                  </div>
                  <h3 id="about-modal-title" className="text-xl font-black text-apple-text">About HomeSplit</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAboutModalOpen(false)}
                  aria-label="Close About modal"
                  className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-full text-apple-textMuted hover:text-apple-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue"
                >
                  <X size={20} aria-hidden="true" />
                </button>
              </div>

              <p className="text-sm text-apple-text leading-relaxed mb-4">
                <strong>HomeSplit</strong> helps roommates track shared household purchases, split fixed monthly rent fairly, and settle peer-to-peer balances with full historical accuracy.
              </p>

              <div className="bg-apple-bg rounded-2xl p-4 space-y-1.5 text-xs font-semibold text-apple-textMuted mb-6">
                <p>Version: 1.1.0</p>
                <p>Database: Supabase PostgreSQL Edition</p>
                <p>Platform: Web PWA &amp; Android TWA</p>
                <p>Developer: Gunal S</p>
              </div>

              <button
                type="button"
                onClick={() => setIsAboutModalOpen(false)}
                className="w-full min-h-[44px] apple-btn-primary shadow-apple !py-3 !text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue"
              >
                Done
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
