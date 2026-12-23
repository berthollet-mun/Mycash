/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  BarChart3,
  CheckCircle2,
  HandCoins,
  Home,
  List,
  LogOut,
  Monitor,
  Moon,
  Plus,
  Settings,
  Sun,
  Target,
  Wallet as WalletIcon,
  X,
} from 'lucide-react';
import { useActionLoading } from './components/ActionLoadingProvider.tsx';
import { AuthLanding } from './components/AuthLanding.tsx';
import { OnboardingFlow } from './components/OnboardingFlow.tsx';
import { QuickAddModal, QuickAddTab } from './components/QuickAddModal.tsx';
import { ActivitiesView } from './components/views/ActivitiesView.tsx';
import { BudgetsView } from './components/views/BudgetsView.tsx';
import { DebtsView } from './components/views/DebtsView.tsx';
import { HomeView } from './components/views/HomeView.tsx';
import { ReportsView } from './components/views/ReportsView.tsx';
import { SettingsView } from './components/views/SettingsView.tsx';
import { WalletsView } from './components/views/WalletsView.tsx';
import { Button, ConfirmModal, OfflineIndicator, PWAInstallButton } from './components/ui/Primitives.tsx';
import { ThemePreference } from './domain/types.ts';
import {
  initAuth,
  reauthorizeWorkspace,
  signInWithGoogle,
  signOutSafely,
  testConnection,
} from './firebase/firebase.ts';
import { useTheme } from './hooks/useTheme.ts';
import {
  UserFinancialSnapshot,
  ensureUserProfile,
  subscribeUserData,
  updateSettings,
} from './services/db.ts';

type AppView =
  | 'home'
  | 'activities'
  | 'wallets'
  | 'debts'
  | 'budgets'
  | 'reports'
  | 'settings';

const NAV_ITEMS: Array<{
  id: AppView;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', label: 'Accueil', shortLabel: 'Accueil', icon: Home },
  { id: 'activities', label: 'Activités', shortLabel: 'Activités', icon: List },
  { id: 'wallets', label: 'Portefeuilles', shortLabel: 'Comptes', icon: WalletIcon },
  { id: 'debts', label: 'Dettes & Créances', shortLabel: 'Dettes', icon: HandCoins },
  { id: 'budgets', label: 'Budgets & Épargne', shortLabel: 'Budgets', icon: Target },
  { id: 'reports', label: 'Rapports', shortLabel: 'Rapports', icon: BarChart3 },
  { id: 'settings', label: 'Paramètres', shortLabel: 'Profil', icon: Settings },
];

const VIEW_TITLES: Record<AppView, string> = {
  home: 'Tableau de bord',
  activities: 'Activités',
  wallets: 'Portefeuilles',
  debts: 'Dettes & Créances',
  budgets: 'Budgets & Épargne',
  reports: 'Rapports & Exports',
  settings: 'Paramètres',
};

function createEmptySnapshot(): UserFinancialSnapshot {
  return {
    profile: null,
    settings: null,
    wallets: [],
    categories: [],
    contacts: [],
    transactions: [],
    debts: [],
    debtPayments: [],
    budgets: [],
    exchangeRates: [],
    savingsGoals: [],
    goalContributions: [],
    recurringTemplates: [],
    auditLogs: [],
    pendingTxIds: new Set<string>(),
  };
}

function formatErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('popup-closed-by-user')) {
    return 'Connexion annulée avant la fin de l’autorisation Google.';
  }
  if (raw.includes('popup-blocked')) {
    return 'La fenêtre de connexion Google a été bloquée par le navigateur.';
  }
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string };
      if (parsed.error) return parsed.error;
    } catch {
      // fall through
    }
  }
  return raw;
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [profileLoading, setProfileLoading] = useState(false);
  const [snapshot, setSnapshot] = useState<UserFinancialSnapshot>(() => createEmptySnapshot());
  const [activeView, setActiveView] = useState<AppView>('home');

  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddTab, setQuickAddTab] = useState<QuickAddTab>('expense');
  const [workspaceConsentOpen, setWorkspaceConsentOpen] = useState(false);
  const [workspaceConsentBusy, setWorkspaceConsentBusy] = useState(false);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const { runWithLoading } = useActionLoading();
  const { theme, setTheme } = useTheme(snapshot.settings?.theme ?? 'system');

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Non-blocking startup connectivity check
  useEffect(() => {
    testConnection().catch(() => undefined);
  }, []);

  // Auth listener
  useEffect(() => {
    const unsubscribe = initAuth((nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setSnapshot(createEmptySnapshot());
        setActiveView('home');
        setQuickAddOpen(false);
      }
    });
    return unsubscribe;
  }, []);

  // Ensure profile + live Firestore subscription isolated strictly per UID
  useEffect(() => {
    if (!user) {
      setProfileLoading(false);
      return;
    }

    let cancelled = false;
    let unsubData: (() => void) | null = null;
    setProfileLoading(true);
    setSnapshot(createEmptySnapshot());

    const start = async () => {
      try {
        const profile = await ensureUserProfile(
          user.uid,
          user.displayName || '',
          user.email || ''
        );
        if (cancelled) return;
        setSnapshot((prev) => ({ ...prev, profile }));
      } catch (err) {
        if (!cancelled) {
          showToast(formatErrorMessage(err));
        }
      } finally {
        if (!cancelled) {
          setProfileLoading(false);
        }
      }

      if (cancelled) return;
      unsubData = subscribeUserData(
        user.uid,
        (partial) => {
          if (cancelled) return;
          setSnapshot((prev) => ({ ...prev, ...partial }));
        },
        (err) => {
          if (!cancelled) {
            showToast(`Erreur de synchronisation : ${formatErrorMessage(err)}`);
          }
        }
      );
    };

    start();

    return () => {
      cancelled = true;
      if (unsubData) unsubData();
    };
  }, [user, showToast]);

  const handleSignIn = useCallback(async () => {
    setAuthNotice(null);
    setIsSigningIn(true);
    try {
      await runWithLoading('Connexion à votre compte Google…', async () => {
        const { user: signedInUser } = await signInWithGoogle();
        setUser(signedInUser);
        setAuthReady(true);
      });
    } catch (err) {
      setAuthNotice(formatErrorMessage(err));
    } finally {
      setIsSigningIn(false);
    }
  }, [runWithLoading]);

  const handleRequireReauth = useCallback(async () => {
    setWorkspaceConsentOpen(true);
  }, []);

  const handleConfirmWorkspaceAuth = useCallback(async () => {
    setWorkspaceConsentBusy(true);
    try {
      await runWithLoading('Autorisation Google Workspace…', async () => {
        const token = await reauthorizeWorkspace();
        if (!token) {
          throw new Error('Aucun jeton Google Workspace reçu. Veuillez réessayer.');
        }
      });
      setWorkspaceConsentOpen(false);
      showToast('Google Workspace autorisé. Vous pouvez maintenant relancer votre action.');
    } catch (err) {
      showToast(formatErrorMessage(err));
    } finally {
      setWorkspaceConsentBusy(false);
    }
  }, [runWithLoading, showToast]);

  const handleSignOut = useCallback(
    async (purgeCache: boolean) => {
      try {
        await runWithLoading(
          purgeCache ? 'Déconnexion et purge du cache local…' : 'Déconnexion en cours…',
          async () => {
            await signOutSafely(purgeCache);
          }
        );
        setSnapshot(createEmptySnapshot());
        setUser(null);
        setActiveView('home');
        setQuickAddOpen(false);
        if (purgeCache) {
          showToast('Déconnecté et cache local purgé.');
        }
      } catch (err) {
        showToast(formatErrorMessage(err));
      }
    },
    [runWithLoading, showToast]
  );

  const openQuickAdd = useCallback((tab: QuickAddTab) => {
    setQuickAddTab(tab);
    setQuickAddOpen(true);
  }, []);

  const navigateTo = useCallback((view: AppView) => {
    setActiveView(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const cycleTheme = useCallback(() => {
    const order: ThemePreference[] = ['light', 'dark', 'system'];
    const next = order[(order.indexOf(theme) + 1) % order.length];
    setTheme(next);
    if (user) {
      updateSettings(user.uid, { theme: next }).catch(() => undefined);
    }
  }, [theme, setTheme, user]);

  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor;
  const themeLabel =
    theme === 'dark' ? 'Thème sombre' : theme === 'light' ? 'Thème clair' : 'Thème système';

  const pendingCount = snapshot.pendingTxIds.size;

  // Loading state while auth initializes
  if (!authReady || (user && profileLoading && !snapshot.profile)) {
    return (
      <div className="min-h-screen bg-[#FAF9FB] dark:bg-[#121315] text-[#0F2942] dark:text-[#E3E2E4] flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <p className="font-display text-2xl font-bold tracking-tight">MyCash</p>
          <p className="text-sm text-[#43474D] dark:text-[#C3C6CE]">Chargement de votre espace…</p>
        </div>
      </div>
    );
  }

  // Signed out landing
  if (!user) {
    return (
      <AuthLanding
        onSignIn={handleSignIn}
        isSigningIn={isSigningIn}
        notice={authNotice}
      />
    );
  }

  // First-time onboarding
  if (snapshot.profile && !snapshot.profile.onboardingCompleted) {
    return (
      <OnboardingFlow
        uid={user.uid}
        initialName={snapshot.profile.displayName || user.displayName || ''}
        onComplete={() => {
          showToast('Bienvenue ! Vos portefeuilles initiaux sont prêts.');
        }}
      />
    );
  }

  const ownerName = snapshot.profile?.displayName || user.displayName || 'Utilisateur';
  const userEmail = user.email || snapshot.settings?.notificationEmail || '';
  const assistantEnabled = snapshot.settings?.assistantEnabled ?? true;
  const displayCurrencyMode = snapshot.settings?.displayCurrencyMode ?? 'separate';
  const overdraftPolicy = snapshot.settings?.overdraftPolicy ?? 'warn';

  const secondaryMobileViews: AppView[] = ['wallets', 'debts', 'budgets'];

  return (
    <div className="min-h-[100dvh] bg-[#FAF9FB] dark:bg-[#121315] text-[#1B1C1E] dark:text-[#E3E2E4] flex mc-page-shell">
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-[248px] lg:shrink-0 lg:sticky lg:top-0 lg:h-[100dvh] bg-white dark:bg-[#1B1C1E] border-r border-[#EFEDF0] dark:border-[#292A2C]">
        <div className="px-6 py-5 flex items-center justify-between border-b border-[#EFEDF0] dark:border-[#292A2C]">
          <span className="font-display text-xl font-bold tracking-tight text-[#0F2942] dark:text-white whitespace-nowrap shrink-0">
            MyCash
          </span>
          <span className="text-[11px] font-medium text-[#74777E] dark:text-[#8D9198]">
            USD · CDF
          </span>
        </div>

        <div className="px-4 pt-4">
          <Button
            variant="emerald"
            className="w-full"
            onClick={() => openQuickAdd('expense')}
          >
            <Plus className="w-4 h-4" />
            Ajouter
          </Button>
        </div>

        <nav aria-label="Navigation principale" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium cursor-pointer mc-press ${
                  active
                    ? 'bg-[#E9F1FF] text-[#0F2942] font-semibold dark:bg-[#0F2942]/80 dark:text-[#D1E4FF]'
                    : 'text-[#43474D] dark:text-[#C3C6CE] hover:bg-[#F5F3F5] dark:hover:bg-[#292A2C]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#EFEDF0] dark:border-[#292A2C] space-y-3">
          <PWAInstallButton compact />
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#0F2942] dark:text-white truncate">
                {ownerName}
              </p>
              <p className="text-[11px] text-[#74777E] dark:text-[#8D9198] truncate">
                {userEmail}
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigateTo('settings')}
              aria-label="Déconnexion ou paramètres"
              title="Paramètres et déconnexion"
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-[#43474D] dark:text-[#C3C6CE] hover:bg-[#F5F3F5] dark:hover:bg-[#292A2C] cursor-pointer mc-press"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main area */}
      <div className="flex-1 min-w-0 w-full flex flex-col">
        {/* Top bar */}
        <header className="sticky top-0 z-30 w-full max-w-full bg-[#FAF9FB]/95 dark:bg-[#121315]/95 backdrop-blur-md border-b border-[#EFEDF0] dark:border-[#292A2C] mc-pwa-header">
          <div className="px-3 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4 min-w-0">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
              <span className="lg:hidden font-display text-base sm:text-lg font-bold tracking-tight text-[#0F2942] dark:text-white whitespace-nowrap shrink-0">
                MyCash
              </span>
              <span className="lg:hidden text-[#C3C6CE] dark:text-[#43474D] shrink-0" aria-hidden="true">
                /
              </span>
              <h1 className="text-sm sm:text-xl font-bold text-[#0F2942] dark:text-white truncate min-w-0">
                {VIEW_TITLES[activeView]}
              </h1>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="hidden sm:block">
                <OfflineIndicator pendingCount={pendingCount} />
              </div>
              <button
                type="button"
                onClick={cycleTheme}
                aria-label={`Changer le thème (${themeLabel})`}
                title={themeLabel}
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl border border-[#C3C6CE]/80 dark:border-[#43474D] bg-white dark:bg-[#1B1C1E] text-[#43474D] dark:text-[#C3C6CE] hover:bg-[#F5F3F5] dark:hover:bg-[#292A2C] cursor-pointer mc-press"
              >
                <ThemeIcon className="w-4 h-4" />
              </button>
              <div className="hidden sm:block lg:hidden">
                <Button variant="emerald" size="sm" onClick={() => openQuickAdd('expense')}>
                  <Plus className="w-4 h-4" />
                  Ajouter
                </Button>
              </div>
            </div>
          </div>

          {/* Mobile offline banner */}
          <div className="sm:hidden px-4 pb-2 empty:hidden">
            <OfflineIndicator pendingCount={pendingCount} />
          </div>

          {/* Mobile quick switcher for secondary sections (Flutter-style horizontal chip strip) */}
          <div className="lg:hidden w-full max-w-full min-w-0 px-3 sm:px-6 pb-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar snap-x">
            {secondaryMobileViews.map((id) => {
              const item = NAV_ITEMS.find((n) => n.id === id)!;
              const ItemIcon = item.icon;
              const active = activeView === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => navigateTo(id)}
                  aria-current={active ? 'page' : undefined}
                  className={`snap-start inline-flex items-center gap-1.5 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer mc-press ${
                    active
                      ? 'bg-[#0F2942] text-white dark:bg-[#B0C9E8] dark:text-[#19324B] shadow-xs'
                      : 'bg-white dark:bg-[#1B1C1E] border border-[#C3C6CE]/60 dark:border-[#43474D] text-[#43474D] dark:text-[#C3C6CE]'
                  }`}
                >
                  <ItemIcon className="w-3.5 h-3.5 shrink-0" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </header>

        {/* View content */}
        <main className="flex-1 mc-main-container">
          <div key={activeView} className="mc-view-enter min-w-0 w-full max-w-full">
          {activeView === 'home' && (
            <HomeView
              uid={user.uid}
              wallets={snapshot.wallets}
              categories={snapshot.categories}
              transactions={snapshot.transactions}
              debts={snapshot.debts}
              debtPayments={snapshot.debtPayments}
              budgets={snapshot.budgets}
              exchangeRates={snapshot.exchangeRates}
              recurringTemplates={snapshot.recurringTemplates}
              pendingTxIds={snapshot.pendingTxIds}
              displayCurrencyMode={displayCurrencyMode}
              onQuickAdd={openQuickAdd}
              onNavigate={(view) => navigateTo(view)}
              onToast={showToast}
            />
          )}

          {activeView === 'activities' && (
            <ActivitiesView
              uid={user.uid}
              transactions={snapshot.transactions}
              wallets={snapshot.wallets}
              categories={snapshot.categories}
              pendingTxIds={snapshot.pendingTxIds}
              onToast={showToast}
            />
          )}

          {activeView === 'wallets' && (
            <WalletsView
              uid={user.uid}
              wallets={snapshot.wallets}
              transactions={snapshot.transactions}
              pendingTxIds={snapshot.pendingTxIds}
              onOpenTransfer={() => openQuickAdd('transfer')}
              onToast={showToast}
            />
          )}

          {activeView === 'debts' && (
            <DebtsView
              uid={user.uid}
              debts={snapshot.debts}
              debtPayments={snapshot.debtPayments}
              wallets={snapshot.wallets}
              onAddDebt={() => openQuickAdd('debt')}
              onRequireReauth={handleRequireReauth}
              onToast={showToast}
            />
          )}

          {activeView === 'budgets' && (
            <BudgetsView
              uid={user.uid}
              budgets={snapshot.budgets}
              goals={snapshot.savingsGoals}
              goalContributions={snapshot.goalContributions}
              transactions={snapshot.transactions}
              categories={snapshot.categories}
              wallets={snapshot.wallets}
              onToast={showToast}
            />
          )}

          {activeView === 'reports' && (
            <ReportsView
              ownerName={ownerName}
              userEmail={userEmail}
              wallets={snapshot.wallets}
              transactions={snapshot.transactions}
              categories={snapshot.categories}
              debts={snapshot.debts}
              debtPayments={snapshot.debtPayments}
              exchangeRates={snapshot.exchangeRates}
              pendingTxIds={snapshot.pendingTxIds}
              assistantEnabled={assistantEnabled}
              onRequireReauth={handleRequireReauth}
              onToast={showToast}
            />
          )}

          {activeView === 'settings' && (
            <SettingsView
              uid={user.uid}
              userEmail={userEmail}
              profile={snapshot.profile}
              settings={snapshot.settings}
              wallets={snapshot.wallets}
              categories={snapshot.categories}
              exchangeRates={snapshot.exchangeRates}
              recurringTemplates={snapshot.recurringTemplates}
              theme={theme}
              pendingCount={pendingCount}
              onThemeChange={setTheme}
              onSignOut={handleSignOut}
              onToast={showToast}
            />
          )}
          </div>
        </main>
      </div>

      {/* Mobile bottom navigation (strict 5-column fit on every phone width) */}
      <nav
        aria-label="Navigation mobile"
        className="mc-bottom-nav lg:hidden bg-white/97 dark:bg-[#1B1C1E]/97 backdrop-blur-md border-t border-[#E3E2E4] dark:border-[#292A2C] shadow-[0_-4px_20px_rgba(15,41,66,0.08)]"
      >
        {(
          [
            { id: 'home', label: 'Accueil', icon: Home },
            { id: 'activities', label: 'Activités', icon: List },
          ] as const
        ).map(({ id, label, icon: Icon }) => {
          const active = activeView === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => navigateTo(id)}
              aria-current={active ? 'page' : undefined}
              className="mc-bottom-nav-item relative cursor-pointer mc-press"
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="mc-nav-indicator absolute -top-[6px] left-1/2 -translate-x-1/2 w-6 h-[3px] rounded-full bg-[#0F2942] dark:bg-[#B0C9E8]"
                />
              )}
              <span
                className={`mc-bottom-nav-pill rounded-full flex items-center justify-center transition-all duration-200 shrink-0 ${
                  active
                    ? 'mc-pill-active bg-[#0F2942] text-white dark:bg-[#B0C9E8] dark:text-[#0F2942] shadow-xs'
                    : 'text-[#61656C] dark:text-[#9CA0A8]'
                }`}
              >
                <Icon className={`w-[18px] h-[18px] shrink-0 ${active ? 'stroke-[2.3]' : 'stroke-[1.9]'}`} />
              </span>
              <span
                className={`mc-bottom-nav-label truncate max-w-full ${
                  active
                    ? 'text-[#0F2942] dark:text-[#D1E4FF] font-bold'
                    : 'text-[#61656C] dark:text-[#9CA0A8] font-medium'
                }`}
              >
                {label}
              </span>
            </button>
          );
        })}

        <div className="flex items-center justify-center min-w-0">
          <button
            type="button"
            onClick={() => openQuickAdd('expense')}
            aria-label="Ajouter une opération"
            className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-[#1B7A5E] dark:bg-[#81D7B6] text-white dark:text-[#003829] flex items-center justify-center shadow-md cursor-pointer mc-press mc-fab-pulse hover:scale-105 shrink-0"
          >
            <Plus className="w-6 h-6 stroke-[2.4]" />
          </button>
        </div>

        {(
          [
            { id: 'reports', label: 'Rapports', icon: BarChart3 },
            { id: 'settings', label: 'Profil', icon: Settings },
          ] as const
        ).map(({ id, label, icon: Icon }) => {
          const active = activeView === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => navigateTo(id)}
              aria-current={active ? 'page' : undefined}
              className="mc-bottom-nav-item relative cursor-pointer mc-press"
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="mc-nav-indicator absolute -top-[6px] left-1/2 -translate-x-1/2 w-6 h-[3px] rounded-full bg-[#0F2942] dark:bg-[#B0C9E8]"
                />
              )}
              <span
                className={`mc-bottom-nav-pill rounded-full flex items-center justify-center transition-all duration-200 shrink-0 ${
                  active
                    ? 'mc-pill-active bg-[#0F2942] text-white dark:bg-[#B0C9E8] dark:text-[#0F2942] shadow-xs'
                    : 'text-[#61656C] dark:text-[#9CA0A8]'
                }`}
              >
                <Icon className={`w-[18px] h-[18px] shrink-0 ${active ? 'stroke-[2.3]' : 'stroke-[1.9]'}`} />
              </span>
              <span
                className={`mc-bottom-nav-label truncate max-w-full ${
                  active
                    ? 'text-[#0F2942] dark:text-[#D1E4FF] font-bold'
                    : 'text-[#61656C] dark:text-[#9CA0A8] font-medium'
                }`}
              >
                {label}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Quick-add modal */}
      <QuickAddModal
        open={quickAddOpen}
        initialTab={quickAddTab}
        onClose={() => setQuickAddOpen(false)}
        uid={user.uid}
        wallets={snapshot.wallets}
        categories={snapshot.categories}
        transactions={snapshot.transactions}
        debts={snapshot.debts}
        debtPayments={snapshot.debtPayments}
        exchangeRates={snapshot.exchangeRates}
        overdraftPolicy={overdraftPolicy}
        assistantEnabled={assistantEnabled}
        onSaved={showToast}
      />

      <ConfirmModal
        open={workspaceConsentOpen}
        onClose={() => setWorkspaceConsentOpen(false)}
        onConfirm={handleConfirmWorkspaceAuth}
        title="Autoriser Gmail, Calendar & Chat ?"
        description="Ces permissions optionnelles ne sont demandées que lorsque vous envoyez un rapport par Gmail, créez un rappel Google Calendar ou publiez un résumé sur Google Chat."
        confirmLabel="Autoriser Google Workspace"
        busy={workspaceConsentBusy}
      >
        <p className="text-xs text-[#7B5900] dark:text-[#FFE9C6] bg-[#FFEFD6] dark:bg-[#8A6400]/25 rounded-xl p-3 leading-relaxed">
          Note : tant que le projet Google Cloud est en mode test, Google peut afficher l’écran
          « Google n’a pas validé cette appli ». Si vous reconnaissez ce projet, cliquez sur{' '}
          <strong>Continuer</strong> pour accorder l’accès.
        </p>
      </ConfirmModal>

      {/* Toast notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-6 right-4 left-4 sm:left-auto sm:max-w-md z-50 flex items-center gap-3 rounded-2xl bg-[#0F2942] dark:bg-[#292A2C] text-white px-4 py-3 shadow-xl border border-[#183C5E] dark:border-[#43474D] mc-toast-enter"
        >
          <CheckCircle2 className="w-4 h-4 text-[#81D7B6] shrink-0" />
          <p className="text-xs sm:text-sm flex-1 leading-snug">{toast}</p>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Fermer la notification"
            className="text-white/75 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
