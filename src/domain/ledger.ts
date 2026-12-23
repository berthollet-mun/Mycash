import {
  addDays,
  getPeriodRange,
  getPreviousPeriodRange,
  todayGomaDateKey,
} from './dates.ts';
import { getLatestExchangeRate } from './money.ts';
import {
  Budget,
  BudgetSummary,
  Category,
  CategoryBreakdownItem,
  CurrencyCode,
  CurrencyTotals,
  Debt,
  DebtPayment,
  DebtStatus,
  DebtSummary,
  ExchangeRate,
  FinancialReport,
  GoalContribution,
  GoalSummary,
  PeriodKind,
  SavingsGoal,
  TimeSeriesPoint,
  Transaction,
  TransactionKind,
  Wallet,
  WalletBalanceSummary,
} from './types.ts';

/**
 * Determine if a transaction kind increases or decreases a wallet's cash balance.
 */
export function getCashflowSign(kind: TransactionKind): 1 | -1 {
  switch (kind) {
    case 'income':
    case 'transfer_in':
    case 'fx_in':
    case 'debt_borrow_in':
    case 'debt_repayment_in':
    case 'savings_in':
    case 'adjustment_in':
      return 1;
    case 'expense':
    case 'fee_expense':
    case 'transfer_out':
    case 'fx_out':
    case 'debt_lend_out':
    case 'debt_repayment_out':
    case 'savings_out':
    case 'adjustment_out':
      return -1;
  }
}

export function isOperatingIncome(kind: TransactionKind): boolean {
  return kind === 'income';
}

export function isOperatingExpense(kind: TransactionKind): boolean {
  return kind === 'expense' || kind === 'fee_expense';
}

export function getTransactionKindLabel(kind: TransactionKind): string {
  const labels: Record<TransactionKind, string> = {
    expense: 'Dépense',
    income: 'Revenu',
    fee_expense: 'Frais',
    transfer_out: 'Transfert sortant',
    transfer_in: 'Transfert entrant',
    fx_out: 'Change sortant',
    fx_in: 'Change entrant',
    debt_borrow_in: 'Emprunt reçu',
    debt_lend_out: 'Prêt accordé',
    debt_repayment_out: 'Remboursement dette',
    debt_repayment_in: 'Remboursement reçu',
    savings_out: 'Vers épargne',
    savings_in: "Depuis l'épargne",
    adjustment_in: 'Ajustement +',
    adjustment_out: 'Ajustement −',
  };
  return labels[kind];
}

export function emptyCurrencyTotals(): CurrencyTotals {
  return { USD: 0, CDF: 0 };
}

export const EXTERNAL_WALLET_ID = 'external_untracked';
export const CREDIT_WALLET_ID = 'virtual_credit';

export function getWalletDisplayName(
  walletId: string,
  walletNames: Map<string, string>,
  fallback = 'Portefeuille supprimé'
): string {
  const existing = walletNames.get(walletId);
  if (existing) return existing;
  if (walletId === EXTERNAL_WALLET_ID) return 'Hors portefeuille suivi';
  if (walletId === CREDIT_WALLET_ID) return 'Achat à crédit';
  return fallback;
}

/**
 * Compute wallet balances strictly from opening balance + confirmed entries.
 * Provisional pending entries (local/pending queue IDs) are tracked separately.
 */
export function computeWalletBalances(
  wallets: Wallet[],
  transactions: Transaction[],
  pendingTransactionIds: Set<string> = new Set(),
  asOfDate?: string
): WalletBalanceSummary[] {
  const map = new Map<
    string,
    { confirmed: number; pendingDelta: number; inflows: number; outflows: number }
  >();

  for (const w of wallets) {
    map.set(w.id, {
      confirmed: w.openingAmountMinor,
      pendingDelta: 0,
      inflows: 0,
      outflows: 0,
    });
  }

  for (const tx of transactions) {
    if (tx.status !== 'confirmed') continue;
    if (asOfDate && tx.effectiveDate > asOfDate) continue;
    const entry = map.get(tx.walletId);
    if (!entry) continue;

    const sign = getCashflowSign(tx.kind);
    const signedDelta = sign * tx.amountMinor;

    if (pendingTransactionIds.has(tx.id)) {
      entry.pendingDelta += signedDelta;
    } else {
      entry.confirmed += signedDelta;
      if (sign === 1) entry.inflows += tx.amountMinor;
      else entry.outflows += tx.amountMinor;
    }
  }

  return wallets.map((wallet) => {
    const s = map.get(wallet.id)!;
    return {
      wallet,
      confirmedMinor: s.confirmed,
      pendingDeltaMinor: s.pendingDelta,
      projectedMinor: s.confirmed + s.pendingDelta,
      inflowsMinor: s.inflows,
      outflowsMinor: s.outflows,
    };
  });
}

