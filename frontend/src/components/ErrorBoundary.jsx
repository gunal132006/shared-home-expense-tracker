import { Component } from 'react';
import { AlertTriangle, RefreshCw, Home } from 'lucide-react';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, errorInfo) {
    console.error('[ErrorBoundary] Caught rendering error:', error, errorInfo);
  }

  componentDidUpdate(prevProps) {
    if (this.state.hasError && this.props.resetKey !== prevProps.resetKey) {
      this.setState({ hasError: false });
    }
  }

  handleReload = () => {
    window.location.reload();
  };

  handleGoHome = () => {
    this.setState({ hasError: false });
    if (typeof this.props.onGoHome === 'function') {
      this.props.onGoHome();
    } else {
      window.location.assign('/');
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        className="min-h-[70dvh] w-full flex items-center justify-center px-5 pt-[calc(env(safe-area-inset-top,0px)+1.5rem)] pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)]"
      >
        <div className="apple-card w-full max-w-md p-7 text-center space-y-5 border border-apple-border/60 shadow-apple-xl">
          <div className="w-16 h-16 rounded-2xl bg-apple-red/15 text-apple-red flex items-center justify-center mx-auto">
            <AlertTriangle size={30} strokeWidth={2.2} aria-hidden="true" />
          </div>

          <div className="space-y-2">
            <h1 className="text-2xl font-black text-apple-text tracking-tight">
              Something went wrong
            </h1>
            <p className="text-sm font-medium text-apple-textMuted leading-relaxed">
              Your household data is safe. Reload the app or return to Home to continue.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <button
              type="button"
              onClick={this.handleReload}
              className="apple-btn-primary flex-1 min-h-[48px] !py-3 !text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue"
            >
              <RefreshCw size={18} strokeWidth={2.5} aria-hidden="true" />
              <span>Tap to Reload</span>
            </button>
            <button
              type="button"
              onClick={this.handleGoHome}
              className="apple-btn-secondary flex-1 min-h-[48px] !py-3 !text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-apple-blue"
            >
              <Home size={18} strokeWidth={2.5} aria-hidden="true" />
              <span>Go to Home</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
