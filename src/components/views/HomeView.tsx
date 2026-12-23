import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Plus,
  Repeat,
  AlertTriangle,
  Wallet as WalletIcon,
} from 'lucide-react';
import { Trend30DaysChart } from '../charts/Trend30DaysChart.tsx';
import { AnimatedMoney } from '../ui/AnimatedNumber.tsx';
import { formatDateFr, getPeriodRange, todayGomaDateKey } from '../../domain/dates.ts';
import {
  computeBudgetSummaries,
  computeDebtSummaries,
  computeOpenDebtTotals,
  computePendingTotalsByCurrency,
  computeTotalsByCurrency,
  computeWalletBalances,
  generateFinancialReport,
  getCashflowSign,
  getTransactionKindLabel,
  getWalletDisplayName,
} from '../../domain/ledger.ts';
import {
  convertCdfToUsdMinor,
  convertUsdToCdfMinor,
  formatMoney,
  formatRateScaled,
  getLatestExchangeRate,
} from '../../domain/money.ts';
import {
  Budget,
  Category,
  CurrencyCode,
  Debt,
  DebtPayment,
  DisplayCurrencyMode,
  ExchangeRate,
  RecurringTemplate,
  Transaction,
  Wallet,
} from '../../domain/types.ts';
import {
  getDueStatus,
  getUpcomingRecurringBills,
} from '../../domain/recurring.ts';
import { markRecurringPaidAndAdvance } from '../../services/db.ts';
import { useActionLoading } from '../ActionLoadingProvider.tsx';
import { Button, Card, EmptyState } from '../ui/Primitives.tsx';
import { QuickAddTab } from '../QuickAddModal.tsx';

interface Props {
  uid: string;
  wallets: Wallet[];
  categories: Category[];
  transactions: Transaction[];
  debts: Debt[];
  debtPayments: DebtPayment[];
  budgets: Budget[];
  exchangeRates: ExchangeRate[];
  recurringTemplates: RecurringTemplate[];
  pendingTxIds: Set<string>;
  displayCurrencyMode: DisplayCurrencyMode;
  onQuickAdd: (tab: QuickAddTab) => void;
  onNavigate: (view: 'activities' | 'wallets' | 'debts' | 'budgets' | 'bills' | 'reports') => void;
  onToast: (msg: string) => void;
}

