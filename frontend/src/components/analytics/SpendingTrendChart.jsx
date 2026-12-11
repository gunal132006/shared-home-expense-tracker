import { useMemo } from 'react';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { motion } from 'framer-motion';
import { format } from 'date-fns';

function formatYAxisTick(value) {
  if (value >= 1000) {
    const k = value / 1000;
    const formatted = Number.isInteger(k) ? String(k) : String(parseFloat(k.toFixed(1)));
    return `₹${formatted}k`;
  }
  return `₹${Math.round(value)}`;
}

function computeNiceYAxisTicks(maxValue, targetIntervals = 5) {
  if (!Number.isFinite(maxValue) || maxValue <= 0) {
    return [0];
  }

  const rawStep = maxValue / targetIntervals;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const residual = rawStep / magnitude;
  const niceMultiplier = [1, 2, 2.5, 5, 10].find((m) => m >= residual) ?? 10;
  const step = niceMultiplier * magnitude;
  const top = Math.ceil(maxValue / step) * step;

  const ticks = [];
  const seenLabels = new Set();
  for (let v = 0; v <= top + step * 0.001; v += step) {
    const rounded = Math.round(v * 100) / 100;
    const label = formatYAxisTick(rounded);
    if (!seenLabels.has(label)) {
      seenLabels.add(label);
      ticks.push(rounded);
    }
  }
  return ticks;
}

export default function SpendingTrendChart({ expenses, activeMonth, activeYear }) {
  const { chartData, yTicks } = useMemo(() => {
    const daysInMonth = new Date(activeYear, activeMonth, 0).getDate();
    const dailyMap = {};

    for (let i = 1; i <= daysInMonth; i++) {
      dailyMap[i] = 0;
    }

    let lastExpenseDay = 0;
    expenses.forEach(exp => {
      const day = new Date(exp.purchase_date).getDate();
      if (day >= 1 && day <= daysInMonth) {
        dailyMap[day] += parseFloat(exp.amount);
        if (day > lastExpenseDay) lastExpenseDay = day;
      }
    });

    const now = new Date();
    const isCurrentMonth =
      activeYear === now.getFullYear() && activeMonth === now.getMonth() + 1;

    let cutoffDay = daysInMonth;
    if (expenses.length > 0) {
      cutoffDay = isCurrentMonth
        ? Math.min(daysInMonth, Math.max(now.getDate(), lastExpenseDay))
        : lastExpenseDay;
      cutoffDay = Math.min(daysInMonth, Math.max(2, cutoffDay));
    }

    let cumulative = 0;
    const data = [];
    for (let day = 1; day <= cutoffDay; day++) {
      cumulative += dailyMap[day];
      data.push({
        day,
        date: format(new Date(activeYear, activeMonth - 1, day), 'MMM d'),
        daily: dailyMap[day],
        cumulative
      });
    }

    return {
      chartData: data,
      yTicks: computeNiceYAxisTicks(cumulative, 5)
    };
  }, [expenses, activeMonth, activeYear]);

  const yDomainMax = yTicks[yTicks.length - 1] || 0;

  return (
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.3, duration: 0.5 }}
      className="min-w-0"
    >
      <h3 className="text-xl font-bold text-apple-text tracking-tight mb-3">Cumulative Spending</h3>
      <div className="apple-card h-64 p-4 pl-2">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={chartData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="colorCumulative" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#007AFF" stopOpacity={0.3}/>
                <stop offset="95%" stopColor="#007AFF" stopOpacity={0}/>
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(142,142,147,0.16)" />
            <XAxis 
              dataKey="day" 
              axisLine={false} 
              tickLine={false} 
              tick={{ fill: '#8E8E93', fontSize: 10, fontWeight: 'bold' }} 
              interval="preserveStartEnd"
              minTickGap={24}
            />
            <YAxis 
              width={44}
              ticks={yTicks}
              domain={[0, yDomainMax]}
              axisLine={false} 
              tickLine={false} 
              tick={{ fill: '#8E8E93', fontSize: 10, fontWeight: 'bold' }} 
              tickFormatter={formatYAxisTick}
            />
            <Tooltip 
              contentStyle={{ borderRadius: '12px', border: 'none', backgroundColor: 'rgba(28,28,30,0.8)', backdropFilter: 'blur(10px)', color: '#fff', boxShadow: '0 8px 24px rgba(0,0,0,0.2)' }}
              itemStyle={{ color: '#007AFF', fontWeight: 'bold' }}
              labelStyle={{ color: '#8E8E93', fontWeight: 'bold', marginBottom: '4px' }}
              labelFormatter={(label, payload) => payload?.[0]?.payload?.date || label}
              formatter={(value) => [`₹${value.toLocaleString('en-IN')}`, 'Total']}
            />
            <Area 
              type="monotone" 
              dataKey="cumulative" 
              stroke="#007AFF" 
              strokeWidth={3}
              fillOpacity={1} 
              fill="url(#colorCumulative)" 
              animationDuration={1500}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </motion.div>
  );
}