export function computeTotalsByCurrency(
  walletBalances: WalletBalanceSummary[],
  includeArchived = false
): CurrencyTotals {
  const totals = emptyCurrencyTotals();
  for (const wb of walletBalances) {
    if (!includeArchived && wb.wallet.archived) continue;
    totals[wb.wallet.currency] += wb.confirmedMinor;
  }
  return totals;
}

export function computePendingTotalsByCurrency(
  walletBalances: WalletBalanceSummary[]
): CurrencyTotals {
  const totals = emptyCurrencyTotals();
  for (const wb of walletBalances) {
    if (wb.wallet.archived) continue;
    totals[wb.wallet.currency] += wb.pendingDeltaMinor;
  }
  return totals;
}

/**
 * Compute debt remaining amount and display status from principal - validated payments.
 */
export function computeDebtSummaries(
  debts: Debt[],
  payments: DebtPayment[],
  referenceDateKey: string = todayGomaDateKey()
): DebtSummary[] {
  const byDebt = new Map<string, DebtPayment[]>();
  for (const p of payments) {
    const list = byDebt.get(p.debtId) ?? [];
    list.push(p);
    byDebt.set(p.debtId, list);
  }

  return debts.map((debt) => {
    const debtPayments = (byDebt.get(debt.id) ?? []).sort((a, b) =>
      b.paidAt.localeCompare(a.paidAt)
    );
    const paidMinor = debtPayments
      .filter((p) => p.status === 'confirmed')
      .reduce((acc, p) => acc + p.amountMinor, 0);
    const remainingMinor = Math.max(0, debt.principalMinor - paidMinor);

    let displayStatus: DebtStatus;
    if (debt.status === 'cancelled') {
      displayStatus = 'cancelled';
    } else if (remainingMinor === 0) {
      displayStatus = 'settled';
    } else if (debt.dueAt && debt.dueAt < referenceDateKey) {
      displayStatus = 'overdue';
    } else if (paidMinor > 0) {
      displayStatus = 'partially_settled';
    } else {
      displayStatus = 'open';
    }

    return {
      debt,
      paidMinor,
      remainingMinor,
      displayStatus,
      payments: debtPayments,
    };
  });
}

export function computeOpenDebtTotals(summaries: DebtSummary[]): {
  iOwe: CurrencyTotals;
  owedToMe: CurrencyTotals;
} {
  const iOwe = emptyCurrencyTotals();
  const owedToMe = emptyCurrencyTotals();
  for (const s of summaries) {
    if (s.debt.status === 'cancelled' || s.remainingMinor === 0) continue;
    if (s.debt.direction === 'i_owe') {
      iOwe[s.debt.currency] += s.remainingMinor;
    } else {
      owedToMe[s.debt.currency] += s.remainingMinor;
    }
  }
  return { iOwe, owedToMe };
}

/**
 * Validate a proposed debt repayment (currency match + no overpayment).
 */
export function validateDebtRepayment(
  debt: Debt,
  existingPayments: DebtPayment[],
  proposedMinor: number,
  proposedCurrency: CurrencyCode
): { ok: true; remainingAfter: number } | { ok: false; error: string } {
  if (debt.status === 'cancelled') {
    return { ok: false, error: 'Cette dette ou créance a été annulée.' };
  }
  if (proposedCurrency !== debt.currency) {
    return {
      ok: false,
      error: `Devise incompatible : le remboursement doit être en ${debt.currency}.`,
    };
  }
  if (!Number.isSafeInteger(proposedMinor) || proposedMinor <= 0) {
    return { ok: false, error: 'Le montant du remboursement doit être supérieur à zéro.' };
  }
  const alreadyPaid = existingPayments
    .filter((p) => p.debtId === debt.id && p.status === 'confirmed')
    .reduce((acc, p) => acc + p.amountMinor, 0);
  const remaining = Math.max(0, debt.principalMinor - alreadyPaid);
  if (proposedMinor > remaining) {
    return {
      ok: false,
      error: 'Ce remboursement dépasse le montant restant dû.',
    };
  }
  return { ok: true, remainingAfter: remaining - proposedMinor };
}

