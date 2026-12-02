import { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { format } from 'date-fns';
import { X, Loader2, Lock } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useMember } from '../context/MemberContext';
import { useAuth } from '../context/AuthContext';
import { triggerHaptic } from '../utils/haptics';
import { useSettledMonths, getMonthKeyFromDate, formatMonthLabelFromKey } from '../utils/settledMonths';

const LAST_PAID_MEMBER_KEY = 'homesplit_last_paid_member';

function readSavedPaidMember() {
  try {
    return localStorage.getItem(LAST_PAID_MEMBER_KEY) || '';
  } catch {
    return '';
  }
}

function savePaidMember(name) {
  if (!name) return;
  try {
    localStorage.setItem(LAST_PAID_MEMBER_KEY, name);
  } catch {
    // Ignore storage errors
  }
}

function generateIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `exp-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

export default function AddExpense() {
  const navigate = useNavigate();
  const { isDarkMode } = useTheme();
  const { activeMember } = useMember();
  const { isUnlocked } = useAuth();
  const amountInputRef = useRef(null);
  const itemNameInputRef = useRef(null);
  const { isDateInSettledMonth } = useSettledMonths();
  
  const [formData, setFormData] = useState({
    item_name: '',
    amount: '',
    member_name: '',
    purchase_date: format(new Date(), 'yyyy-MM-dd'),
    notes: ''
  });
  
  const [members, setMembers] = useState([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmSettledOpen, setConfirmSettledOpen] = useState(false);
  const idempotencyKeyRef = useRef(generateIdempotencyKey());

  const { data: frequentItems = [] } = useQuery({
    queryKey: ['frequent-items'],
    queryFn: async () => {
      const res = await axios.get('/api/expenses/frequent-items');
      return Array.isArray(res.data?.items) ? res.data.items : [];
    },
    staleTime: 1000 * 60,
  });

  useEffect(() => {
    if (amountInputRef.current) {
      setTimeout(() => amountInputRef.current.focus(), 300);
    }
    
    const fetchMembers = async () => {
      try {
        const res = await axios.get('/api/members/active');
        const list = res.data.map(m => (typeof m === 'string' ? m : m.name));
        setMembers(list);
        if (list.length > 0) {
          const savedMember = readSavedPaidMember();
          const defaultName =
            (savedMember && list.includes(savedMember))
              ? savedMember
              : (activeMember && list.includes(activeMember))
                ? activeMember
                : list[0];
          setFormData(prev => ({ ...prev, member_name: defaultName }));
        }
      } catch {
        toast.error('Failed to load members');
      }
    };
    fetchMembers();
  }, [activeMember, isUnlocked]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    idempotencyKeyRef.current = generateIdempotencyKey();
    if (name === 'member_name') {
      savePaidMember(value);
    }
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSelectFrequentItem = (item) => {
    triggerHaptic('light');
    idempotencyKeyRef.current = generateIdempotencyKey();
    setFormData(prev => ({ ...prev, item_name: item }));
    if (itemNameInputRef.current) {
      itemNameInputRef.current.focus();
    }
  };

  const closeToPreviousOrHome = () => {
    const hasInAppHistory = typeof window !== 'undefined' && (window.history.state?.idx ?? 0) > 0;
    if (hasInAppHistory) {
      navigate(-1);
    } else {
      navigate('/', { replace: true });
    }
  };

  const queryClient = useQueryClient();

  const submitExpense = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setConfirmSettledOpen(false);
    try {
      await axios.post('/api/expenses', {
        ...formData,
        idempotency_key: idempotencyKeyRef.current,
      });
      savePaidMember(formData.member_name);
      idempotencyKeyRef.current = generateIdempotencyKey();
      toast.success('Expense Added');
      triggerHaptic('success');
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      queryClient.invalidateQueries({ queryKey: ['frequent-items'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['settlement'] });
      queryClient.invalidateQueries({ queryKey: ['monthly-analytics'] });

      // Broadcast mutation to other open tabs/windows on the same device
      try {
        if ('BroadcastChannel' in window) {
          const bc = new BroadcastChannel('homesplit_sync');
          bc.postMessage({ type: 'EXPENSE_MUTATED' });
          bc.close();
        }
      } catch {
        // Ignore BroadcastChannel errors
      }

      closeToPreviousOrHome();
    } catch {
      triggerHaptic('error');
      toast.error('Failed to add expense');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    const parsedAmount = Number(formData.amount);
    if (!formData.item_name.trim() || !Number.isFinite(parsedAmount) || parsedAmount <= 0 || !formData.member_name) {
      triggerHaptic('error');
      toast.error('Please enter a valid item name, payer, and amount > 0');
      return;
    }

    if (isDateInSettledMonth(formData.purchase_date)) {
      triggerHaptic('medium');
      setConfirmSettledOpen(true);
      return;
    }

    await submitExpense();
  };

  return (
    <div className="fixed inset-0 z-[100] bg-apple-bg flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between p-4 pt-[calc(env(safe-area-inset-top,0px)+1rem)] bg-white/85 dark:bg-apple-bg/85 backdrop-blur-xl border-b border-apple-border">
        <div className="w-full max-w-lg mx-auto flex items-center justify-between">
          <button 
            type="button" 
            aria-label="Close Add Expense"
            onClick={() => {
              triggerHaptic('light');
              closeToPreviousOrHome();
            }}
            className="min-w-[44px] min-h-[44px] bg-apple-bg rounded-full flex items-center justify-center text-apple-text active:scale-95 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue"
          >
            <X size={20} strokeWidth={3} aria-hidden="true" />
          </button>
          <h1 className="text-xl font-black text-apple-text">Add Expense</h1>
          <div className="w-11" aria-hidden="true"></div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-5 pb-32">
        <form id="add-expense-form" onSubmit={handleSubmit} className="space-y-6 max-w-lg mx-auto">
          
          <div className="apple-card !p-6 !rounded-[2rem] border-2 border-transparent focus-within:border-apple-blue/20">
            <label htmlFor="expense-amount" className="block text-sm font-bold text-apple-textMuted uppercase tracking-widest mb-3">Amount</label>
            <div className="flex items-center">
              <span className="text-4xl font-black text-apple-text mr-2" aria-hidden="true">₹</span>
              <input
                id="expense-amount"
                ref={amountInputRef}
                type="number"
                name="amount"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                value={formData.amount}
                onChange={handleChange}
                placeholder="0.00"
                className="w-full bg-transparent text-5xl font-black text-black dark:text-white placeholder:!text-gray-400 dark:placeholder:!text-gray-600 focus:outline-none opacity-100"
                style={{
                  WebkitTextFillColor: isDarkMode ? '#ffffff' : '#000000',
                  color: isDarkMode ? '#ffffff' : '#000000',
                  caretColor: isDarkMode ? '#ffffff' : '#000000'
                }}
                required
              />
            </div>
          </div>

          <div className="apple-card !p-6 !rounded-[2rem] space-y-6">
            {frequentItems.length > 0 && (
              <div>
                <p className="block text-[11px] font-bold text-apple-textMuted uppercase tracking-widest mb-2.5">
                  Frequent Items
                </p>
                <div className="flex items-center gap-2 overflow-x-auto hide-scrollbar pb-1">
                  {frequentItems.map((item) => {
                    const isSelected = formData.item_name.trim().toLowerCase() === item.toLowerCase();
                    return (
                      <button
                        key={item}
                        type="button"
                        onClick={() => handleSelectFrequentItem(item)}
                        className={`shrink-0 min-h-[36px] px-3.5 py-1.5 rounded-full text-xs font-bold transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue ${
                          isSelected
                            ? 'bg-apple-blue text-white shadow-sm'
                            : 'bg-apple-bg text-apple-text border border-apple-border/60 hover:border-apple-blue/40'
                        }`}
                      >
                        {item}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <label htmlFor="expense-item-name" className="block text-xs font-bold text-apple-textMuted uppercase tracking-widest mb-3">What was it?</label>
              <input
                ref={itemNameInputRef}
                id="expense-item-name"
                type="text"
                name="item_name"
                value={formData.item_name}
                onChange={handleChange}
                placeholder="e.g. Milk, WiFi, Groceries"
                className="apple-input font-semibold !text-black dark:!text-white placeholder:!text-gray-500 dark:placeholder:!text-gray-400 opacity-100"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="expense-member" className="block text-xs font-bold text-apple-textMuted uppercase tracking-widest mb-3">Who Paid?</label>
                <div className="relative">
                  <select
                    id="expense-member"
                    name="member_name"
                    value={formData.member_name}
                    onChange={handleChange}
                    className="apple-input appearance-none font-semibold cursor-pointer text-black dark:text-white bg-white dark:bg-apple-card dark:[color-scheme:dark] opacity-100"
                    style={{
                      WebkitTextFillColor: isDarkMode ? '#ffffff' : '#000000',
                      color: isDarkMode ? '#ffffff' : '#000000',
                      caretColor: isDarkMode ? '#ffffff' : '#000000'
                    }}
                    required
                  >
                    {members.map(m => (
                      <option 
                        key={m} 
                        value={m} 
                        className="text-black dark:text-white bg-white dark:bg-apple-card"
                        style={{
                          WebkitTextFillColor: isDarkMode ? '#ffffff' : '#000000',
                          color: isDarkMode ? '#ffffff' : '#000000'
                        }}
                      >
                        {m}
                      </option>
                    ))}
                  </select>
                  <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-4 text-apple-textMuted">
                    <svg className="fill-current h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" aria-hidden="true"><path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z"/></svg>
                  </div>
                </div>
              </div>
              
              <div>
                <label htmlFor="expense-date" className="block text-xs font-bold text-apple-textMuted uppercase tracking-widest mb-3">Date</label>
                <input
                  id="expense-date"
                  type="date"
                  name="purchase_date"
                  value={formData.purchase_date}
                  onChange={handleChange}
                  className="apple-input appearance-none font-semibold text-black dark:text-white bg-white dark:bg-apple-card dark:[color-scheme:dark] opacity-100"
                  style={{
                    WebkitTextFillColor: isDarkMode ? '#ffffff' : '#000000',
                    color: isDarkMode ? '#ffffff' : '#000000',
                    caretColor: isDarkMode ? '#ffffff' : '#000000'
                  }}
                  required
                />
              </div>
            </div>

            <div>
              <label htmlFor="expense-notes" className="block text-xs font-bold text-apple-textMuted uppercase tracking-widest mb-3">Notes (Optional)</label>
              <textarea
                id="expense-notes"
                name="notes"
                value={formData.notes}
                onChange={handleChange}
                placeholder="Add any extra details here..."
                className="apple-input min-h-[100px] resize-none font-medium !text-black dark:!text-white placeholder:!text-gray-500 dark:placeholder:!text-gray-400 opacity-100"
              />
            </div>
          </div>
        </form>
      </div>

      <div className="fixed bottom-0 left-0 right-0 p-5 bg-gradient-to-t from-apple-bg via-apple-bg to-transparent pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)]">
        <div className="max-w-lg mx-auto">
          <button
            form="add-expense-form"
            type="submit"
            disabled={isSubmitting}
            className="apple-btn-primary shadow-apple-xl w-full min-h-[52px] disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue"
          >
            {isSubmitting ? (
              <>
                <Loader2 size={20} className="animate-spin" aria-hidden="true" />
                <span>Saving...</span>
              </>
            ) : (
              'Save Expense'
            )}
          </button>
        </div>
      </div>

      {confirmSettledOpen && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center p-5 bg-black/60 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="settled-add-confirm-title"
        >
          <div className="bg-apple-card rounded-[2rem] p-6 w-full max-w-sm shadow-apple-xl border border-apple-border/50 space-y-4">
            <div className="flex items-center gap-3 text-apple-blue">
              <div className="p-2.5 rounded-2xl bg-apple-blue/15">
                <Lock size={20} strokeWidth={2.5} aria-hidden="true" />
              </div>
              <h3 id="settled-add-confirm-title" className="text-lg font-black text-apple-text">
                Settled Month
              </h3>
            </div>
            <p className="text-sm text-apple-textMuted leading-relaxed">
              This month is marked Settled. Are you sure you want to modify expenses in{' '}
              <strong className="text-apple-text">
                {formatMonthLabelFromKey(getMonthKeyFromDate(formData.purchase_date)) || 'this month'}
              </strong>
              ?
            </p>
            <div className="flex gap-3 pt-1">
              <button
                type="button"
                onClick={() => setConfirmSettledOpen(false)}
                disabled={isSubmitting}
                className="flex-1 min-h-[44px] py-3 rounded-full font-bold text-sm bg-apple-bg text-apple-text active:scale-95 transition-all"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={submitExpense}
                disabled={isSubmitting}
                className="flex-1 min-h-[44px] apple-btn-primary shadow-apple !py-3 !text-sm"
              >
                {isSubmitting ? 'Saving...' : 'Add Anyway'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
