import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Plus,
  Repeat,
  AlertTriangle,
  Wallet as WalletIcon,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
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
import { createTransaction } from '../../services/db.ts';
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
  onNavigate: (view: 'activities' | 'wallets' | 'debts' | 'budgets' | 'reports') => void;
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

  const chartData = useMemo(
    () =>
      monthReport.series
        .filter((p) =>
          chartCurrency === 'USD'
            ? p.incomeUSD > 0 || p.expenseUSD > 0
            : p.incomeCDF > 0 || p.expenseCDF > 0
        )
        .slice(-14)
        .map((p) => ({
          label: p.label,
          Revenus: chartCurrency === 'USD' ? p.incomeUSD / 100 : p.incomeCDF,
          Dépenses: chartCurrency === 'USD' ? p.expenseUSD / 100 : p.expenseCDF,
        })),
    [monthReport.series, chartCurrency]
  );

  const applyTemplate = async (tpl: RecurringTemplate) => {
    try {
      await runWithLoading(`Enregistrement de « ${tpl.title} »…`, () =>
        createTransaction(uid, {
          kind: tpl.kind,
          amountMinor: tpl.amountMinor,
          currency: tpl.currency,
          walletId: tpl.walletId,
          categoryId: tpl.categoryId,
          scope: tpl.scope,
          note: `${tpl.title}${tpl.note ? ` — ${tpl.note}` : ''}`,
          effectiveDate: today,
        })
      );
      onToast(`Modèle « ${tpl.title} » enregistré pour aujourd’hui.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur lors de la création.');
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Primary separated currency balances */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4 mc-stagger">
        <Card className="p-5 bg-[#0F2942] dark:bg-[#0F2942] text-white border-[#0F2942]">
          <p className="text-xs font-medium text-[#D1E4FF]">Solde disponible · USD</p>
          <p className="text-2xl md:text-3xl font-bold font-mono tabular-nums mt-2 tracking-tight">
            {formatMoney(confirmedTotals.USD, 'USD')}
          </p>
          {pendingTotals.USD !== 0 && (
            <p className="text-xs text-[#F0BF5C] mt-1 tabular-nums">
              Impact en attente : {formatMoney(pendingTotals.USD, 'USD', { signed: true })}
            </p>
          )}
          <p className="text-xs text-[#D1E4FF]/80 mt-3 tabular-nums">
            Revenus mois : {formatMoney(monthReport.income.USD, 'USD')}
          </p>
          <p className="text-[11px] text-[#D1E4FF]/65 mt-1">
            Porte-monnaie réel · inchangé sans retrait ou ajout explicite
          </p>
        </Card>

        <Card className="p-5">
          <p className="text-xs font-medium text-[#43474D] dark:text-[#C3C6CE]">
            Solde disponible · CDF
          </p>
          <p className="text-2xl md:text-3xl font-bold font-mono tabular-nums mt-2 text-[#0F2942] dark:text-white tracking-tight">
            {formatMoney(confirmedTotals.CDF, 'CDF')}
          </p>
          {pendingTotals.CDF !== 0 && (
            <p className="text-xs text-[#7B5900] dark:text-[#F0BF5C] mt-1 tabular-nums">
              Impact en attente : {formatMoney(pendingTotals.CDF, 'CDF', { signed: true })}
            </p>
          )}
          <p className="text-xs text-[#43474D] dark:text-[#C3C6CE] mt-3 tabular-nums">
            Revenus mois : {formatMoney(monthReport.income.CDF, 'CDF')}
          </p>
          <p className="text-[11px] text-[#74777E] dark:text-[#8D9198] mt-1">
            Porte-monnaie réel · inchangé sans retrait ou ajout explicite
          </p>
        </Card>

        <Card className="p-5">
          <p className="text-xs font-medium text-[#43474D] dark:text-[#C3C6CE]">
            Dépenses du mois
          </p>
          <div className="mt-2 space-y-1">
            <p className="text-lg font-bold font-mono tabular-nums text-[#BA1A1A] dark:text-[#FFB4AB]">
              {formatMoney(monthReport.expense.USD, 'USD')}
            </p>
            <p className="text-lg font-bold font-mono tabular-nums text-[#BA1A1A] dark:text-[#FFB4AB]">
              {formatMoney(monthReport.expense.CDF, 'CDF')}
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
        <Card className="p-4 bg-[#FFEFD6]/70 dark:bg-[#8A6400]/25 border-[#C89B3C]/50">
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
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar snap-x flex-nowrap sm:flex-wrap pb-0.5">
        <Button variant="emerald" size="sm" onClick={() => onQuickAdd('expense')} className="snap-start">
          <Plus className="w-4 h-4" />
          Dépense
        </Button>
        <Button variant="secondary" size="sm" onClick={() => onQuickAdd('income')} className="snap-start">
          Revenu
        </Button>
        <Button variant="secondary" size="sm" onClick={() => onQuickAdd('transfer')}>
          Transfert / Change
        </Button>
        <Button variant="secondary" size="sm" onClick={() => onQuickAdd('debt')}>
          Dette / Créance
        </Button>
        <Button variant="secondary" size="sm" onClick={() => onQuickAdd('repayment')}>
          Remboursement
        </Button>
      </div>

      {/* Main split: Chart + Recent Activities */}
      <div className="grid lg:grid-cols-12 gap-6 items-stretch">
        <Card className="lg:col-span-7 p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-bold text-[#0F2942] dark:text-white">
                Flux mensuels par devise
              </h2>
              <p className="text-xs text-[#43474D] dark:text-[#C3C6CE]">
                Revenus et dépenses d’exploitation · devises séparées
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#F5F3F5] dark:bg-[#121315]">
              {(['USD', 'CDF'] as const).map((cur) => (
                <button
                  key={cur}
                  type="button"
                  onClick={() => setChartCurrency(cur)}
                  className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                    chartCurrency === cur
                      ? 'bg-white dark:bg-[#292A2C] text-[#0F2942] dark:text-white shadow-xs'
                      : 'text-[#43474D] dark:text-[#C3C6CE]'
                  }`}
                >
                  {cur}
                </button>
              ))}
            </div>
          </div>

          {chartData.length === 0 ? (
            <div className="flex-1 flex items-center justify-center">
              <EmptyState
                title={`Aucun flux ${chartCurrency} ce mois`}
                description="Enregistrez votre première opération pour visualiser vos revenus et dépenses."
                actionLabel="Ajouter une opération"
                onAction={() => onQuickAdd('expense')}
              />
            </div>
          ) : (
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E3E2E4" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#74777E' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#74777E' }} width={52} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: 12,
                      border: '1px solid #C3C6CE',
                      fontSize: 12,
                    }}
                  />
                  <Bar dataKey="Revenus" fill="#1B7A5E" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Dépenses" fill="#BA1A1A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card className="lg:col-span-5 p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-base font-bold text-[#0F2942] dark:text-white">
              Derniers mouvements
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('activities')}
              className="text-xs font-semibold text-[#1B7A5E] dark:text-[#81D7B6] hover:underline cursor-pointer"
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
            <ul className="divide-y divide-[#EFEDF0] dark:divide-[#292A2C] flex-1 mc-stagger">
              {recentTxs.map((tx) => {
                const isIn = getCashflowSign(tx.kind) === 1;
                const isPending = pendingTxIds.has(tx.id);
                return (
                  <li
                    key={tx.id}
                    className={`py-3 flex items-center justify-between gap-3 transition-opacity duration-150 ${
                      tx.status === 'cancelled' ? 'opacity-50 line-through' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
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
                      <div className="min-w-0">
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
                      className={`text-sm font-mono font-semibold tabular-nums whitespace-nowrap ${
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

      {/* Recurring templates quick apply */}
      {recurringTemplates.filter((t) => !t.archived).length > 0 && (
        <Card className="p-5">
          <div className="flex items-center gap-2 mb-3">
            <Repeat className="w-4 h-4 text-[#0F2942] dark:text-[#B0C9E8]" />
            <h2 className="text-sm font-bold text-[#0F2942] dark:text-white">
              Modèles d’opérations récurrentes
            </h2>
          </div>
          <div className="flex flex-wrap gap-2">
            {recurringTemplates
              .filter((t) => !t.archived)
              .map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => applyTemplate(tpl)}
                  className="px-3 py-2 rounded-xl border border-[#C3C6CE] dark:border-[#43474D] text-xs font-medium hover:bg-[#F5F3F5] dark:hover:bg-[#292A2C] cursor-pointer tabular-nums mc-press"
                >
                  {tpl.title} · {formatMoney(tpl.amountMinor, tpl.currency)}
                </button>
              ))}
          </div>
        </Card>
      )}
    </div>
  );
};
