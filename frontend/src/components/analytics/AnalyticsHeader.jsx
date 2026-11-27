import { ChevronLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import { motion } from 'framer-motion';
import MonthSelector from '../MonthSelector';

export default function AnalyticsHeader({ activeMonth, activeYear }) {
  const navigate = useNavigate();

  return (
    <motion.div 
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.1, duration: 0.35 }}
      className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6"
    >
      <div className="flex items-center gap-2">
        <button 
          type="button"
          onClick={() => navigate(-1)} 
          aria-label="Go back"
          className="min-w-[44px] min-h-[44px] -ml-2 rounded-full flex items-center justify-center hover:bg-apple-card active:scale-90 transition-all text-apple-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue"
        >
          <ChevronLeft size={24} aria-hidden="true" />
        </button>
        <h1 className="text-2xl font-black text-apple-text tracking-tight">
          {format(new Date(activeYear, activeMonth - 1), 'MMMM yyyy')} Analytics
        </h1>
      </div>
      <MonthSelector className="self-start sm:self-auto" />
    </motion.div>
  );
}
