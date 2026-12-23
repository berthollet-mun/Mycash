export type CurrencyCode = 'USD' | 'CDF';

export type WalletType =
  | 'cash'
  | 'airtel_money'
  | 'orange_money'
  | 'mpesa'
  | 'bank'
  | 'savings'
  | 'other';

export type TransactionKind =
  | 'expense'
  | 'income'
  | 'fee_expense'
  | 'transfer_out'
  | 'transfer_in'
  | 'fx_out'
  | 'fx_in'
  | 'debt_borrow_in'
  | 'debt_lend_out'
  | 'debt_repayment_out'
  | 'debt_repayment_in'
  | 'savings_out'
  | 'savings_in'
  | 'adjustment_in'
  | 'adjustment_out';

export type OperationGroupKind =
  | 'transfer'
  | 'fx_exchange'
  | 'debt_create'
  | 'debt_repayment'
  | 'savings_contribution'
  | 'credit_expense';

export type RecordStatus = 'confirmed' | 'cancelled';

export type SyncState = 'synced' | 'pending' | 'local' | 'failed' | 'conflict';

export type CategoryType = 'expense' | 'income';

export type DebtDirection = 'i_owe' | 'owed_to_me';

export type DebtStatus =
  | 'open'
  | 'partially_settled'
  | 'settled'
  | 'overdue'
  | 'cancelled';

export type PeriodKind = 'day' | 'week' | 'month' | 'year' | 'custom';

export type ExpenseScope = 'personal' | 'business';

export type ThemePreference = 'light' | 'dark' | 'system';

export type DisplayCurrencyMode = 'separate' | 'convert_usd' | 'convert_cdf';

export type OverdraftPolicy = 'warn' | 'block' | 'allow';

export const ID_PATTERN = '^[a-zA-Z0-9_\\-]+$';
export const GOMA_TIMEZONE = 'Africa/Lubumbashi'; // UTC+2
export const RATE_SCALE = 10000; // 1 USD = rateScaled / 10000 CDF
export const LIMITS = {
  MAX_ID_LEN: 128,
  MAX_NAME_LEN: 80,
  MAX_NOTE_LEN: 500,
  MAX_REF_LEN: 80,
  MAX_PHONE_LEN: 32,
  MAX_REASON_LEN: 240,
  MAX_SOURCE_LEN: 120,
  MAX_USD_MINOR: 1_000_000_000_00, // $1,000,000,000.00
  MAX_CDF_MINOR: 1_000_000_000_000, // 1,000,000,000,000 FC
  MAX_RATE_SCALED: 1_000_000_000, // up to 100,000.0000 CDF per USD
} as const;