export const HomeView: React.FC<Props> = ({
  uid,
  wallets,
  categories,
  transactions,
  debts,
  debtPayments,
  budgets,
  exchangeRates,
  recurringTemplates,
  pendingTxIds,
  displayCurrencyMode,
  onQuickAdd,
  onNavigate,
  onToast,
}) => {
  const { runWithLoading } = useActionLoading();
  const [chartCurrency, setChartCurrency] = useState<CurrencyCode>('USD');
  const today = todayGomaDateKey();
  const monthRange = useMemo(() => getPeriodRange('month', today), [today]);

  const walletBalances = useMemo(
    () => computeWalletBalances(wallets, transactions, pendingTxIds),
    [wallets, transactions, pendingTxIds]
  );
  const confirmedTotals = useMemo(
    () => computeTotalsByCurrency(walletBalances),
    [walletBalances]
  );
  const pendingTotals = useMemo(
    () => computePendingTotalsByCurrency(walletBalances),
    [walletBalances]
  );
  const latestRate = useMemo(() => getLatestExchangeRate(exchangeRates), [exchangeRates]);

  const monthReport = useMemo(
    () =>
      generateFinancialReport({
        periodKind: 'month',
        periodStart: monthRange.start,
        periodEnd: monthRange.end,
        wallets,
        transactions,
        categories,
        debts,
        debtPayments,
        exchangeRates,
        pendingTransactionIds: pendingTxIds,
      }),
    [monthRange, wallets, transactions, categories, debts, debtPayments, exchangeRates, pendingTxIds]
  );

  const openDebts = useMemo(
    () => computeOpenDebtTotals(computeDebtSummaries(debts, debtPayments, today)),
    [debts, debtPayments, today]
  );

  const alertBudgets = useMemo(
    () =>
      computeBudgetSummaries(budgets, transactions, today).filter(
        (b) => b.alertLevel !== 'ok'
      ),
    [budgets, transactions, today]
  );

  const recentTxs = useMemo(() => transactions.slice(0, 6), [transactions]);
  const wMap = useMemo(() => new Map(wallets.map((w) => [w.id, w.name])), [wallets]);
  const cMap = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);

  const indicativeEstimate = useMemo(() => {
    if (!latestRate || displayCurrencyMode === 'separate') return null;
    if (displayCurrencyMode === 'convert_usd') {
      const totalUsd =
        confirmedTotals.USD + convertCdfToUsdMinor(confirmedTotals.CDF, latestRate.rateScaled);
      return { currency: 'USD' as const, totalMinor: totalUsd };
    }
    const totalCdf =
      confirmedTotals.CDF + convertUsdToCdfMinor(confirmedTotals.USD, latestRate.rateScaled);
    return { currency: 'CDF' as const, totalMinor: totalCdf };
  }, [confirmedTotals, latestRate, displayCurrencyMode]);

  const upcomingBills = useMemo(
    () => getUpcomingRecurringBills(recurringTemplates, today, 7),
    [recurringTemplates, today]
  );

  const scheduledPreview = useMemo(() => {
    if (upcomingBills.length > 0) return upcomingBills.slice(0, 4);
    return recurringTemplates
      .filter((t) => !t.archived)
      .sort((a, b) => a.nextDate.localeCompare(b.nextDate))
      .slice(0, 4)
      .map((template) => ({
        template,
        due: getDueStatus(template.nextDate, today, 7),
      }));
  }, [upcomingBills, recurringTemplates, today]);

  const applyTemplate = async (tpl: RecurringTemplate) => {
    try {
      const res = await runWithLoading(`Enregistrement de « ${tpl.title} »…`, () =>
        markRecurringPaidAndAdvance(uid, tpl, today)
      );
      onToast(`« ${tpl.title} » enregistré · prochaine échéance : ${formatDateFr(res.nextDate)}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur lors de la création.');
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6 w-full min-w-0 max-w-full">
      {/* Primary separated currency balances */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mc-stagger min-w-0">
        <Card variant="navy" className="p-4 sm:p-5 mc-card-pad mc-hero-shimmer">
          <p className="text-xs font-semibold text-[#D1E4FF]">Solde disponible · USD</p>
          <p className="mc-kpi-value font-bold font-mono tabular-nums mt-2 tracking-tight text-white">
            <AnimatedMoney valueMinor={confirmedTotals.USD} currency="USD" />
          </p>
          {pendingTotals.USD !== 0 && (
            <p className="text-xs text-[#F0BF5C] mt-1 tabular-nums">
              Impact en attente : {formatMoney(pendingTotals.USD, 'USD', { signed: true })}
            </p>
          )}
          <p className="text-xs text-[#D1E4FF]/90 mt-3 tabular-nums">
            Revenus mois : {formatMoney(monthReport.income.USD, 'USD')}
          </p>
          <p className="text-[11px] text-[#D1E4FF]/75 mt-1 leading-snug">
            Porte-monnaie réel · inchangé sans retrait ou ajout explicite
          </p>
        </Card>

        <Card className="p-4 sm:p-5 mc-card-pad">
          <p className="text-xs font-medium text-[#43474D] dark:text-[#C3C6CE]">
            Solde disponible · CDF
          </p>
          <p className="mc-kpi-value font-bold font-mono tabular-nums mt-2 text-[#0F2942] dark:text-white tracking-tight">
            <AnimatedMoney valueMinor={confirmedTotals.CDF} currency="CDF" />
          </p>
          {pendingTotals.CDF !== 0 && (
            <p className="text-xs text-[#7B5900] dark:text-[#F0BF5C] mt-1 tabular-nums">
              Impact en attente : {formatMoney(pendingTotals.CDF, 'CDF', { signed: true })}
            </p>
          )}
          <p className="text-xs text-[#43474D] dark:text-[#C3C6CE] mt-3 tabular-nums">
            Revenus mois : {formatMoney(monthReport.income.CDF, 'CDF')}
          </p>
          <p className="text-[11px] text-[#74777E] dark:text-[#8D9198] mt-1 leading-snug">
            Porte-monnaie réel · inchangé sans retrait ou ajout explicite
          </p>
        </Card>

        <Card className="p-4 sm:p-5 mc-card-pad">
          <p className="text-xs font-medium text-[#43474D] dark:text-[#C3C6CE]">
            Dépenses du mois
          </p>
          <div className="mt-2 space-y-1">
            <p className="text-lg font-bold font-mono tabular-nums text-[#BA1A1A] dark:text-[#FFB4AB]">
              <AnimatedMoney valueMinor={monthReport.expense.USD} currency="USD" />
            </p>
            <p className="text-lg font-bold font-mono tabular-nums text-[#BA1A1A] dark:text-[#FFB4AB]">
              <AnimatedMoney valueMinor={monthReport.expense.CDF} currency="CDF" />
            </p>
          </div>
          <p className="text-xs text-[#74777E] dark:text-[#8D9198] mt-2">
            Hors transferts internes et remboursements
          </p>
        </Card>

        <Card className="p-5">
          <p className="text-xs font-medium text-[#43474D] dark:text-[#C3C6CE]">
            Dettes &amp; créances ouvertes
          </p>
          <div className="mt-2 space-y-1.5 text-xs tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#43474D] dark:text-[#C3C6CE]">Je dois</span>
              <span className="font-mono font-semibold text-[#7B5900] dark:text-[#F0BF5C]">
                {formatMoney(openDebts.iOwe.USD, 'USD')}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="sr-only">Je dois CDF</span>
              <span className="ml-auto font-mono font-semibold text-[#7B5900] dark:text-[#F0BF5C]">
                {formatMoney(openDebts.iOwe.CDF, 'CDF')}
              </span>
            </div>
            <div className="pt-1.5 border-t border-[#EFEDF0] dark:border-[#292A2C] flex items-center justify-between gap-2">
              <span className="text-[#43474D] dark:text-[#C3C6CE]">On me doit</span>
              <span className="font-mono font-semibold text-[#1B7A5E] dark:text-[#81D7B6]">
                {formatMoney(openDebts.owedToMe.USD, 'USD')}
              </span>
            </div>
            <div className="flex items-center justify-end">
              <span className="font-mono font-semibold text-[#1B7A5E] dark:text-[#81D7B6]">
                {formatMoney(openDebts.owedToMe.CDF, 'CDF')}
              </span>
            </div>
          </div>
          <p className="text-[11px] text-[#74777E] dark:text-[#8D9198] mt-2">
            Suivi séparé — non déduit de vos soldes
          </p>
        </Card>
      </div>

      {indicativeEstimate && latestRate && (
        <p className="text-xs text-[#43474D] dark:text-[#C3C6CE]">
          Estimation consolidée indicative (non comptable) :{' '}
          <strong className="font-mono tabular-nums">
            {formatMoney(indicativeEstimate.totalMinor, indicativeEstimate.currency)}
          </strong>{' '}
          au taux manuel 1 USD = {formatRateScaled(latestRate.rateScaled)} ({latestRate.source}).
        </p>
      )}

      {alertBudgets.length > 0 && (
        <Card variant="amber" className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-sm text-[#261900] dark:text-[#FFE9C6]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#7B5900] dark:text-[#F0BF5C]" />
              <span>
                <strong>Alerte budget :</strong>{' '}
                {alertBudgets.map((b) => `${b.budget.name} (${b.percentUsed} %)`).join(' · ')}
              </span>
            </div>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('budgets')}>
              Voir les budgets
            </Button>
          </div>
        </Card>
      )}

      {/* Quick actions row — Flutter-style horizontal snap strip on mobile */}
      <div className="w-full max-w-full min-w-0 flex items-center gap-2 overflow-x-auto no-scrollbar snap-x flex-nowrap sm:flex-wrap pb-0.5">
        <Button variant="emerald" size="sm" onClick={() => onQuickAdd('expense')} className="snap-start">
          <Plus className="w-4 h-4" />
          Dépense
        </Button>
        <Button variant="secondary" size="sm" onClick={() => onQuickAdd('income')} className="snap-start">
          Revenu
        </Button>
        <Button variant="secondary" size="sm" onClick={() => onQuickAdd('transfer')} className="snap-start">
          Transfert / Change
        </Button>
        <Button variant="secondary" size="sm" onClick={() => onQuickAdd('debt')} className="snap-start">
          Dette / Créance
        </Button>
        <Button variant="secondary" size="sm" onClick={() => onQuickAdd('repayment')} className="snap-start">
          Remboursement
        </Button>
      </div>

      {/* Main split: 30-day Line Chart + Recent Activities */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-stretch min-w-0">
        <Card className="lg:col-span-7 p-4 sm:p-5 mc-card-pad flex flex-col min-w-0 overflow-hidden">
          <Trend30DaysChart
            transactions={transactions}
            currency={chartCurrency}
            onCurrencyChange={setChartCurrency}
          />
        </Card>

        <Card className="lg:col-span-5 p-4 sm:p-5 mc-card-pad flex flex-col min-w-0 overflow-hidden">
          <div className="flex items-center justify-between gap-2 mb-3 min-w-0">
            <h2 className="text-base font-bold text-[#0F2942] dark:text-white truncate">
              Derniers mouvements
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('activities')}
              className="text-xs font-semibold text-[#1B7A5E] dark:text-[#81D7B6] hover:underline cursor-pointer shrink-0 whitespace-nowrap"
            >
              Tout voir
            </button>
          </div>

          {recentTxs.length === 0 ? (
            <EmptyState
              title="Journal vide"
              description="Vos opérations apparaîtront ici avec leur statut de synchronisation."
              icon={<WalletIcon className="w-5 h-5" />}
            />
          ) : (
            <ul className="divide-y divide-[#EFEDF0] dark:divide-[#292A2C] flex-1 mc-list-stagger min-w-0">
              {recentTxs.map((tx) => {
                const isIn = getCashflowSign(tx.kind) === 1;
                const isPending = pendingTxIds.has(tx.id);
                return (
                  <li
                    key={tx.id}
                    className={`py-3 flex items-center justify-between gap-2.5 min-w-0 transition-opacity duration-150 ${
                      tx.status === 'cancelled' ? 'opacity-50 line-through' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          isIn
                            ? 'bg-[#EAF6F1] text-[#1B7A5E] dark:bg-[#002E21] dark:text-[#81D7B6]'
                            : 'bg-[#FFDAD6]/60 text-[#BA1A1A] dark:bg-[#93000A]/40 dark:text-[#FFB4AB]'
                        }`}
                      >
                        {isIn ? (
                          <ArrowDownLeft className="w-4 h-4" />
                        ) : (
                          <ArrowUpRight className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate text-[#1B1C1E] dark:text-[#E3E2E4]">
                          {tx.note || cMap.get(tx.categoryId) || getTransactionKindLabel(tx.kind)}
                        </p>
                        <p className="text-xs text-[#74777E] dark:text-[#8D9198] truncate">
                          {formatDateFr(tx.effectiveDate)} · {getWalletDisplayName(tx.walletId, wMap, 'Portefeuille supprimé')}
                          {isPending ? ' · En attente' : ''}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-xs sm:text-sm font-mono font-semibold tabular-nums whitespace-nowrap shrink-0 ${
                        isIn
                          ? 'text-[#1B7A5E] dark:text-[#81D7B6]'
                          : 'text-[#BA1A1A] dark:text-[#FFB4AB]'
                      }`}
                    >
                      {formatMoney(isIn ? tx.amountMinor : -tx.amountMinor, tx.currency, {
                        signed: true,
                      })}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      {/* Upcoming recurring bills & reminders */}
      {scheduledPreview.length > 0 && (
        <Card className="p-4 sm:p-5 mc-card-pad">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2 min-w-0">
              <Repeat className="w-4 h-4 text-[#0F2942] dark:text-[#B0C9E8] shrink-0" />
              <h2 className="text-sm font-bold text-[#0F2942] dark:text-white truncate">
                {upcomingBills.length > 0
                  ? `Échéances à venir (${upcomingBills.length})`
                  : 'Prochaines factures planifiées'}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('bills')}
              className="text-xs font-semibold text-[#1B7A5E] dark:text-[#81D7B6] hover:underline cursor-pointer shrink-0"
            >
              Gérer tout
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {scheduledPreview.map(({ template: tpl, due }) => (
              <div
                key={tpl.id}
                className="flex items-center justify-between gap-2 p-3 rounded-xl border border-[#EFEDF0] dark:border-[#292A2C] bg-[#FAF9FB] dark:bg-[#121315] min-w-0"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#0F2942] dark:text-white truncate">
                    {tpl.title}
                  </p>
                  <p
                    className={`text-[11px] font-medium truncate mt-0.5 ${
                      due.status === 'overdue'
                        ? 'text-[#BA1A1A] dark:text-[#FFB4AB]'
                        : due.status === 'today'
                        ? 'text-[#7B5900] dark:text-[#FFE9C6]'
                        : 'text-[#74777E] dark:text-[#8D9198]'
                    }`}
                  >
                    {due.label} · {formatMoney(tpl.amountMinor, tpl.currency)}
                  </p>
                </div>
                <Button
                  variant={due.isUrgent ? 'emerald' : 'secondary'}
                  size="sm"
                  onClick={() => applyTemplate(tpl)}
                  className="shrink-0"
                >
                  {tpl.kind === 'income' ? 'Encaisser' : 'Payer'}
                </Button>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
};
