import { useState } from 'react';
import axios from 'axios';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, Download, Lock, Unlock } from 'lucide-react';
import toast from 'react-hot-toast';
import { useMember } from '../context/MemberContext';
import { useMonth } from '../context/MonthContext';
import AnimatedNumber from '../components/AnimatedNumber';
import MonthSelector from '../components/MonthSelector';
import { triggerHaptic } from '../utils/haptics';
import { exportMonthlyPdf } from '../utils/pdfExport';
import { useSettledMonths, formatMonthLabel } from '../utils/settledMonths';

export default function Settlement() {
  const { activeMember } = useMember();
  const { activeMonth, activeYear } = useMonth();
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isTogglingSettled, setIsTogglingSettled] = useState(false);
  const queryClient = useQueryClient();
  const { isMonthSettled } = useSettledMonths();
  const isCurrentSettled = isMonthSettled(activeYear, activeMonth);
  const activeMonthLabel = formatMonthLabel(activeYear, activeMonth);

  const { data: report, isLoading: loading, isError, refetch } = useQuery({
    queryKey: ['settlement', activeMonth, activeYear],
    queryFn: async () => {
      const res = await axios.get(`/api/reports/settlement?month=${activeMonth}&year=${activeYear}`);
      return res.data;
    },
    enabled: !!activeMonth && !!activeYear
  });

  if (isError && !report) {
    return (
      <div className="px-5 pt-6 pb-12">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-8">
          <h1 className="text-3xl font-black text-apple-text tracking-tight">Settlement</h1>
          <MonthSelector className="self-start sm:self-auto" />
        </div>
        <div className="apple-card text-center py-10 space-y-4">
          <p className="text-sm font-semibold text-apple-textMuted">Unable to load settlement data right now.</p>
          <button
            type="button"
            onClick={() => refetch()}
            className="apple-btn-primary max-w-[180px] mx-auto min-h-[44px] !py-2.5 !text-sm"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (loading || !report) {
    return (
      <div className="px-5 pt-6 space-y-6 animate-pulse">
        <div className="flex justify-between items-center">
          <div>
            <div className="h-4 w-24 bg-apple-border rounded-md mb-2"></div>
            <div className="h-8 w-40 bg-apple-border rounded-lg"></div>
          </div>
          <div className="h-11 w-48 bg-apple-border rounded-full"></div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="h-32 w-full bg-apple-border rounded-[2rem]"></div>
          <div className="h-32 w-full bg-apple-border rounded-[2rem]"></div>
        </div>
        <div className="h-24 w-full bg-apple-border rounded-[1.5rem]"></div>
      </div>
    );
  }

  const sharedBalances = report.balances || [];
  const hasUnresolvedSharedBalances = sharedBalances.some(
    (b) => Math.abs(b.sharedBalance !== undefined ? b.sharedBalance : b.balance) > 0.01
  );
  const rentAmount = Number(report.monthlyRent || 0);
  const rentPerPerson = Number(report.rentPerPerson !== undefined ? report.rentPerPerson : (report.perPersonShare || 0));
  const sharedPerPerson = Number(report.sharedPerPerson || 0);

  const handleExportPdf = async () => {
    if (isExportingPdf) return;
    setIsExportingPdf(true);
    triggerHaptic('light');
    try {
      const expRes = await axios.get(`/api/expenses?month=${activeMonth}&year=${activeYear}`);
      await exportMonthlyPdf({
        month: activeMonth,
        year: activeYear,
        expenses: expRes.data,
        settlement: report,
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

  const handleToggleSettled = async () => {
    if (isTogglingSettled) return;
    setIsTogglingSettled(true);
    triggerHaptic('medium');
    try {
      await axios.put('/api/settled-months', {
        month: activeMonth,
        year: activeYear,
        settled: !isCurrentSettled,
      });
      queryClient.invalidateQueries({ queryKey: ['settled-months'] });
      queryClient.invalidateQueries({ queryKey: ['settings'] });
      try {
        if ('BroadcastChannel' in window) {
          const bc = new BroadcastChannel('homesplit_sync');
          bc.postMessage({ type: 'EXPENSE_MUTATED' });
          bc.close();
        }
      } catch {
        // Ignore BroadcastChannel errors
      }
      toast.success(!isCurrentSettled ? `${activeMonthLabel} marked Settled` : `${activeMonthLabel} unlocked`);
    } catch {
      triggerHaptic('error');
      toast.error('Failed to update month status');
    } finally {
      setIsTogglingSettled(false);
    }
  };

  return (
    <div className="px-5 md:px-8 pt-4 pb-16">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <div>
          <p className="text-sm font-semibold text-apple-textMuted uppercase tracking-widest">
            {activeMonthLabel}
          </p>
          <h1 className="text-3xl font-black text-apple-text tracking-tight mt-1">Settlement</h1>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap self-start sm:self-auto">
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
          <button
            type="button"
            onClick={handleToggleSettled}
            disabled={isTogglingSettled}
            aria-label={isCurrentSettled ? `Unlock ${activeMonthLabel}` : `Mark ${activeMonthLabel} as Settled`}
            className={`min-h-[44px] px-4 rounded-full border shadow-sm font-bold text-xs flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue ${
              isCurrentSettled
                ? 'bg-apple-greenLight/60 border-apple-green/30 text-apple-green'
                : 'bg-apple-card border-apple-border/60 text-apple-text'
            }`}
          >
            {isCurrentSettled ? (
              <>
                <Unlock size={15} strokeWidth={2.5} aria-hidden="true" />
                <span>{isTogglingSettled ? 'Updating...' : 'Unlock Month'}</span>
              </>
            ) : (
              <>
                <Lock size={15} strokeWidth={2.5} aria-hidden="true" />
                <span>{isTogglingSettled ? 'Updating...' : 'Mark as Settled'}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {isCurrentSettled && (
        <div
          role="status"
          className="mb-6 rounded-2xl bg-apple-greenLight/50 border border-apple-green/25 px-4 py-3 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Lock size={16} className="text-apple-green shrink-0" aria-hidden="true" />
            <span className="text-sm font-bold text-apple-text truncate">
              {activeMonthLabel} Settled
            </span>
          </div>
          <span className="text-xs font-semibold text-apple-textMuted shrink-0">
            Month locked
          </span>
        </div>
      )}

      {/* Separated Monthly Rent & Shared Expenses Summaries */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
        <div className="wallet-card bg-apple-card border border-apple-border/50">
          <div className="absolute top-0 right-0 w-48 h-48 bg-apple-blue/10 rounded-full blur-3xl -mr-16 -mt-16 pointer-events-none transition-colors duration-300"></div>
          <div className="flex items-center justify-between mb-3 relative z-10">
            <span className="text-[11px] font-bold text-apple-blue uppercase tracking-widest">Shared Expenses</span>
            <span className="text-[11px] font-semibold text-apple-textMuted">{report.shareCount || sharedBalances.length} active split</span>
          </div>
          <div className="grid grid-cols-2 gap-4 items-start relative z-10">
            <div>
              <p className="text-apple-textMuted text-xs font-bold uppercase tracking-wider">Total Shared</p>
              <p className="text-2xl font-black mt-1 text-apple-text"><AnimatedNumber value={report.totalSharedExpense} prefix="₹" /></p>
            </div>
            <div>
              <p className="text-apple-textMuted text-xs font-bold uppercase tracking-wider">Per Person</p>
              <p className="text-2xl font-black mt-1 text-apple-text"><AnimatedNumber value={sharedPerPerson} prefix="₹" /></p>
            </div>
          </div>
        </div>

        <div className="apple-card !p-6 border border-apple-border/50 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-bold text-apple-textMuted uppercase tracking-widest">Monthly Rent (Fixed)</span>
            <span className="text-[11px] font-semibold text-apple-textMuted">Separate from P2P</span>
          </div>
          <div className="grid grid-cols-2 gap-4 items-start">
            <div>
              <p className="text-apple-textMuted text-xs font-bold uppercase tracking-wider">Total Rent</p>
              <p className="text-2xl font-black mt-1 text-apple-text"><AnimatedNumber value={rentAmount} prefix="₹" /></p>
            </div>
            <div>
              <p className="text-apple-textMuted text-xs font-bold uppercase tracking-wider">Rent / Person</p>
              <p className="text-2xl font-black mt-1 text-apple-text"><AnimatedNumber value={rentPerPerson} prefix="₹" /></p>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-6">
          <h2 className="text-xl font-bold text-apple-text tracking-tight mb-4">How to settle shared expenses</h2>
          <div className="space-y-3.5">
            {report.suggestions.length === 0 && !hasUnresolvedSharedBalances ? (
              <div className="apple-card text-center py-8 flex flex-col items-center justify-center text-apple-green bg-apple-greenLight/40 border border-apple-green/20">
                <div className="h-14 w-14 bg-apple-green/20 rounded-full flex items-center justify-center mb-3">
                  <CheckCircle2 size={28} className="text-apple-green" aria-hidden="true" />
                </div>
                <p className="font-bold text-lg text-apple-text">
                  {report.totalSharedExpense === 0 ? 'No shared expenses yet' : 'Shared expenses settled!'}
                </p>
                <p className="text-sm text-apple-textMuted font-medium mt-1 px-4">
                  {rentAmount > 0
                    ? `No peer-to-peer reimbursements needed. Monthly rent (₹${Math.round(rentPerPerson).toLocaleString('en-IN')}/person) is tracked separately.`
                    : 'No one owes anything this month.'}
                </p>
              </div>
            ) : report.suggestions.length === 0 ? (
              <div className="apple-card text-center py-6 text-apple-textMuted font-medium text-sm">
                Unresolved balances exist — check individual member balances.
              </div>
            ) : (
              report.suggestions.map((s, i) => {
                const isMe = s.from === activeMember || s.to === activeMember;
                return (
                  <div key={i} className={`apple-card !p-4 sm:!p-5 flex items-center justify-between gap-3 border-l-4 ${isMe ? 'border-l-apple-blue shadow-apple-lg' : 'border-l-apple-border/50 opacity-85'}`}>
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span className={`font-black text-base truncate ${s.from === activeMember ? 'text-apple-red' : 'text-apple-text'}`}>
                        {s.from === activeMember ? 'You' : s.from}
                      </span>
                      <div className="flex items-center text-apple-textMuted bg-apple-bg px-2 py-1 rounded-full shrink-0" aria-label="pays">
                        <ArrowRight size={15} strokeWidth={3} aria-hidden="true" />
                      </div>
                      <span className={`font-black text-base truncate ${s.to === activeMember ? 'text-apple-green' : 'text-apple-text'}`}>
                        {s.to === activeMember ? 'You' : s.to}
                      </span>
                    </div>
                    <div className={`font-black px-3.5 py-2 rounded-xl tracking-tight whitespace-nowrap shrink-0 transition-colors duration-300 ${isMe ? 'bg-apple-blue text-white' : 'bg-apple-gray text-apple-text'}`}>
                      ₹{s.amount.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="lg:col-span-6">
          <h2 className="text-xl font-bold text-apple-text tracking-tight mb-4">Shared Expense Balances</h2>
          <div className="space-y-3 pb-8">
            {sharedBalances.map(b => {
              const isMe = b.member === activeMember;
              const bal = b.sharedBalance !== undefined ? b.sharedBalance : b.balance;
              const memberRent = b.rentShare !== undefined ? b.rentShare : rentPerPerson;
              return (
                <div key={b.member} className={`apple-card !p-4 flex justify-between items-center gap-3 ${isMe ? 'ring-2 ring-apple-blue/20 bg-apple-blueLight/5' : ''}`}>
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className={`h-12 w-12 shrink-0 rounded-2xl flex items-center justify-center font-black text-lg tracking-tight transition-colors duration-300 ${isMe ? 'bg-apple-blue text-white shadow-sm' : 'bg-apple-gray text-apple-text'}`}>
                      {b.member.substring(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="font-bold text-apple-text text-base truncate">{isMe ? 'You' : b.member}</p>
                      <p className="text-xs text-apple-textMuted font-medium mt-0.5 truncate">
                        Paid: ₹{b.spent.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                        {memberRent > 0 ? ` • Rent: ₹${Math.round(memberRent).toLocaleString('en-IN')}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="text-right flex flex-col items-end shrink-0">
                    {bal > 0.01 ? (
                      <div className="text-apple-green font-black text-lg tracking-tight">
                        +₹{bal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                      </div>
                    ) : bal < -0.01 ? (
                      <div className="text-apple-red font-black text-lg tracking-tight">
                        -₹{Math.abs(bal).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                      </div>
                    ) : (
                      <div className="text-apple-textMuted font-black text-lg tracking-tight">
                        ₹0
                      </div>
                    )}
                    <div className={`text-[10px] uppercase font-bold tracking-widest mt-1 px-2 py-0.5 rounded-md ${
                      bal > 0.01 ? 'bg-apple-greenLight text-apple-green' : 
                      bal < -0.01 ? 'bg-apple-redLight text-apple-red' : 
                      'bg-apple-bg text-apple-textMuted'
                    }`}>
                      {b.status}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
