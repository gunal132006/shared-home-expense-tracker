import { ChevronLeft, ChevronRight } from 'lucide-react';
import { format } from 'date-fns';
import { useMonth } from '../context/MonthContext';
import { triggerHaptic } from '../utils/haptics';

export default function MonthSelector({ className = '' }) {
  const { activeMonth, setActiveMonth, activeYear, setActiveYear } = useMonth();

  const handlePrevMonth = () => {
    triggerHaptic('light');
    if (activeMonth === 1) {
      setActiveMonth(12);
      setActiveYear(activeYear - 1);
    } else {
      setActiveMonth(activeMonth - 1);
    }
  };

  const handleNextMonth = () => {
    triggerHaptic('light');
    if (activeMonth === 12) {
      setActiveMonth(1);
      setActiveYear(activeYear + 1);
    } else {
      setActiveMonth(activeMonth + 1);
    }
  };

  return (
    <div
      className={`flex items-center justify-between bg-apple-card/85 backdrop-blur-md rounded-full px-2 py-1 shadow-sm border border-apple-border/50 min-w-[210px] max-w-[230px] transition-colors duration-300 ${className}`}
      role="group"
      aria-label="Select month"
    >
      <button
        type="button"
        onClick={handlePrevMonth}
        aria-label="Previous month"
        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-apple-textMuted hover:text-apple-text active:scale-90 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue"
      >
        <ChevronLeft size={20} aria-hidden="true" />
      </button>
      <span className="font-bold text-sm tracking-wide text-apple-text px-2 select-none">
        {format(new Date(activeYear, activeMonth - 1), 'MMM yyyy')}
      </span>
      <button
        type="button"
        onClick={handleNextMonth}
        aria-label="Next month"
        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-apple-textMuted hover:text-apple-text active:scale-90 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue"
      >
        <ChevronRight size={20} aria-hidden="true" />
      </button>
    </div>
  );
}
