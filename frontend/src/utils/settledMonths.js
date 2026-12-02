import axios from 'axios';
import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';

export function formatMonthKey(year, month) {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function getMonthKeyFromDate(dateValue) {
  if (!dateValue) return '';
  if (typeof dateValue === 'string') {
    const match = dateValue.match(/^(\d{4})-(\d{2})/);
    if (match) return `${match[1]}-${match[2]}`;
  }
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return '';
  return format(d, 'yyyy-MM');
}

export function formatMonthLabel(year, month) {
  const y = Number(year);
  const m = Number(month);
  if (!Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) return '';
  return format(new Date(y, m - 1, 1), 'MMMM yyyy');
}

export function formatMonthLabelFromKey(monthKey) {
  if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return '';
  const [y, m] = monthKey.split('-').map(Number);
  return formatMonthLabel(y, m);
}

export function useSettledMonths() {
  const query = useQuery({
    queryKey: ['settled-months'],
    queryFn: async () => {
      const res = await axios.get('/api/settled-months');
      return Array.isArray(res.data?.settledMonths) ? res.data.settledMonths : [];
    },
    staleTime: 1000 * 30,
  });

  const settledMonths = query.data || [];

  const isMonthSettled = (year, month) => {
    const key = formatMonthKey(year, month);
    return settledMonths.includes(key);
  };

  const isDateInSettledMonth = (dateValue) => {
    const key = getMonthKeyFromDate(dateValue);
    return Boolean(key && settledMonths.includes(key));
  };

  return {
    ...query,
    settledMonths,
    isMonthSettled,
    isDateInSettledMonth,
  };
}