/**
 * Compute budget usage for the active period and compare with previous period.
 */
export function computeBudgetSummaries(
  budgets: Budget[],
  transactions: Transaction[],
  anchorDateKey: string = todayGomaDateKey()
): BudgetSummary[] {
  return budgets
    .filter((b) => !b.archived)
    .map((budget) => {
      const range = getPeriodRange(budget.period, anchorDateKey);
      const prevRange = getPreviousPeriodRange(budget.period, range.start, range.end);

      const sumRange = (start: string, end: string) =>
        transactions
          .filter(
            (tx) =>
              tx.status === 'confirmed' &&
              isOperatingExpense(tx.kind) &&
              tx.currency === budget.currency &&
              tx.effectiveDate >= start &&
              tx.effectiveDate <= end &&
              (budget.categoryId === '' || tx.categoryId === budget.categoryId)
          )
          .reduce((acc, tx) => acc + tx.amountMinor, 0);

      const consumedMinor = sumRange(range.start, range.end);
      const previousConsumedMinor = sumRange(prevRange.start, prevRange.end);
      const remainingMinor = Math.max(0, budget.limitMinor - consumedMinor);
      const percentUsed =
        budget.limitMinor > 0 ? Math.round((consumedMinor * 100) / budget.limitMinor) : 0;

      const deltaPercent =
        previousConsumedMinor > 0
          ? Math.round(((consumedMinor - previousConsumedMinor) * 100) / previousConsumedMinor)
          : null;

      let alertLevel: 'ok' | 'warning' | 'critical' = 'ok';
      if (percentUsed >= budget.criticalThresholdPct) alertLevel = 'critical';
      else if (percentUsed >= budget.warningThresholdPct) alertLevel = 'warning';

      return {
        budget,
        consumedMinor,
        remainingMinor,
        percentUsed,
        previousConsumedMinor,
        deltaPercent,
        alertLevel,
        periodStart: range.start,
        periodEnd: range.end,
      };
    });
}

export function computeGoalSummaries(
  goals: SavingsGoal[],
  contributions: GoalContribution[]
): GoalSummary[] {
  return goals
    .filter((g) => !g.archived)
    .map((goal) => {
      const contributedMinor = contributions
        .filter((c) => c.goalId === goal.id && c.status === 'confirmed')
        .reduce((acc, c) => acc + c.amountMinor, 0);
      const remainingMinor = Math.max(0, goal.targetMinor - contributedMinor);
      const percentComplete =
        goal.targetMinor > 0
          ? Math.min(100, Math.round((contributedMinor * 100) / goal.targetMinor))
          : 0;
      return {
        goal,
        contributedMinor,
        remainingMinor,
        percentComplete,
      };
    });
}

function buildCategoryBreakdown(
  transactions: Transaction[],
  categories: Category[],
  currency: CurrencyCode
): CategoryBreakdownItem[] {
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const sums = new Map<string, number>();
  let total = 0;

  for (const tx of transactions) {
    if (tx.status !== 'confirmed') continue;
    if (!isOperatingExpense(tx.kind)) continue;
    if (tx.currency !== currency) continue;
    sums.set(tx.categoryId, (sums.get(tx.categoryId) ?? 0) + tx.amountMinor);
    total += tx.amountMinor;
  }

  return [...sums.entries()]
    .map(([categoryId, amountMinor]) => {
      const cat = catMap.get(categoryId);
      return {
        categoryId,
        categoryName: cat?.name ?? 'Non classée',
        currency,
        amountMinor,
        sharePct: total > 0 ? Math.round((amountMinor * 100) / total) : 0,
        color: cat?.color ?? '#74777E',
      };
    })
    .sort((a, b) => b.amountMinor - a.amountMinor);
}

const MONTH_LABELS = [
  'Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin',
  'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc',
];

