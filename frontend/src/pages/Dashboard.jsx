
import axios from 'axios';
import { useQuery } from '@tanstack/react-query';
import { PieChart, Pie, Cell, ResponsiveContainer } from 'recharts';
import { ArrowUpRight, ChevronRight, Wallet, Lock } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import { motion } from 'framer-motion';
import { useMember } from '../context/MemberContext';
import { useMonth } from '../context/MonthContext';
import AnimatedNumber from '../components/AnimatedNumber';
import DashboardSkeleton from '../components/DashboardSkeleton';
import MonthSelector from '../components/MonthSelector';
import { triggerHaptic } from '../utils/haptics';
import { useSettledMonths, formatMonthLabel } from '../utils/settledMonths';

const COLORS = ['#007AFF', '#34C759', '#FF9500', '#FF3B30', '#AF52DE', '#5856D6', '#FF2D55'];

export default function Dashboard() {
  const { activeMember } = useMember();
  const { activeMonth, activeYear } = useMonth();
  const navigate = useNavigate();
  const { isMonthSettled } = useSettledMonths();
  const isCurrentSettled = isMonthSettled(activeYear, activeMonth);

  const cacheKey = `homesplit_dashboard_${activeMember}_${activeMonth}_${activeYear}`;

  const { data: stats, isLoading: loading } = useQuery({
    queryKey: ['dashboard', activeMember, activeMonth, activeYear],
    queryFn: async () => {
      const response = await axios.get(`/api/reports/dashboard/${activeMember}?month=${activeMonth}&year=${activeYear}`);
      try {
        localStorage.setItem(cacheKey, JSON.stringify(response.data));
      } catch {
        // Ignore quota/storage errors silently
      }
      return response.data;
    },
    initialData: () => {
      try {
        const cached = localStorage.getItem(cacheKey);
        return cached ? JSON.parse(cached) : undefined;
      } catch {
        return undefined;
      }
    },
    initialDataUpdatedAt: 0,
    refetchInterval: 60000,
    refetchIntervalInBackground: false,
    enabled: !!activeMember && !!activeMonth && !!activeYear
  });

  if (loading || !stats) {
    return <DashboardSkeleton />;
  }

  const displayBalance = stats.memberTotalObligation !== undefined ? stats.memberTotalObligation : stats.memberBalance;
  const isOwed = displayBalance > 0.01;
  const owes = displayBalance < -0.01;
  const equalShare = stats.perPersonShare !== undefined ? stats.perPersonShare : 0;
  const houseTotal = stats.totalHouseExpense !== undefined ? stats.totalHouseExpense : stats.totalSharedExpense;
  
  const maxAmount = stats ? Math.max(...stats.memberSpending.map(m => parseFloat(m.amount))) : 0;

  return (
    <div className="px-5 md:px-8 pt-3 pb-8 space-y-8">
      {/* Month Selector */}
      <div className="flex flex-col items-center gap-2.5">
        <MonthSelector />
        {isCurrentSettled && (
          <div
            role="status"
            className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-apple-greenLight/60 border border-apple-green/30 text-apple-green text-xs font-bold"
          >
            <Lock size={12} strokeWidth={2.5} aria-hidden="true" />
            <span>{formatMonthLabel(activeYear, activeMonth)} Settled</span>
          </div>
        )}
      </div>

      {/* Responsive Desktop/Tablet Grid */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
        {/* Left Column: Wallet Card + Mini Stats */}
        <div className="md:col-span-5 space-y-4">
          {/* Wallet Card */}
          <div className={`wallet-card transition-all duration-500 ease-in-out ${owes ? 'bg-gradient-to-br from-[#FF3B30] to-[#E3261C]' : isOwed ? 'bg-gradient-to-br from-[#34C759] to-[#249B44]' : 'bg-gradient-to-br from-[#007AFF] to-[#0056B3]'}`}>
            <div className="absolute top-0 right-0 w-48 h-48 bg-white/20 rounded-full blur-3xl -mr-16 -mt-16 pointer-events-none"></div>
            <div className="absolute bottom-0 left-0 w-32 h-32 bg-black/10 rounded-full blur-2xl -ml-10 -mb-10 pointer-events-none"></div>
            
            <div className="relative z-10">
              <div className="flex justify-between items-start mb-6">
                <p className="text-white/90 font-medium text-sm tracking-wide uppercase">{activeMember}'s Balance</p>
                <div className="bg-white/20 backdrop-blur-md rounded-full p-2">
                  <Wallet size={16} className="text-white" aria-hidden="true" />
                </div>
              </div>
              
              <div className="flex items-baseline tabular-nums">
                <span className="text-3xl font-bold text-white/85">
                  {owes ? '-' : isOwed ? '+' : ''}₹
                </span>
                <h2 className="text-5xl font-black tracking-tighter tabular-nums">
                  <AnimatedNumber value={Math.abs(displayBalance)} />
                </h2>
              </div>
              
              <p className="text-white/95 font-bold text-sm mt-1">
                {owes ? 'You need to pay' : isOwed ? 'You will receive' : 'You are completely settled'}
              </p>

              <div className="grid grid-cols-2 gap-4 mt-8 pt-6 border-t border-white/20">
                <div>
                  <p className="text-white/75 text-[10px] font-bold uppercase tracking-widest">Total Contributed</p>
                  <p className="font-bold mt-1 text-lg"><AnimatedNumber value={stats.memberTotalSpent} prefix="₹" /></p>
                </div>
                <div>
                  <p className="text-white/75 text-[10px] font-bold uppercase tracking-widest">Your Equal Share</p>
                  <p className="font-bold mt-1 text-lg"><AnimatedNumber value={equalShare} prefix="₹" /></p>
                </div>
              </div>
            </div>
          </div>

          {/* Stats Mini Grid */}
          <div className="grid grid-cols-2 gap-4">
            <div className="apple-card !p-4 flex flex-col justify-center items-center text-center">
              <p className="text-xs font-bold text-apple-textMuted uppercase tracking-widest mb-1">House Total</p>
              <p className="text-xl font-black text-apple-text"><AnimatedNumber value={houseTotal} prefix="₹" /></p>
            </div>
            <div className="apple-card !p-4 flex flex-col justify-center items-center text-center">
              <p className="text-xs font-bold text-apple-textMuted uppercase tracking-widest mb-1">Your Contribution</p>
              <div className="flex items-end gap-1">
                <p className="text-xl font-black text-apple-text"><AnimatedNumber value={parseFloat(stats.contributionPercentage)} maxFractionDigits={1} /></p>
                <p className="text-sm font-bold text-apple-textMuted pb-[3px]">%</p>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: House Spending Split Chart */}
        <div className="md:col-span-7">
          <h3 className="text-xl font-bold text-apple-text tracking-tight mb-4">House Spending Split</h3>
          <button
            type="button"
            className="apple-card w-full text-left flex flex-col p-4 relative cursor-pointer active:scale-[0.99] transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue"
            onClick={() => {
              triggerHaptic('medium');
              navigate('/analytics');
            }}
          >
            {stats.memberSpending.some(m => m.amount > 0) ? (
              <>
                <div className="h-44 w-full relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={stats.memberSpending.filter(m => m.amount > 0)}
                        cx="50%"
                        cy="50%"
                        innerRadius={52}
                        outerRadius={68}
                        paddingAngle={4}
                        dataKey="amount"
                        stroke="none"
                        cornerRadius={6}
                        isAnimationActive={true}
                        animationBegin={100}
                        animationDuration={1000}
                      >
                        {stats.memberSpending.filter(m => m.amount > 0).map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-xs font-bold text-apple-textMuted uppercase tracking-widest">Total</span>
                    <span className="text-xl font-black text-apple-text"><AnimatedNumber value={stats.totalSharedExpense} prefix="₹" /></span>
                  </div>
                </div>
                
                <div className="w-full grid grid-cols-2 lg:grid-cols-3 gap-2.5 mt-4 pt-4 border-t border-apple-border/50">
                  {stats.memberSpending.filter(m => m.amount > 0).map((member, index) => {
                    const isHighest = parseFloat(member.amount) === maxAmount && maxAmount > 0;
                    const amount = parseFloat(member.amount);
                    const percentage = stats.totalSharedExpense > 0 ? Math.round((amount / stats.totalSharedExpense) * 100) : 0;
                    
                    return (
                      <motion.div 
                        key={member.name} 
                        initial={{ opacity: 0, scale: 0.95, y: 10 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        transition={{ delay: 0.3 + index * 0.06, duration: 0.35 }}
                        className={`flex flex-col p-2.5 rounded-2xl border transition-colors ${
                          isHighest 
                            ? 'bg-apple-blue/10 border-apple-blue/25' 
                            : 'bg-apple-bg/50 border-apple-border/40'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1.5 gap-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <div className={`shrink-0 rounded-full ${isHighest ? 'w-2.5 h-2.5' : 'w-2 h-2'}`} style={{ backgroundColor: COLORS[index % COLORS.length] }}></div>
                            <span className={`text-apple-text text-xs truncate ${isHighest ? 'font-bold' : 'font-semibold opacity-90'}`}>
                              {member.name}
                            </span>
                          </div>
                          {isHighest && <span className="shrink-0 text-[9px] bg-apple-blue/20 text-apple-blue font-black px-1.5 py-0.5 rounded-[4px] uppercase tracking-wider">Top</span>}
                        </div>
                        
                        <div className="flex items-end justify-between">
                          <span className={`text-apple-text tracking-tight ${isHighest ? 'font-black text-sm' : 'font-bold text-[13px] opacity-90'}`}>
                            <AnimatedNumber value={member.amount} prefix="₹" />
                          </span>
                          <span className="text-[10px] font-bold text-apple-textMuted bg-apple-card/60 border border-apple-border/50 px-1.5 py-0.5 rounded-md">
                            {percentage}%
                          </span>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="text-center py-8">
                <div className="w-16 h-16 bg-apple-bg rounded-full flex items-center justify-center mx-auto mb-3">
                  <ArrowUpRight size={24} className="text-apple-textMuted" aria-hidden="true" />
                </div>
                <p className="text-apple-textMuted font-medium">No expenses yet</p>
              </div>
            )}
          </button>
        </div>
      </div>

      {/* Recent Activity */}
      <div className="pb-4">
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-xl font-bold text-apple-text tracking-tight">Recent Activity</h3>
          <Link
            to="/history"
            className="text-apple-blue font-semibold text-sm flex items-center min-h-[44px] px-2 -mr-2 rounded-full group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue"
          >
            See All <ChevronRight size={16} className="ml-0.5 group-hover:translate-x-1 transition-transform" aria-hidden="true" />
          </Link>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {stats.recentExpenses.length === 0 ? (
            <div className="apple-card text-center py-8 text-apple-textMuted font-medium md:col-span-2">No recent activity.</div>
          ) : (
            stats.recentExpenses.slice(0, 4).map(expense => {
              const isMine = expense.member_name === activeMember;
              return (
                <div key={expense.id} className={`apple-card p-4 flex justify-between items-center ${isMine ? 'border border-apple-blue/20' : ''}`}>
                  <div className="flex items-center gap-4 min-w-0">
                    <div className={`h-12 w-12 shrink-0 rounded-2xl flex items-center justify-center text-lg font-black transition-colors duration-300 ${isMine ? 'bg-apple-blue text-white' : 'bg-apple-gray text-apple-text'}`}>
                      {expense.member_name.charAt(0)}
                    </div>
                    <div className="min-w-0">
                      <p className="font-bold text-apple-text text-base truncate">{expense.item_name}</p>
                      <p className="text-sm text-apple-textMuted font-medium mt-0.5 truncate">
                        {isMine ? 'You paid' : `${expense.member_name} paid`} • {format(new Date(expense.purchase_date), 'MMM d')}
                      </p>
                    </div>
                  </div>
                  <div className={`font-black text-lg tracking-tight shrink-0 ml-3 ${isMine ? 'text-apple-blue' : 'text-apple-text'}`}>
                    ₹{parseFloat(expense.amount).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
