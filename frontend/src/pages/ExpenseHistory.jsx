import { useState, useEffect } from 'react';
import axios from 'axios';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { Search, Filter, Trash2, AlertTriangle } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import { useMember } from '../context/MemberContext';
import { useMonth } from '../context/MonthContext';
import MonthSelector from '../components/MonthSelector';
import { triggerHaptic } from '../utils/haptics';

export default function ExpenseHistory() {
  const { activeMember } = useMember();
  const { activeMonth, activeYear } = useMonth();
  const location = useLocation();
  const [search, setSearch] = useState('');
  const [filterMember, setFilterMember] = useState(location.state?.filterMember || 'All');
  const [deletingExpense, setDeletingExpense] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const queryClient = useQueryClient();

  const { data: expenses = [], isLoading: loading } = useQuery({
    queryKey: ['expenses', activeMonth, activeYear],
    queryFn: async () => {
      const res = await axios.get(`/api/expenses?month=${activeMonth}&year=${activeYear}`);
      return res.data;
    },
    enabled: !!activeMonth && !!activeYear
  });

  const { data: members = [] } = useQuery({
    queryKey: ['members'],
    queryFn: async () => {
      const res = await axios.get('/api/members');
      return res.data;
    }
  });

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && deletingExpense && !isDeleting) {
        setDeletingExpense(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deletingExpense, isDeleting]);

  const confirmDelete = async () => {
    if (!deletingExpense) return;
    setIsDeleting(true);
    try {
      await axios.delete(`/api/expenses/${deletingExpense.id}`);
      triggerHaptic('success');
      toast.success('Expense deleted');
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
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
      setDeletingExpense(null);
    } catch {
      triggerHaptic('error');
      toast.error('Failed to delete expense');
    } finally {
      setIsDeleting(false);
    }
  };

  const filteredExpenses = expenses.filter(exp => {
    const matchesSearch = exp.item_name.toLowerCase().includes(search.toLowerCase());
    const matchesMember = filterMember === 'All' || exp.member_name === filterMember;
    return matchesSearch && matchesMember;
  });

  const memberOptions = Array.from(
    new Set([
      ...members.map(m => (typeof m === 'string' ? m : m.name)),
      ...expenses.map(e => e.member_name)
    ].filter(Boolean))
  ).sort();

  return (
    <div className="px-5 pt-4 pb-12">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <h1 className="text-3xl font-black text-apple-text tracking-tight">History</h1>
        <MonthSelector className="self-start sm:self-auto" />
      </div>

      <div className="flex gap-2.5 mb-6">
        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-apple-textMuted pointer-events-none" size={18} aria-hidden="true" />
          <input 
            type="text" 
            placeholder="Search items..." 
            aria-label="Search expenses"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="apple-input pl-10 pr-3 py-3 text-base !bg-apple-card shadow-sm font-medium transition-colors duration-300 min-h-[48px]"
          />
        </div>
        <div className="relative w-32 sm:w-44 shrink-0">
          <Filter className="absolute left-3.5 top-1/2 -translate-y-1/2 text-apple-textMuted z-10 pointer-events-none" size={16} aria-hidden="true" />
          <select 
            aria-label="Filter by member"
            value={filterMember}
            onChange={(e) => setFilterMember(e.target.value)}
            className="apple-input pl-9 pr-3 py-3 text-sm sm:text-base appearance-none !bg-apple-card shadow-sm font-semibold relative z-0 transition-colors duration-300 min-h-[48px]"
          >
            <option value="All">All</option>
            {memberOptions.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </div>
      </div>

      {loading ? (
        <div className="flex h-32 items-center justify-center" role="status" aria-label="Loading expenses">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-apple-blue"></div>
        </div>
      ) : filteredExpenses.length === 0 ? (
        <div className="text-center py-16 text-apple-textMuted apple-card shadow-sm border border-dashed border-apple-border">
          <p className="font-semibold text-lg">No expenses found.</p>
          <p className="text-sm mt-1">Try adjusting your filters or month.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredExpenses.map(expense => {
            const isMine = expense.member_name === activeMember;
            return (
              <div
                key={expense.id}
                className={`apple-card !p-4 flex justify-between items-center gap-3 relative overflow-hidden ${isMine ? 'border border-apple-blue/20 bg-apple-blueLight/10' : ''}`}
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className={`h-12 w-12 shrink-0 rounded-[1rem] flex items-center justify-center text-xl font-black ${isMine ? 'bg-apple-blue text-white' : 'bg-apple-border/50 text-apple-textMuted'}`}>
                    {expense.member_name.charAt(0)}
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-apple-text text-base truncate">{expense.item_name}</p>
                    <p className="text-sm text-apple-textMuted font-medium mt-0.5 truncate">
                      {isMine ? 'You paid' : `${expense.member_name} paid`} • {format(new Date(expense.purchase_date), 'MMM d, yyyy')}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className={`font-black text-lg tracking-tight ${isMine ? 'text-apple-blue' : 'text-apple-text'}`}>
                    ₹{parseFloat(expense.amount).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                  </span>
                  <button 
                    type="button"
                    aria-label={`Delete ${expense.item_name}`}
                    onClick={() => {
                      triggerHaptic('medium');
                      setDeletingExpense(expense);
                    }}
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center text-apple-red/85 hover:text-apple-red rounded-2xl hover:bg-apple-redLight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-red"
                  >
                    <Trash2 size={18} aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Custom iOS-style Delete Confirmation Modal */}
      <AnimatePresence>
        {deletingExpense && (
          <div
            className="fixed inset-0 z-[150] flex items-center justify-center p-5 bg-black/60 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-expense-title"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 16 }}
              className="bg-apple-card rounded-[2rem] p-6 w-full max-w-sm shadow-apple-xl border border-apple-border/50"
            >
              <div className="flex items-center gap-3 text-apple-red mb-3">
                <div className="p-2.5 rounded-2xl bg-apple-red/15">
                  <AlertTriangle size={22} strokeWidth={2.5} aria-hidden="true" />
                </div>
                <h3 id="delete-expense-title" className="text-xl font-black text-apple-text">Delete Expense</h3>
              </div>
              <p className="text-sm text-apple-textMuted leading-relaxed mb-6">
                Delete <strong className="text-apple-text">{deletingExpense.item_name}</strong> (₹{parseFloat(deletingExpense.amount).toLocaleString('en-IN', { maximumFractionDigits: 0 })})? This cannot be undone.
              </p>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setDeletingExpense(null)}
                  disabled={isDeleting}
                  className="flex-1 min-h-[44px] py-3 rounded-full font-bold text-sm bg-apple-bg text-apple-text active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmDelete}
                  disabled={isDeleting}
                  className="flex-1 min-h-[44px] py-3 rounded-full font-bold text-sm bg-apple-red text-white shadow-apple active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-red"
                >
                  {isDeleting ? 'Deleting...' : 'Delete'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
