import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || "Une erreur inattendue s'est produite.",
    };
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#FAF9FB] dark:bg-[#121315] text-[#1B1C1E] dark:text-[#E3E2E4]">
        <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#1B1C1E] border border-[#C3C6CE]/70 dark:border-[#43474D] p-6 space-y-4">
          <div className="flex items-center gap-3 text-[#BA1A1A] dark:text-[#FFB4AB]">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <h1 className="text-lg font-semibold">Interruption de l’affichage</h1>
          </div>
          <p className="text-sm text-[#43474D] dark:text-[#C3C6CE] break-words">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0F2942] dark:bg-[#B0C9E8] text-white dark:text-[#19324B] px-4 py-2.5 text-sm font-semibold min-h-[44px]"
          >
            <RefreshCw className="w-4 h-4" />
            Recharger MyCash
          </button>
        </div>
      </div>
    );
  }
}