function buildSeries(
  periodKind: PeriodKind,
  periodStart: string,
  periodEnd: string,
  transactions: Transaction[]
): TimeSeriesPoint[] {
  const buckets = new Map<string, TimeSeriesPoint>();

  if (periodKind === 'year') {
    const year = periodStart.slice(0, 4);
    for (let m = 1; m <= 12; m++) {
      const key = `${year}-${String(m).padStart(2, '0')}`;
      buckets.set(key, {
        label: MONTH_LABELS[m - 1],
        dateKey: key,
        incomeUSD: 0,
        expenseUSD: 0,
        incomeCDF: 0,
        expenseCDF: 0,
      });
    }
    for (const tx of transactions) {
      if (tx.status !== 'confirmed') continue;
      const key = tx.effectiveDate.slice(0, 7);
      const b = buckets.get(key);
      if (!b) continue;
      if (isOperatingIncome(tx.kind)) {
        if (tx.currency === 'USD') b.incomeUSD += tx.amountMinor;
        else b.incomeCDF += tx.amountMinor;
      } else if (isOperatingExpense(tx.kind)) {
        if (tx.currency === 'USD') b.expenseUSD += tx.amountMinor;
        else b.expenseCDF += tx.amountMinor;
      }
    }
    return [...buckets.values()];
  }

  // Daily buckets (cap at 62 days; if wider, aggregate by month)
  let cursor = periodStart;
  let dayCount = 0;
  while (cursor <= periodEnd && dayCount < 65) {
    buckets.set(cursor, {
      label: `${cursor.slice(8, 10)}/${cursor.slice(5, 7)}`,
      dateKey: cursor,
      incomeUSD: 0,
      expenseUSD: 0,
      incomeCDF: 0,
      expenseCDF: 0,
    });
    cursor = addDays(cursor, 1);
    dayCount++;
  }

  if (cursor <= periodEnd) {
    // Wider than 65 days: group by YYYY-MM
    buckets.clear();
    for (const tx of transactions) {
      if (tx.status !== 'confirmed') continue;
      const key = tx.effectiveDate.slice(0, 7);
      if (!buckets.has(key)) {
        const mIdx = Number(key.slice(5, 7)) - 1;
        buckets.set(key, {
          label: `${MONTH_LABELS[mIdx] ?? key.slice(5, 7)} ${key.slice(2, 4)}`,
          dateKey: key,
          incomeUSD: 0,
          expenseUSD: 0,
          incomeCDF: 0,
          expenseCDF: 0,
        });
      }
      const b = buckets.get(key)!;
      if (isOperatingIncome(tx.kind)) {
        if (tx.currency === 'USD') b.incomeUSD += tx.amountMinor;
        else b.incomeCDF += tx.amountMinor;
      } else if (isOperatingExpense(tx.kind)) {
        if (tx.currency === 'USD') b.expenseUSD += tx.amountMinor;
        else b.expenseCDF += tx.amountMinor;
      }
    }
    return [...buckets.values()].sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  }

  for (const tx of transactions) {
    if (tx.status !== 'confirmed') continue;
    const b = buckets.get(tx.effectiveDate);
    if (!b) continue;
    if (isOperatingIncome(tx.kind)) {
      if (tx.currency === 'USD') b.incomeUSD += tx.amountMinor;
      else b.incomeCDF += tx.amountMinor;
    } else if (isOperatingExpense(tx.kind)) {
      if (tx.currency === 'USD') b.expenseUSD += tx.amountMinor;
      else b.expenseCDF += tx.amountMinor;
    }
  }
  return [...buckets.values()];
}

