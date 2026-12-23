import assert from 'node:assert/strict';
import test from 'node:test';
import { getPeriodRange, getPreviousPeriodRange } from '../dates.ts';
import {
  CREDIT_WALLET_ID,
  EXTERNAL_WALLET_ID,
  computeBudgetSummaries,
  computeDebtSummaries,
  computeTotalsByCurrency,
  computeWalletBalances,
  generateFinancialReport,
  validateDebtRepayment,
} from '../ledger.ts';
import {
  convertCdfToUsdMinor,
  convertUsdToCdfMinor,
  formatMoney,
  parseAmountToMinor,
  parseRateToScaled,
} from '../money.ts';
import { Budget, Debt, DebtPayment, Transaction, Wallet } from '../types.ts';

function makeWallet(overrides: Partial<Wallet>): Wallet {
  return {
    id: 'w1',
    uid: 'u1',
    name: 'Cash USD',
    type: 'cash',
    currency: 'USD',
    openingAmountMinor: 0,
    openingDate: '2026-01-01',
    archived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeTx(overrides: Partial<Transaction>): Transaction {
  return {
    id: 'tx1',
    uid: 'u1',
    kind: 'expense',
    amountMinor: 100,
    currency: 'USD',
    walletId: 'w1',
    categoryId: 'cat_alimentation',
    contactId: '',
    debtId: '',
    goalId: '',
    groupId: '',
    scope: 'personal',
    paymentMethod: '',
    reference: '',
    note: '',
    occurredAt: '2026-03-10T10:00:00.000Z',
    effectiveDate: '2026-03-10',
    status: 'confirmed',
    cancelReason: '',
    idempotencyKey: 'idem_1',
    createdAt: '2026-03-10T10:00:00.000Z',
    updatedAt: '2026-03-10T10:00:00.000Z',
    ...overrides,
  };
}

test('Validation §5: Soldes initiaux séparés USD 100 et CDF 50 000 + dépenses séparées', () => {
  const wallets = [
    makeWallet({ id: 'w_usd', currency: 'USD', openingAmountMinor: 10000 }),
    makeWallet({ id: 'w_cdf', name: 'Cash CDF', currency: 'CDF', openingAmountMinor: 50000 }),
  ];
  const txs = [
    makeTx({ id: 't1', walletId: 'w_usd', currency: 'USD', kind: 'expense', amountMinor: 1000 }),
    makeTx({ id: 't2', walletId: 'w_cdf', currency: 'CDF', kind: 'expense', amountMinor: 5000 }),
  ];

  const balances = computeWalletBalances(wallets, txs);
  const totals = computeTotalsByCurrency(balances);
  assert.equal(totals.USD, 9000); // USD 90.00
  assert.equal(totals.CDF, 45000); // CDF 45 000

  const report = generateFinancialReport({
    periodKind: 'month',
    periodStart: '2026-03-01',
    periodEnd: '2026-03-31',
    wallets,
    transactions: txs,
    categories: [],
    debts: [],
    debtPayments: [],
    exchangeRates: [],
  });
  assert.equal(report.expense.USD, 1000);
  assert.equal(report.expense.CDF, 5000);
  assert.equal(formatMoney(report.expense.USD, 'USD'), '10,00 USD');
  assert.equal(formatMoney(report.expense.CDF, 'CDF'), '5 000 FC');
});

test('Validation §5: Transfert interne USD 20 ne modifie ni total USD ni dépenses', () => {
  const wallets = [
    makeWallet({ id: 'w1', currency: 'USD', openingAmountMinor: 10000 }),
    makeWallet({ id: 'w2', name: 'M-Pesa USD', type: 'mpesa', currency: 'USD', openingAmountMinor: 0 }),
  ];
  const txs = [
    makeTx({ id: 't_out', walletId: 'w1', kind: 'transfer_out', amountMinor: 2000, groupId: 'g1' }),
    makeTx({ id: 't_in', walletId: 'w2', kind: 'transfer_in', amountMinor: 2000, groupId: 'g1' }),
  ];

  const balances = computeWalletBalances(wallets, txs);
  assert.equal(balances[0].confirmedMinor, 8000);
  assert.equal(balances[1].confirmedMinor, 2000);
  assert.equal(computeTotalsByCurrency(balances).USD, 10000);

  const report = generateFinancialReport({
    periodKind: 'month',
    periodStart: '2026-03-01',
    periodEnd: '2026-03-31',
    wallets,
    transactions: txs,
    categories: [],
    debts: [],
    debtPayments: [],
    exchangeRates: [],
  });
  assert.equal(report.expense.USD, 0);
  assert.equal(report.income.USD, 0);
  assert.equal(report.transfersTotal.USD, 2000);
});

test('Validation §5: Emprunt USD 30 et remboursement USD 10 sans gonfler revenus/dépenses', () => {
  const wallets = [makeWallet({ id: 'w1', currency: 'USD', openingAmountMinor: 10000 })];
  const debt: Debt = {
    id: 'd1',
    uid: 'u1',
    direction: 'i_owe',
    contactId: 'c1',
    contactName: 'Jean',
    principalMinor: 3000,
    currency: 'USD',
    openedAt: '2026-03-05T10:00:00.000Z',
    dueAt: '2026-04-05',
    walletId: 'w1',
    linkedOperationId: 'tx_borrow',
    isCreditExpense: false,
    reason: 'Avance',
    note: '',
    status: 'confirmed',
    cancelReason: '',
    calendarEventId: '',
    createdAt: '2026-03-05T10:00:00.000Z',
    updatedAt: '2026-03-05T10:00:00.000Z',
  };
  const payment: DebtPayment = {
    id: 'p1',
    uid: 'u1',
    debtId: 'd1',
    amountMinor: 1000,
    currency: 'USD',
    walletId: 'w1',
    paidAt: '2026-03-10T10:00:00.000Z',
    effectiveDate: '2026-03-10',
    linkedOperationId: 'tx_repay',
    note: '',
    status: 'confirmed',
    cancelReason: '',
    idempotencyKey: 'idem_p1',
    createdAt: '2026-03-10T10:00:00.000Z',
  };
  const txs = [
    makeTx({ id: 'tx_borrow', kind: 'debt_borrow_in', amountMinor: 3000, debtId: 'd1', effectiveDate: '2026-03-05' }),
    makeTx({ id: 'tx_repay', kind: 'debt_repayment_out', amountMinor: 1000, debtId: 'd1', effectiveDate: '2026-03-10' }),
  ];

  const balances = computeWalletBalances(wallets, txs);
  assert.equal(balances[0].confirmedMinor, 12000); // 100 + 30 - 10 = 120

  const summaries = computeDebtSummaries([debt], [payment], '2026-03-15');
  assert.equal(summaries[0].remainingMinor, 2000);
  assert.equal(summaries[0].displayStatus, 'partially_settled');

  const report = generateFinancialReport({
    periodKind: 'month',
    periodStart: '2026-03-01',
    periodEnd: '2026-03-31',
    wallets,
    transactions: txs,
    categories: [],
    debts: [debt],
    debtPayments: [payment],
    exchangeRates: [],
  });
  assert.equal(report.income.USD, 0);
  assert.equal(report.expense.USD, 0);
  assert.equal(report.debtBorrowed.USD, 3000);
  assert.equal(report.debtRepaidOut.USD, 1000);
  assert.equal(report.openDebtsIOwe.USD, 2000);
});

test('Refus remboursement excessif et devise incompatible', () => {
  const debt: Debt = {
    id: 'd1',
    uid: 'u1',
    direction: 'i_owe',
    contactId: '',
    contactName: 'Marie',
    principalMinor: 2000,
    currency: 'USD',
    openedAt: '2026-03-01T10:00:00.000Z',
    dueAt: '',
    walletId: '',
    linkedOperationId: '',
    isCreditExpense: false,
    reason: '',
    note: '',
    status: 'confirmed',
    cancelReason: '',
    calendarEventId: '',
    createdAt: '2026-03-01T10:00:00.000Z',
    updatedAt: '2026-03-01T10:00:00.000Z',
  };
  const existing: DebtPayment[] = [
    {
      id: 'p1', uid: 'u1', debtId: 'd1', amountMinor: 1500, currency: 'USD',
      walletId: '', paidAt: '2026-03-02T10:00:00.000Z', effectiveDate: '2026-03-02',
      linkedOperationId: '', note: '', status: 'confirmed', cancelReason: '',
      idempotencyKey: 'k1', createdAt: '2026-03-02T10:00:00.000Z',
    },
  ];
  assert.equal(validateDebtRepayment(debt, existing, 600, 'USD').ok, false);
  assert.equal(validateDebtRepayment(debt, existing, 100, 'CDF').ok, false);
  assert.equal(validateDebtRepayment(debt, existing, 0, 'USD').ok, false);
  const ok = validateDebtRepayment(debt, existing, 500, 'USD');
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.remainingAfter, 0);
});

test('Exact integer parsing and scaled FX conversion (HALF_UP)', () => {
  assert.equal(parseAmountToMinor('12,50', 'USD'), 1250);
  assert.equal(parseAmountToMinor('100.01', 'USD'), 10001);
  assert.equal(parseAmountToMinor('10.123', 'USD'), null);
  assert.equal(parseAmountToMinor('5 000', 'CDF'), 5000);
  assert.equal(parseAmountToMinor('5000.5', 'CDF'), null);
  assert.equal(parseAmountToMinor('0', 'USD'), null);

  const rate = parseRateToScaled('2850,5');
  assert.equal(rate, 28505000);
  assert.equal(convertUsdToCdfMinor(1000, rate!), 28505); // 10 USD * 2850.5
  assert.equal(convertCdfToUsdMinor(28505, rate!), 1000); // exact inverse
});

test('Opération annulée exclue des soldes et budgets', () => {
  const wallets = [makeWallet({ id: 'w1', openingAmountMinor: 5000 })];
  const txs = [
    makeTx({ id: 't1', amountMinor: 2000, status: 'confirmed' }),
    makeTx({ id: 't2', amountMinor: 1000, status: 'cancelled' }),
  ];
  assert.equal(computeWalletBalances(wallets, txs)[0].confirmedMinor, 3000);

  const budget: Budget = {
    id: 'b1', uid: 'u1', name: 'Repas', currency: 'USD', categoryId: 'cat_alimentation',
    period: 'month', limitMinor: 2500, warningThresholdPct: 80, criticalThresholdPct: 100,
    archived: false, createdAt: '', updatedAt: '',
  };
  const bSum = computeBudgetSummaries([budget], txs, '2026-03-15');
  assert.equal(bSum[0].consumedMinor, 2000);
  assert.equal(bSum[0].percentUsed, 80);
  assert.equal(bSum[0].alertLevel, 'warning');
});

test('Frontières de semaine (lundi à dimanche) et année (janvier à décembre)', () => {
  // Sunday 2026-03-15 belongs to week 2026-03-09 .. 2026-03-15
  const sunWeek = getPeriodRange('week', '2026-03-15');
  assert.equal(sunWeek.start, '2026-03-09');
  assert.equal(sunWeek.end, '2026-03-15');

  // Monday 2026-03-16 starts next week
  const monWeek = getPeriodRange('week', '2026-03-16');
  assert.equal(monWeek.start, '2026-03-16');
  assert.equal(monWeek.end, '2026-03-22');

  const prevMonth = getPreviousPeriodRange('month', '2026-01-01', '2026-01-31');
  assert.equal(prevMonth.start, '2025-12-01');
  assert.equal(prevMonth.end, '2025-12-31');

  const yearRange = getPeriodRange('year', '2026-07-04');
  assert.equal(yearRange.start, '2026-01-01');
  assert.equal(yearRange.end, '2026-12-31');
});

test('Soldes en attente séparés des soldes confirmés', () => {
  const wallets = [makeWallet({ id: 'w1', openingAmountMinor: 10000 })];
  const txs = [
    makeTx({ id: 't_ok', amountMinor: 1000 }),
    makeTx({ id: 't_pend', amountMinor: 500 }),
  ];
  const res = computeWalletBalances(wallets, txs, new Set(['t_pend']))[0];
  assert.equal(res.confirmedMinor, 9000);
  assert.equal(res.pendingDeltaMinor, -500);
  assert.equal(res.projectedMinor, 8500);
});

test('Porte-monnaie réel: 20 USD et 10 000 FC inchangés sans action explicite sur le portefeuille', () => {
  const wallets = [
    makeWallet({ id: 'w_usd', name: 'Espèces USD', currency: 'USD', openingAmountMinor: 2000 }),
    makeWallet({ id: 'w_cdf', name: 'Espèces CDF', currency: 'CDF', openingAmountMinor: 10000 }),
  ];

  // Dépense hors portefeuille suivi + achat à crédit => ne touchent JAMAIS les soldes réels
  const untrackedTxs = [
    makeTx({ id: 't_ext', walletId: EXTERNAL_WALLET_ID, currency: 'CDF', kind: 'expense', amountMinor: 2000 }),
    makeTx({ id: 't_cred', walletId: CREDIT_WALLET_ID, currency: 'USD', kind: 'expense', amountMinor: 1500 }),
  ];
  const untouchedTotals = computeTotalsByCurrency(computeWalletBalances(wallets, untrackedTxs));
  assert.equal(untouchedTotals.USD, 2000);
  assert.equal(untouchedTotals.CDF, 10000);

  // Seule une dépense explicitement rattachée à w_cdf déduit 2 000 FC
  const explicitTxs = [
    ...untrackedTxs,
    makeTx({ id: 't_moto', walletId: 'w_cdf', currency: 'CDF', kind: 'expense', amountMinor: 2000, note: 'Transport moto' }),
  ];
  const afterExplicitTotals = computeTotalsByCurrency(computeWalletBalances(wallets, explicitTxs));
  assert.equal(afterExplicitTotals.USD, 2000);
  assert.equal(afterExplicitTotals.CDF, 8000);
});
