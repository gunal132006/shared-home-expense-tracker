import { useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { Lock, X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { triggerHaptic } from '../utils/haptics';

export default function PinModal() {
  const { isPinModalOpen, pinPromptReason, closePinModal, saveSession } = useAuth();
  const { isDarkMode } = useTheme();
  const [pin, setPin] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!pin.trim()) {
      setErrorMsg('Please enter the Household PIN.');
      triggerHaptic('error');
      return;
    }

    setIsVerifying(true);
    setErrorMsg('');
    try {
      const res = await axios.post('/api/auth/verify', { pin: pin.trim() });
      saveSession(res.data.token, res.data.expiresAt);
      setPin('');
      triggerHaptic('success');
      toast.success('Household unlocked! Please retry your action.');
    } catch (err) {
      triggerHaptic('error');
      const msg = err?.response?.data?.error || 'Verification failed. Please try again.';
      setErrorMsg(msg);
    } finally {
      setIsVerifying(false);
    }
  };

  const handleClose = () => {
    setPin('');
    setErrorMsg('');
    closePinModal();
  };

  return (
    <AnimatePresence>
      {isPinModalOpen && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-5 bg-black/60 backdrop-blur-sm">
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            className="bg-apple-card rounded-[2rem] p-6 w-full max-w-sm shadow-apple-xl border border-apple-border/50"
          >
            <div className="flex justify-between items-center mb-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-2xl bg-apple-blue/15 text-apple-blue">
                  <Lock size={20} strokeWidth={2.5} />
                </div>
                <h3 className="text-xl font-black text-apple-text">Household PIN</h3>
              </div>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close PIN modal"
                className="p-1.5 rounded-full text-apple-textMuted hover:text-apple-text"
              >
                <X size={20} />
              </button>
            </div>

            <p className="text-xs font-medium text-apple-textMuted leading-relaxed mb-5">
              {pinPromptReason || 'Enter your shared Household PIN to add, edit, or delete records.'}
            </p>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  value={pin}
                  onChange={(e) => {
                    setPin(e.target.value);
                    if (errorMsg) setErrorMsg('');
                  }}
                  placeholder="Enter PIN"
                  autoFocus
                  className="apple-input text-center tracking-[0.35em] font-black text-xl !text-black dark:!text-white placeholder:!text-gray-400 opacity-100"
                  style={{
                    WebkitTextFillColor: isDarkMode ? '#ffffff' : '#000000',
                    color: isDarkMode ? '#ffffff' : '#000000',
                  }}
                />
                {errorMsg && (
                  <p className="text-xs font-semibold text-apple-red mt-2 text-center">{errorMsg}</p>
                )}
              </div>

              <div className="flex gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleClose}
                  className="flex-1 py-3 rounded-full font-bold text-sm bg-apple-bg text-apple-text active:scale-95 transition-all"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isVerifying}
                  className="flex-1 apple-btn-primary shadow-apple !py-3 !text-sm"
                >
                  {isVerifying ? 'Verifying...' : 'Unlock'}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
