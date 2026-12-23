import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { Loader2, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts';

interface RunOptions {
  /** Minimum visible duration in ms so fast local/IndexedDB writes still show clear feedback. */
  minDelayMs?: number;
}

interface ActionLoadingContextValue {
  isBusy: boolean;
  label: string;
  runWithLoading: <T>(
    label: string,
    action: () => Promise<T>,
    options?: RunOptions
  ) => Promise<T>;
}

const DEFAULT_MIN_DELAY_MS = 600;

const ActionLoadingContext = createContext<ActionLoadingContextValue | null>(null);

export const ActionLoadingProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [label, setLabel] = useState('Chargement des données…');
  const [activeCount, setActiveCount] = useState(0);
  const countRef = useRef(0);
  const isOnline = useOnlineStatus();

  const runWithLoading = useCallback(
    async <T,>(
      nextLabel: string,
      action: () => Promise<T>,
      options?: RunOptions
    ): Promise<T> => {
      const minDelayMs = options?.minDelayMs ?? DEFAULT_MIN_DELAY_MS;
      const startedAt = Date.now();
      countRef.current += 1;
      setActiveCount(countRef.current);
      setLabel(nextLabel);

      try {
        const result = await action();
        const elapsed = Date.now() - startedAt;
        if (elapsed < minDelayMs) {
          await new Promise((resolve) => window.setTimeout(resolve, minDelayMs - elapsed));
        }
        return result;
      } catch (err) {
        const elapsed = Date.now() - startedAt;
        if (elapsed < Math.min(minDelayMs, 350)) {
          await new Promise((resolve) =>
            window.setTimeout(resolve, Math.min(minDelayMs, 350) - elapsed)
          );
        }
        throw err;
      } finally {
        countRef.current = Math.max(0, countRef.current - 1);
        setActiveCount(countRef.current);
      }
    },
    []
  );

  const value = useMemo<ActionLoadingContextValue>(
    () => ({
      isBusy: activeCount > 0,
      label,
      runWithLoading,
    }),
    [activeCount, label, runWithLoading]
  );

  return (
    <ActionLoadingContext.Provider value={value}>
      {children}
      {activeCount > 0 && (
        <div
          role="status"
          aria-live="polite"
          aria-busy="true"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4"
        >
          <div className="w-full max-w-xs rounded-2xl bg-white dark:bg-[#1B1C1E] border border-[#C3C6CE]/70 dark:border-[#43474D] px-6 py-5 shadow-xl flex flex-col items-center text-center gap-3">
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center ${
                isOnline
                  ? 'bg-[#EAF6F1] dark:bg-[#002E21]'
                  : 'bg-[#FFEFD6] dark:bg-[#8A6400]/30'
              }`}
            >
              {isOnline ? (
                <Loader2 className="w-5 h-5 animate-spin text-[#1B7A5E] dark:text-[#81D7B6]" />
              ) : (
                <WifiOff className="w-5 h-5 text-[#7B5900] dark:text-[#FFE9C6]" />
              )}
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[#0F2942] dark:text-white">{label}</p>
              <p className="text-xs text-[#74777E] dark:text-[#8D9198]">
                {isOnline
                  ? 'Veuillez patienter un instant…'
                  : 'Enregistrement en local · synchro au retour d’internet.'}
              </p>
            </div>
          </div>
        </div>
      )}
    </ActionLoadingContext.Provider>
  );
};

export function useActionLoading(): ActionLoadingContextValue {
  const ctx = useContext(ActionLoadingContext);
  if (!ctx) {
    return {
      isBusy: false,
      label: '',
      runWithLoading: async (_label, action) => action(),
    };
  }
  return ctx;
}
