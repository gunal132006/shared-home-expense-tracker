import { useState, useEffect } from 'react';
import axios from 'axios';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { Search, Filter, Trash2, AlertTriangle, Edit3, Download, X, History, Lock } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import { useMember } from '../context/MemberContext';
import { useMonth } from '../context/MonthContext';
import { useTheme } from '../context/ThemeContext';
import MonthSelector from '../components/MonthSelector';
import { triggerHaptic } from '../utils/haptics';
import { exportMonthlyPdf } from '../utils/pdfExport';
import { useSettledMonths, formatMonthLabel, getMonthKeyFromDate, formatMonthLabelFromKey } from '../utils/settledMonths';

export default function ExpenseHistory() {
  const { activeMember } = useMember();
  const { activeMonth, activeYear } = useMonth();
  const { isDarkMode } = useTheme();
  const location = useLocation();
  const [search, setSearch] = useState('');
  const [filterMember, setFilterMember] = useState(location.state?.filterMember || 'All');

  // Delete state
  const [deletingExpense, setDeletingExpense] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Edit state
  const [editingExpense, setEditingExpense] = useState(null);
  const [editForm, setEditForm] = useState({
    item_name: '',
    amount: '',
    member_name: '',
    purchase_date: '',
    notes: '',
  });
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [confirmSettledEditOpen, setConfirmSettledEditOpen] = useState(false);

  // PDF export state
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const queryClient = useQueryClient();
  const { isMonthSettled, isDateInSettledMonth } = useSettledMonths();
  const isCurrentSettled = isMonthSettled(activeYear, activeMonth);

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

  const { data: editHistory = [], isLoading: loadingHistory } = useQuery({
    queryKey: ['expense-history', editingExpense?.id],
    queryFn: async () => {
      const res = await axios.get(`/api/expenses/${editingExpense.id}/history`);
      return res.data;
    },
    enabled: Boolean(editingExpense?.id),
  });

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (deletingExpense && !isDeleting) setDeletingExpense(null);
        if (editingExpense && !isSavingEdit) setEditingExpense(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deletingExpense, isDeleting, editingExpense, isSavingEdit]);

  const invalidateFinancialCaches = () => {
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
  };

  const openEditModal = (expense) => {
    triggerHaptic('light');
    setEditingExpense(expense);
    setEditForm({
      item_name: expense.item_name || '',
      amount: String(expense.amount ?? ''),
      member_name: expense.member_name || '',
      purchase_date: expense.purchase_date
        ? format(new Date(expense.purchase_date), 'yyyy-MM-dd')
        : format(new Date(), 'yyyy-MM-dd'),
      notes: expense.notes || '',
    });
  };

  const performSaveEdit = async () => {
    if (!editingExpense || isSavingEdit) return;
    const cleanName = editForm.item_name.trim();
    const parsedAmount = Number(editForm.amount);

    setIsSavingEdit(true);
    setConfirmSettledEditOpen(false);
    try {
      await axios.put(`/api/expenses/${editingExpense.id}`, {
        item_name: cleanName,
        amount: parsedAmount,
        member_name: editForm.member_name,
        purchase_date: editForm.purchase_date,
        notes: editForm.notes.trim(),
      });
      triggerHaptic('success');
      toast.success('Expense updated');
      queryClient.invalidateQueries({ queryKey: ['expense-history', editingExpense.id] });
      queryClient.invalidateQueries({ queryKey: ['frequent-items'] });
      invalidateFinancialCaches();
      setEditingExpense(null);
    } catch (error) {
      triggerHaptic('error');
      toast.error(error?.response?.data?.error || 'Failed to update expense');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingExpense || isSavingEdit) return;

    const cleanName = editForm.item_name.trim();
    const parsedAmount = Number(editForm.amount);
    if (!cleanName) {
      triggerHaptic('error');
      toast.error('Description is required');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount > 10000000) {
      triggerHaptic('error');
      toast.error('Enter a valid amount greater than 0');
      return;
    }
    if (!editForm.member_name || !editForm.purchase_date) {
      triggerHaptic('error');
      toast.error('Please select a member and valid date');
      return;
    }

    if (
      isDateInSettledMonth(editingExpense.purchase_date) ||
      isDateInSettledMonth(editForm.purchase_date)
    ) {
      triggerHaptic('medium');
      setConfirmSettledEditOpen(true);
      return;
    }

    await performSaveEdit();
  };

  const confirmDelete = async () => {
    if (!deletingExpense || isDeleting) return;
    setIsDeleting(true);
    try {
      await axios.delete(`/api/expenses/${deletingExpense.id}`);
      triggerHaptic('success');
      toast.success('Expense deleted');
      invalidateFinancialCaches();
      setDeletingExpense(null);
    } catch {
      triggerHaptic('error');
      toast.error('Failed to delete expense');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExportPdf = async () => {
    if (isExportingPdf) return;
    setIsExportingPdf(true);
    triggerHaptic('light');
    try {
      const settlementRes = await axios.get(`/api/reports/settlement?month=${activeMonth}&year=${activeYear}`);
      await exportMonthlyPdf({
        month: activeMonth,
        year: activeYear,
        expenses,
        settlement: settlementRes.data,
      });
      triggerHaptic('success');
      toast.success('PDF report downloaded');
    } catch {
      triggerHaptic('error');
      toast.error('Failed to export PDF report');
    } finally {
      setIsExportingPdf(false);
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

  const editMemberOptions = Array.from(
    new Set([
      ...members.filter(m => typeof m === 'string' || m.status === 'active').map(m => (typeof m === 'string' ? m : m.name)),
      editForm.member_name,
    ].filter(Boolean))
  ).sort();

  return (
    <div className="px-5 md:px-8 pt-4 pb-16">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-3xl font-black text-apple-text tracking-tight">History</h1>
          {isCurrentSettled && (
            <span
              role="status"
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-apple-greenLight/60 border border-apple-green/30 text-apple-green text-xs font-bold"
            >
              <Lock size={12} strokeWidth={2.5} aria-hidden="true" />
              <span>{formatMonthLabel(activeYear, activeMonth)} Settled</span>
            </span>
          )}
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <MonthSelector />
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={isExportingPdf}
            aria-label="Export monthly PDF report"
            className="min-h-[44px] px-4 rounded-full bg-apple-card border border-apple-border/60 shadow-sm text-apple-blue font-bold text-xs flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue"
          >
            <Download size={16} strokeWidth={2.5} aria-hidden="true" />
            <span>{isExportingPdf ? 'Exporting...' : 'PDF'}</span>
          </button>
        </div>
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
                <div className="flex items-center gap-1 shrink-0">
                  <span className={`font-black text-lg tracking-tight mr-1 ${isMine ? 'text-apple-blue' : 'text-apple-text'}`}>
                    ₹{parseFloat(expense.amount).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                  </span>
                  <button
                    type="button"
                    aria-label={`Edit ${expense.item_name}`}
                    onClick={() => openEditModal(expense)}
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center text-apple-textMuted hover:text-apple-blue rounded-2xl hover:bg-apple-blueLight/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue"
                  >
                    <Edit3 size={17} aria-hidden="true" />
                  </button>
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

      {/* EDIT EXPENSE MODAL */}
      <AnimatePresence>
        {editingExpense && (
          <div
            className="fixed inset-0 z-[150] flex items-center justify-center p-5 bg-black/60 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-expense-title"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 16 }}
              className="bg-apple-card rounded-[2rem] p-6 w-full max-w-md shadow-apple-xl border border-apple-border/50 max-h-[90dvh] overflow-y-auto"
            >
              <div className="flex justify-between items-center mb-5">
                <h3 id="edit-expense-title" className="text-xl font-black text-apple-text">Edit Expense</h3>
                <button
                  type="button"
                  aria-label="Close Edit Expense modal"
                  onClick={() => setEditingExpense(null)}
                  disabled={isSavingEdit}
                  className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-full text-apple-textMuted hover:text-apple-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue"
                >
                  <X size={20} aria-hidden="true" />
                </button>
              </div>

              <form onSubmit={handleSaveEdit} className="space-y-4">
                <div>
                  <label htmlFor="edit-expense-amount" className="block text-xs font-bold text-apple-textMuted uppercase tracking-wider mb-1.5">
                    Amount (₹)
                  </label>
                  <input
                    id="edit-expense-amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    inputMode="decimal"
                    value={editForm.amount}
                    onChange={(e) => setEditForm(prev => ({ ...prev, amount: e.target.value }))}
                    required
                    className="apple-input font-black text-2xl !text-black dark:!text-white opacity-100"
                    style={{
                      WebkitTextFillColor: isDarkMode ? '#ffffff' : '#000000',
                      color: isDarkMode ? '#ffffff' : '#000000'
                    }}
                  />
                </div>

                <div>
                  <label htmlFor="edit-expense-item" className="block text-xs font-bold text-apple-textMuted uppercase tracking-wider mb-1.5">
                    Description
                  </label>
                  <input
                    id="edit-expense-item"
                    type="text"
                    maxLength={255}
                    value={editForm.item_name}
                    onChange={(e) => setEditForm(prev => ({ ...prev, item_name: e.target.value }))}
                    required
                    className="apple-input font-semibold !text-black dark:!text-white opacity-100"
                    style={{
                      WebkitTextFillColor: isDarkMode ? '#ffffff' : '#000000',
                      color: isDarkMode ? '#ffffff' : '#000000'
                    }}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="edit-expense-member" className="block text-xs font-bold text-apple-textMuted uppercase tracking-wider mb-1.5">
                      Who Paid?
                    </label>
                    <select
                      id="edit-expense-member"
                      value={editForm.member_name}
                      onChange={(e) => setEditForm(prev => ({ ...prev, member_name: e.target.value }))}
                      required
                      className="apple-input font-semibold !text-black dark:!text-white bg-white dark:bg-apple-card dark:[color-scheme:dark] opacity-100"
                      style={{
                        WebkitTextFillColor: isDarkMode ? '#ffffff' : '#000000',
                        color: isDarkMode ? '#ffffff' : '#000000'
                      }}
                    >
                      {editMemberOptions.map(m => (
                        <option key={m} value={m} className="text-black dark:text-white bg-white dark:bg-apple-card">{m}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="edit-expense-date" className="block text-xs font-bold text-apple-textMuted uppercase tracking-wider mb-1.5">
                      Date
                    </label>
                    <input
                      id="edit-expense-date"
                      type="date"
                      value={editForm.purchase_date}
                      onChange={(e) => setEditForm(prev => ({ ...prev, purchase_date: e.target.value }))}
                      required
                      className="apple-input font-semibold !text-black dark:!text-white opacity-100 [color-scheme:light] dark:[color-scheme:dark]"
                      style={{
                        WebkitTextFillColor: isDarkMode ? '#ffffff' : '#000000',
                        color: isDarkMode ? '#ffffff' : '#000000'
                      }}
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="edit-expense-notes" className="block text-xs font-bold text-apple-textMuted uppercase tracking-wider mb-1.5">
                    Notes (Optional)
                  </label>
                  <textarea
                    id="edit-expense-notes"
                    maxLength={1000}
                    value={editForm.notes}
                    onChange={(e) => setEditForm(prev => ({ ...prev, notes: e.target.value }))}
                    placeholder="Add any extra details..."
                    className="apple-input min-h-[80px] resize-none font-medium !text-black dark:!text-white opacity-100"
                    style={{
                      WebkitTextFillColor: isDarkMode ? '#ffffff' : '#000000',
                      color: isDarkMode ? '#ffffff' : '#000000'
                    }}
                  />
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingExpense(null)}
                    disabled={isSavingEdit}
                    className="flex-1 min-h-[44px] py-3 rounded-full font-bold text-sm bg-apple-bg text-apple-text active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingEdit}
                    className="flex-1 min-h-[44px] apple-btn-primary shadow-apple !py-3 !text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue"
                  >
                    {isSavingEdit ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </form>

              {(loadingHistory || editHistory.length > 0) && (
                <div className="mt-6 pt-5 border-t border-apple-border/60">
                  <div className="flex items-center gap-2 mb-3">
                    <History size={15} className="text-apple-textMuted" aria-hidden="true" />
                    <h4 className="text-xs font-bold text-apple-textMuted uppercase tracking-wider">
                      Edit History
                    </h4>
                  </div>

                  {loadingHistory ? (
                    <p className="text-xs text-apple-textMuted">Loading edit history...</p>
                  ) : (
                    <div className="space-y-2.5 max-h-44 overflow-y-auto pr-1">
                      {editHistory.map((entry) => {
                        const changes = [];
                        if (Number(entry.before_amount) !== Number(entry.after_amount)) {
                          changes.push(
                            `Amount: ₹${Number(entry.before_amount).toLocaleString('en-IN')} → ₹${Number(entry.after_amount).toLocaleString('en-IN')}`
                          );
                        }
                        if (entry.before_item_name !== entry.after_item_name) {
                          changes.push(`Item: ${entry.before_item_name} → ${entry.after_item_name}`);
                        }
                        if (entry.before_member_name !== entry.after_member_name) {
                          changes.push(`Paid by: ${entry.before_member_name} → ${entry.after_member_name}`);
                        }
                        const beforeDate = entry.before_purchase_date ? format(new Date(entry.before_purchase_date), 'MMM d, yyyy') : '';
                        const afterDate = entry.after_purchase_date ? format(new Date(entry.after_purchase_date), 'MMM d, yyyy') : '';
                        if (beforeDate !== afterDate) {
                          changes.push(`Date: ${beforeDate} → ${afterDate}`);
                        }
                        if ((entry.before_notes || '') !== (entry.after_notes || '')) {
                          changes.push(`Notes updated`);
                        }

                        return (
                          <div
                            key={entry.id}
                            className="rounded-2xl bg-apple-bg/70 border border-apple-border/40 px-3.5 py-2.5 text-xs"
                          >
                            <p className="font-semibold text-apple-textMuted mb-1">
                              {entry.edited_at ? format(new Date(entry.edited_at), 'MMM d, yyyy • h:mm a') : 'Edited'}
                            </p>
                            <ul className="space-y-0.5 text-apple-text font-medium">
                              {changes.length > 0 ? (
                                changes.map((c, idx) => <li key={idx}>{c}</li>)
                              ) : (
                                <li>Expense updated</li>
                              )}
                            </ul>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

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
              {isDateInSettledMonth(deletingExpense.purchase_date) && (
                <div className="mb-5 rounded-2xl bg-apple-blue/10 border border-apple-blue/25 px-3.5 py-2.5 text-xs font-semibold text-apple-text flex items-center gap-2">
                  <Lock size={14} className="text-apple-blue shrink-0" aria-hidden="true" />
                  <span>
                    This month is marked Settled. Are you sure you want to modify expenses in{' '}
                    {formatMonthLabelFromKey(getMonthKeyFromDate(deletingExpense.purchase_date)) || 'this month'}?
                  </span>
                </div>
              )}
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

      {/* Settled Month Confirmation Modal for Edit */}
      {confirmSettledEditOpen && editingExpense && (
        <div
          className="fixed inset-0 z-[170] flex items-center justify-center p-5 bg-black/60 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="settled-edit-confirm-title"
        >
          <div className="bg-apple-card rounded-[2rem] p-6 w-full max-w-sm shadow-apple-xl border border-apple-border/50 space-y-4">
            <div className="flex items-center gap-3 text-apple-blue">
              <div className="p-2.5 rounded-2xl bg-apple-blue/15">
                <Lock size={20} strokeWidth={2.5} aria-hidden="true" />
              </div>
              <h3 id="settled-edit-confirm-title" className="text-lg font-black text-apple-text">
                Settled Month
              </h3>
            </div>
            <p className="text-sm text-apple-textMuted leading-relaxed">
              This month is marked Settled. Are you sure you want to modify expenses in{' '}
              <strong className="text-apple-text">
                {formatMonthLabelFromKey(
                  getMonthKeyFromDate(
                    isDateInSettledMonth(editForm.purchase_date)
                      ? editForm.purchase_date
                      : editingExpense.purchase_date
                  )
                ) || 'this month'}
              </strong>
              ?
            </p>
            <div className="flex gap-3 pt-1">
              <button
                type="button"
                onClick={() => setConfirmSettledEditOpen(false)}
                disabled={isSavingEdit}
                className="flex-1 min-h-[44px] py-3 rounded-full font-bold text-sm bg-apple-bg text-apple-text active:scale-95 transition-all"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={performSaveEdit}
                disabled={isSavingEdit}
                className="flex-1 min-h-[44px] apple-btn-primary shadow-apple !py-3 !text-sm"
              >
                {isSavingEdit ? 'Saving...' : 'Save Anyway'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
