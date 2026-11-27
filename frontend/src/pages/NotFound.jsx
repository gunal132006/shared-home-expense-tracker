import { Link } from 'react-router-dom';
import { Home, Compass } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="px-5 py-16 flex flex-col items-center justify-center text-center max-w-md mx-auto">
      <div className="w-16 h-16 rounded-3xl bg-apple-blue/15 text-apple-blue flex items-center justify-center mb-5">
        <Compass size={32} aria-hidden="true" />
      </div>
      <h1 className="text-3xl font-black text-apple-text tracking-tight mb-2">Page Not Found</h1>
      <p className="text-sm font-medium text-apple-textMuted mb-8 leading-relaxed">
        The page you requested does not exist in HomeSplit.
      </p>
      <Link
        to="/"
        className="apple-btn-primary max-w-[220px] min-h-[48px] text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue"
      >
        <Home size={18} aria-hidden="true" />
        <span>Back to Dashboard</span>
      </Link>
    </div>
  );
}