export function generateFinancialReport(params: {
  periodKind: PeriodKind;
  periodStart: string;
  periodEnd: string;
  wallets: Wallet[];
  transactions: Transaction[];
  categories: Category[];
  debts: Debt[];
  debtPayments: DebtPayment[];
  exchangeRates: ExchangeRate[];
  pendingTransactionIds?: Set<string>;
  walletFilterId?: string;
  categoryFilterId?: string;
  currencyFilter?: CurrencyCode | 'ALL';
}): FinancialReport {
  const {
    periodKind,
    periodStart,
    periodEnd,
    wallets,
    transactions,
    categories,
    debts,
    debtPayments,
    exchangeRates,
    pendingTransactionIds = new Set(),
    walletFilterId = '',
    categoryFilterId = '',
    currencyFilter = 'ALL',
  } = params;

  const filteredWallets = walletFilterId
    ? wallets.filter((w) => w.id === walletFilterId)
    : wallets;

  const scopedTxs = transactions.filter((tx) => {
    if (walletFilterId && tx.walletId !== walletFilterId) return false;
    if (categoryFilterId && tx.categoryId !== categoryFilterId) return false;
    if (currencyFilter !== 'ALL' && tx.currency !== currencyFilter) return false;
    return true;
  });

  const periodTxs = scopedTxs
    .filter((tx) => tx.effectiveDate >= periodStart && tx.effectiveDate <= periodEnd)
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

  const dayBeforeStart = addDays(periodStart, -1);
  const openingBalances = computeWalletBalances(
    filteredWallets,
    transactions.filter((tx) => (currencyFilter === 'ALL' ? true : tx.currency === currencyFilter)),
    new Set(),
    dayBeforeStart
  );
  const closingBalances = computeWalletBalances(
    filteredWallets,
    transactions.filter((tx) => (currencyFilter === 'ALL' ? true : tx.currency === currencyFilter)),
    new Set(),
    periodEnd
  );

  const income = emptyCurrencyTotals();
  const expense = emptyCurrencyTotals();
  const netCashflow = emptyCurrencyTotals();
  const transfersTotal = emptyCurrencyTotals();
  const debtBorrowed = emptyCurrencyTotals();
  const debtLent = emptyCurrencyTotals();
  const debtRepaidOut = emptyCurrencyTotals();
  const debtRepaidIn = emptyCurrencyTotals();

  let hasPendingSync = false;
  for (const tx of periodTxs) {
    if (pendingTransactionIds.has(tx.id)) hasPendingSync = true;
    if (tx.status !== 'confirmed') continue;
    const sign = getCashflowSign(tx.kind);
    netCashflow[tx.currency] += sign * tx.amountMinor;

    if (isOperatingIncome(tx.kind)) income[tx.currency] += tx.amountMinor;
    else if (isOperatingExpense(tx.kind)) expense[tx.currency] += tx.amountMinor;
    else if (tx.kind === 'transfer_out') transfersTotal[tx.currency] += tx.amountMinor;
    else if (tx.kind === 'debt_borrow_in') debtBorrowed[tx.currency] += tx.amountMinor;
    else if (tx.kind === 'debt_lend_out') debtLent[tx.currency] += tx.amountMinor;
    else if (tx.kind === 'debt_repayment_out') debtRepaidOut[tx.currency] += tx.amountMinor;
    else if (tx.kind === 'debt_repayment_in') debtRepaidIn[tx.currency] += tx.amountMinor;
  }

  const prevRange = getPreviousPeriodRange(periodKind, periodStart, periodEnd);
  const comparisonIncome = emptyCurrencyTotals();
  const comparisonExpense = emptyCurrencyTotals();
  for (const tx of scopedTxs) {
    if (tx.status !== 'confirmed') continue;
    if (tx.effectiveDate < prevRange.start || tx.effectiveDate > prevRange.end) continue;
    if (isOperatingIncome(tx.kind)) comparisonIncome[tx.currency] += tx.amountMinor;
    else if (isOperatingExpense(tx.kind)) comparisonExpense[tx.currency] += tx.amountMinor;
  }

  const debtSummaries = computeDebtSummaries(debts, debtPayments, periodEnd);
  const openDebtTotals = computeOpenDebtTotals(debtSummaries);

  return {
    periodKind,
    periodStart,
    periodEnd,
    timeZone: 'Africa/Lubumbashi',
    generatedAt: new Date().toISOString(),
    hasPendingSync,
    openingBalance: computeTotalsByCurrency(openingBalances, true),
    closingBalance: computeTotalsByCurrency(closingBalances, true),
    income,
    expense,
    netCashflow,
    transfersTotal,
    debtBorrowed,
    debtLent,
    debtRepaidOut,
    debtRepaidIn,
    openDebtsIOwe: openDebtTotals.iOwe,
    openReceivables: openDebtTotals.owedToMe,
    expenseByCategoryUSD: buildCategoryBreakdown(periodTxs, categories, 'USD'),
    expenseByCategoryCDF: buildCategoryBreakdown(periodTxs, categories, 'CDF'),
    series: buildSeries(periodKind, periodStart, periodEnd, periodTxs),
    transactionCount: periodTxs.filter((t) => t.status === 'confirmed').length,
    transactions: periodTxs,
    comparisonIncome,
    comparisonExpense,
    activeRate: getLatestExchangeRate(exchangeRates),
  };
}