export interface UserProfile {
  uid: string;
  displayName: string;
  locale: string;
  timeZone: string;
  onboardingCompleted: boolean;
  offlineCacheConsent: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UserSettings {
  id: 'default';
  uid: string;
  locale: string;
  displayCurrencyMode: DisplayCurrencyMode;
  timeZone: string;
  theme: ThemePreference;
  overdraftPolicy: OverdraftPolicy;
  budgetAlertWarningPct: number;
  budgetAlertCriticalPct: number;
  assistantEnabled: boolean;
  notificationEmail: string;
  weeklyReminderEnabled: boolean;
  updatedAt: string;
}

export interface Wallet {
  id: string;
  uid: string;
  name: string;
  type: WalletType;
  currency: CurrencyCode;
  openingAmountMinor: number;
  openingDate: string; // YYYY-MM-DD in Goma TZ
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  uid: string;
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
  archived: boolean;
  createdAt: string;
}

export interface Contact {
  id: string;
  uid: string;
  name: string;
  phone: string;
  note: string;
  createdAt: string;
  updatedAt: string;
}

export interface Transaction {
  id: string;
  uid: string;
  kind: TransactionKind;
  amountMinor: number; // Always strictly positive integer
  currency: CurrencyCode;
  walletId: string;
  categoryId: string;
  contactId: string;
  debtId: string;
  goalId: string;
  groupId: string;
  scope: ExpenseScope;
  paymentMethod: string;
  reference: string;
  note: string;
  occurredAt: string; // ISO UTC string
  effectiveDate: string; // YYYY-MM-DD in Goma TZ
  status: RecordStatus;
  cancelReason: string;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface OperationGroup {
  id: string;
  uid: string;
  kind: OperationGroupKind;
  linkedEntryIds: string[];
  idempotencyKey: string;
  note: string;
  status: RecordStatus;
  createdAt: string;
}

export interface Debt {
  id: string;
  uid: string;
  direction: DebtDirection;
  contactId: string;
  contactName: string;
  principalMinor: number; // Always positive integer
  currency: CurrencyCode;
  openedAt: string; // ISO UTC string
  dueAt: string; // YYYY-MM-DD or ''
  walletId: string; // '' if tracked without immediate cashflow
  linkedOperationId: string;
  isCreditExpense: boolean;
  reason: string;
  note: string;
  status: RecordStatus; // Cancellation state; computed display status derived dynamically
  cancelReason: string;
  calendarEventId: string;
  createdAt: string;
  updatedAt: string;
}

export interface DebtPayment {
  id: string;
  uid: string;
  debtId: string;
  amountMinor: number; // Positive integer, same currency as debt
  currency: CurrencyCode;
  walletId: string;
  paidAt: string; // ISO UTC string
  effectiveDate: string; // YYYY-MM-DD in Goma TZ
  linkedOperationId: string;
  note: string;
  status: RecordStatus;
  cancelReason: string;
  idempotencyKey: string;
  createdAt: string;
}

export interface Budget {
  id: string;
  uid: string;
  name: string;
  currency: CurrencyCode;
  categoryId: string; // '' = all expense categories
  period: Exclude<PeriodKind, 'custom'>;
  limitMinor: number;
  warningThresholdPct: number;
  criticalThresholdPct: number;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ExchangeRate {
  id: string;
  uid: string;
  baseCurrency: 'USD';
  quoteCurrency: 'CDF';
  rateScaled: number; // integer CDF per 1 USD multiplied by RATE_SCALE (10000)
  effectiveAt: string; // ISO UTC string
  source: string;
  authorUid: string;
  createdAt: string;
}

export interface SavingsGoal {
  id: string;
  uid: string;
  name: string;
  currency: CurrencyCode;
  targetMinor: number;
  deadline: string; // YYYY-MM-DD or ''
  walletId: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GoalContribution {
  id: string;
  uid: string;
  goalId: string;
  amountMinor: number;
  currency: CurrencyCode;
  walletId: string;
  date: string; // YYYY-MM-DD
  linkedOperationId: string;
  note: string;
  status: RecordStatus;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  uid: string;
  action: string;
  entityType: string;
  entityId: string;
  actorUid: string;
  reason: string;
  timestamp: string;
}

export interface RecurringTemplate {
  id: string;
  uid: string;
  title: string;
  kind: 'expense' | 'income';
  amountMinor: number;
  currency: CurrencyCode;
  walletId: string;
  categoryId: string;
  frequency: 'daily' | 'weekly' | 'monthly';
  nextDate: string; // YYYY-MM-DD
  scope: ExpenseScope;
  note: string;
  archived: boolean;
  createdAt: string;
}

export interface ReceiptMetadata {
  id: string;
  uid: string;
  relatedTransactionId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  status: 'extracted' | 'attached';
  createdAt: string;
}

export interface CurrencyTotals {
  USD: number; // cents
  CDF: number; // whole francs
}

export interface WalletBalanceSummary {
  wallet: Wallet;
  confirmedMinor: number;
  pendingDeltaMinor: number;
  projectedMinor: number;
  inflowsMinor: number;
  outflowsMinor: number;
}

export interface DebtSummary {
  debt: Debt;
  paidMinor: number;
  remainingMinor: number;
  displayStatus: DebtStatus;
  payments: DebtPayment[];
}

export interface BudgetSummary {
  budget: Budget;
  consumedMinor: number;
  remainingMinor: number;
  percentUsed: number;
  previousConsumedMinor: number;
  deltaPercent: number | null;
  alertLevel: 'ok' | 'warning' | 'critical';
  periodStart: string;
  periodEnd: string;
}

export interface GoalSummary {
  goal: SavingsGoal;
  contributedMinor: number;
  remainingMinor: number;
  percentComplete: number;
}

export interface CategoryBreakdownItem {
  categoryId: string;
  categoryName: string;
  currency: CurrencyCode;
  amountMinor: number;
  sharePct: number;
  color: string;
}

export interface TimeSeriesPoint {
  label: string;
  dateKey: string;
  incomeUSD: number;
  expenseUSD: number;
  incomeCDF: number;
  expenseCDF: number;
}

export interface FinancialReport {
  periodKind: PeriodKind;
  periodStart: string; // YYYY-MM-DD
  periodEnd: string; // YYYY-MM-DD
  timeZone: string;
  generatedAt: string;
  hasPendingSync: boolean;
  openingBalance: CurrencyTotals;
  closingBalance: CurrencyTotals;
  income: CurrencyTotals;
  expense: CurrencyTotals;
  netCashflow: CurrencyTotals;
  transfersTotal: CurrencyTotals;
  debtBorrowed: CurrencyTotals;
  debtLent: CurrencyTotals;
  debtRepaidOut: CurrencyTotals;
  debtRepaidIn: CurrencyTotals;
  openDebtsIOwe: CurrencyTotals;
  openReceivables: CurrencyTotals;
  expenseByCategoryUSD: CategoryBreakdownItem[];
  expenseByCategoryCDF: CategoryBreakdownItem[];
  series: TimeSeriesPoint[];
  transactionCount: number;
  transactions: Transaction[];
  comparisonIncome: CurrencyTotals;
  comparisonExpense: CurrencyTotals;
  activeRate: ExchangeRate | null;
}
