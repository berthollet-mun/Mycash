/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  BarChart3,
  Bell,
  CalendarClock,
  CheckCircle2,
  HandCoins,
  Home,
  List,
  Lock,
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
import { AppLockScreen } from './components/AppLockScreen.tsx';
import { AuthLanding } from './components/AuthLanding.tsx';
import { OnboardingFlow } from './components/OnboardingFlow.tsx';
import { QuickAddModal, QuickAddTab } from './components/QuickAddModal.tsx';
import { ActivitiesView } from './components/views/ActivitiesView.tsx';
import { BillsView } from './components/views/BillsView.tsx';
import { BudgetsView } from './components/views/BudgetsView.tsx';
import { DebtsView } from './components/views/DebtsView.tsx';
import { HomeView } from './components/views/HomeView.tsx';
import { ReportsView } from './components/views/ReportsView.tsx';
import { SettingsView } from './components/views/SettingsView.tsx';
import { WalletsView } from './components/views/WalletsView.tsx';
import { Button, ConfirmModal, OfflineIndicator, PWAInstallButton } from './components/ui/Primitives.tsx';
import { formatDateFr, todayGomaDateKey } from './domain/dates.ts';
import { formatMoney } from './domain/money.ts';
import {
  BillNotificationPrefs,
  getUpcomingRecurringBills,
  loadBillNotificationPrefs,
  maybeSendUpcomingBillNotifications,
  saveBillNotificationPrefs,
} from './domain/recurring.ts';
import { ThemePreference } from './domain/types.ts';
import {
  initAuth,
  reauthorizeWorkspace,
  signInWithGoogle,
  signOutSafely,
  testConnection,
} from './firebase/firebase.ts';
import { useOnlineStatus } from './hooks/useOnlineStatus.ts';
import { useTheme } from './hooks/useTheme.ts';
import {
  AppLockConfig,
  clearAppLock,
  clearLastBackgroundAt,
  loadAppLock,
  saveLastBackgroundAt,
  shouldAutoLock,
} from './services/appLock.ts';
import {
  UserFinancialSnapshot,
  ensureUserProfile,
  markRecurringPaidAndAdvance,
  subscribeOfflineQueuedWrites,
  subscribeUserData,
  updateSettings,
} from './services/db.ts';

type AppView =
  | 'home'
  | 'activities'
  | 'wallets'
  | 'debts'
  | 'budgets'
  | 'bills'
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
  { id: 'bills', label: 'Factures & Échéances', shortLabel: 'Factures', icon: CalendarClock },
  { id: 'reports', label: 'Rapports', shortLabel: 'Rapports', icon: BarChart3 },
  { id: 'settings', label: 'Paramètres', shortLabel: 'Profil', icon: Settings },
];

const VIEW_TITLES: Record<AppView, string> = {
  home: 'Tableau de bord',
  activities: 'Activités',
  wallets: 'Portefeuilles',
  debts: 'Dettes & Créances',
  budgets: 'Budgets & Épargne',
  bills: 'Factures & Échéances',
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
    pendingSyncCount: 0,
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

  const [queuedWrites, setQueuedWrites] = useState(0);
  const prevPendingRef = useRef(0);
  const isOnline = useOnlineStatus();

  const [appLockConfig, setAppLockConfig] = useState<AppLockConfig | null>(null);
  const [isAppLocked, setIsAppLocked] = useState(false);

  const [billNotifPrefs, setBillNotifPrefs] = useState<BillNotificationPrefs>({
    enabled: false,
    leadDays: 7,
  });
  const [notifPopoverOpen, setNotifPopoverOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement | null>(null);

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

  // Non-blocking startup connectivity check & local offline write queue tracker
  useEffect(() => {
    testConnection().catch(() => undefined);
    return subscribeOfflineQueuedWrites(setQueuedWrites);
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
        setAppLockConfig(null);
        setIsAppLocked(false);
        setNotifPopoverOpen(false);
      } else {
        const cfg = loadAppLock(nextUser.uid);
        setAppLockConfig(cfg);
        setIsAppLocked(Boolean(cfg?.enabled));
        setBillNotifPrefs(loadBillNotificationPrefs(nextUser.uid));
      }
    });
    return unsubscribe;
  }, []);

  // Auto-lock when returning from background according to user's timeout setting
  useEffect(() => {
    if (!user || !appLockConfig?.enabled) return;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        saveLastBackgroundAt(user.uid);
      } else if (document.visibilityState === 'visible') {
        if (shouldAutoLock(user.uid, appLockConfig.autoLockMinutes)) {
          setQuickAddOpen(false);
          setIsAppLocked(true);
        }
        clearLastBackgroundAt(user.uid);
      }
    };
    const onPageHide = () => {
      saveLastBackgroundAt(user.uid);
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [user, appLockConfig]);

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
        if (!cancelled && (typeof navigator === 'undefined' || navigator.onLine)) {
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
      const currentUid = user?.uid;
      try {
        await runWithLoading(
          purgeCache ? 'Déconnexion et purge du cache local…' : 'Déconnexion en cours…',
          async () => {
            await signOutSafely(purgeCache);
          }
        );
        if (purgeCache && currentUid) {
          clearAppLock(currentUid);
        }
        setAppLockConfig(null);
        setIsAppLocked(false);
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
    [runWithLoading, showToast, user?.uid]
  );

  const handleForgotPinSignOut = useCallback(async () => {
    const currentUid = user?.uid;
    try {
      await signOutSafely(false);
      if (currentUid) {
        clearAppLock(currentUid);
      }
      setAppLockConfig(null);
      setIsAppLocked(false);
      setSnapshot(createEmptySnapshot());
      setUser(null);
      setActiveView('home');
      setQuickAddOpen(false);
      showToast('Déconnecté. Le verrouillage local a été réinitialisé.');
    } catch (err) {
      showToast(formatErrorMessage(err));
    }
  }, [user?.uid, showToast]);

  const handleLockNow = useCallback(() => {
    if (!appLockConfig?.enabled) return;
    setQuickAddOpen(false);
    setIsAppLocked(true);
  }, [appLockConfig]);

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

  const pendingCount = Math.max(snapshot.pendingSyncCount, queuedWrites);

  const todayKey = todayGomaDateKey();
  const upcomingBills = useMemo(
    () => getUpcomingRecurringBills(snapshot.recurringTemplates, todayKey, billNotifPrefs.leadDays),
    [snapshot.recurringTemplates, todayKey, billNotifPrefs.leadDays]
  );

  // Opt-in browser notification check (at most once per bill/day)
  useEffect(() => {
    if (!user || isAppLocked || !billNotifPrefs.enabled || upcomingBills.length === 0) return;
    maybeSendUpcomingBillNotifications(user.uid, upcomingBills, todayKey);
  }, [user, isAppLocked, billNotifPrefs.enabled, upcomingBills, todayKey]);

  // Close notification popover on outside click / Escape
  useEffect(() => {
    if (!notifPopoverOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifPopoverOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNotifPopoverOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [notifPopoverOpen]);

  const handleBillNotifPrefsChange = useCallback(
    (next: BillNotificationPrefs) => {
      setBillNotifPrefs(next);
      if (user) saveBillNotificationPrefs(user.uid, next);
    },
    [user]
  );

  // Confirm to the user once queued offline writes finish syncing back online
  useEffect(() => {
    const prev = prevPendingRef.current;
    prevPendingRef.current = pendingCount;
    if (user && isOnline && prev > 0 && pendingCount === 0) {
      showToast('Synchronisation terminée : toutes vos opérations locales sont sauvegardées.');
    }
  }, [pendingCount, isOnline, user, showToast]);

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

  // Device-level PIN / biometric privacy lock gate (mounts before any financial amounts)
  if (appLockConfig?.enabled && isAppLocked) {
    return (
      <AppLockScreen
        config={appLockConfig}
        ownerName={snapshot.profile?.displayName || user.displayName || 'Utilisateur'}
        onUnlock={() => {
          clearLastBackgroundAt(user.uid);
          setIsAppLocked(false);
        }}
        onForgotResetSignOut={handleForgotPinSignOut}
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

  const secondaryMobileViews: AppView[] = ['wallets', 'debts', 'budgets', 'bills'];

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
              <div ref={notifRef} className="relative">
                <button
                  type="button"
                  onClick={() => setNotifPopoverOpen((open) => !open)}
                  aria-label="Notifications d’échéances"
                  title="Échéances à venir"
                  className="relative min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl border border-[#C3C6CE]/80 dark:border-[#43474D] bg-white dark:bg-[#1B1C1E] text-[#43474D] dark:text-[#C3C6CE] hover:bg-[#F5F3F5] dark:hover:bg-[#292A2C] cursor-pointer mc-press"
                >
                  <Bell className="w-4 h-4" />
                  {upcomingBills.length > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#BA1A1A] text-white text-[10px] font-bold flex items-center justify-center tabular-nums shadow-xs mc-pill-active">
                      {upcomingBills.length > 9 ? '9+' : upcomingBills.length}
                    </span>
                  )}
                </button>

                {notifPopoverOpen && (
                  <div className="fixed left-3 right-3 top-16 sm:absolute sm:left-auto sm:right-0 sm:top-12 sm:w-80 rounded-2xl bg-white dark:bg-[#1B1C1E] border border-[#C3C6CE]/70 dark:border-[#43474D] shadow-xl p-3 z-50 mc-fade-in">
                    <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-[#EFEDF0] dark:border-[#292A2C]">
                      <p className="text-xs font-bold text-[#0F2942] dark:text-white">
                        Échéances à venir ({billNotifPrefs.leadDays} j)
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setNotifPopoverOpen(false);
                          navigateTo('bills');
                        }}
                        className="text-[11px] font-semibold text-[#1B7A5E] dark:text-[#81D7B6] hover:underline cursor-pointer"
                      >
                        Gérer
                      </button>
                    </div>

                    {upcomingBills.length === 0 ? (
                      <p className="text-xs text-[#74777E] dark:text-[#8D9198] py-4 text-center">
                        Aucune facture urgente sur les {billNotifPrefs.leadDays} prochains jours.
                      </p>
                    ) : (
                      <ul className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
                        {upcomingBills.slice(0, 6).map(({ template: tpl, due }) => (
                          <li
                            key={tpl.id}
                            className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#FAF9FB] dark:bg-[#121315] border border-[#EFEDF0] dark:border-[#292A2C]"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[#0F2942] dark:text-white truncate">
                                {tpl.title}
                              </p>
                              <p
                                className={`text-[11px] truncate ${
                                  due.status === 'overdue'
                                    ? 'text-[#BA1A1A] dark:text-[#FFB4AB] font-medium'
                                    : 'text-[#74777E] dark:text-[#8D9198]'
                                }`}
                              >
                                {due.label} · {formatMoney(tpl.amountMinor, tpl.currency)}
                              </p>
                            </div>
                            <Button
                              variant="emerald"
                              size="sm"
                              onClick={async () => {
                                setNotifPopoverOpen(false);
                                try {
                                  const res = await runWithLoading(
                                    `Validation de « ${tpl.title} »…`,
                                    () => markRecurringPaidAndAdvance(user.uid, tpl, todayKey)
                                  );
                                  showToast(
                                    `« ${tpl.title} » enregistré · prochaine : ${formatDateFr(res.nextDate)}.`
                                  );
                                } catch (err) {
                                  showToast(formatErrorMessage(err));
                                }
                              }}
                              className="shrink-0"
                            >
                              {tpl.kind === 'income' ? 'Encaisser' : 'Payer'}
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
              {appLockConfig?.enabled && (
                <button
                  type="button"
                  onClick={handleLockNow}
                  aria-label="Verrouiller MyCash"
                  title="Verrouiller MyCash"
                  className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl border border-[#C3C6CE]/80 dark:border-[#43474D] bg-white dark:bg-[#1B1C1E] text-[#43474D] dark:text-[#C3C6CE] hover:bg-[#F5F3F5] dark:hover:bg-[#292A2C] cursor-pointer mc-press"
                >
                  <Lock className="w-4 h-4" />
                </button>
              )}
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

          {activeView === 'bills' && (
            <BillsView
              uid={user.uid}
              recurringTemplates={snapshot.recurringTemplates}
              wallets={snapshot.wallets}
              categories={snapshot.categories}
              notifPrefs={billNotifPrefs}
              onNotifPrefsChange={handleBillNotifPrefsChange}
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
              appLockConfig={appLockConfig}
              onAppLockChange={setAppLockConfig}
              onLockNow={handleLockNow}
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
