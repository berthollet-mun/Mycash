import { z } from 'zod';
import { ID_PATTERN, LIMITS } from './types.ts';

const idSchema = z
  .string()
  .min(1)
  .max(LIMITS.MAX_ID_LEN)
  .regex(new RegExp(ID_PATTERN), 'Identifiant invalide');

export const currencySchema = z.enum(['USD', 'CDF']);

export const walletInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Le nom du portefeuille est requis.')
    .max(LIMITS.MAX_NAME_LEN, `Maximum ${LIMITS.MAX_NAME_LEN} caractères.`),
  type: z.enum([
    'cash',
    'airtel_money',
    'orange_money',
    'mpesa',
    'bank',
    'savings',
    'other',
  ]),
  currency: currencySchema,
  openingAmountMinor: z.number().int().min(0),
  openingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide (AAAA-MM-JJ).'),
});

export const transactionInputSchema = z.object({
  kind: z.enum(['expense', 'income', 'fee_expense', 'adjustment_in', 'adjustment_out']),
  amountMinor: z.number().int().positive('Le montant doit être strictement positif.'),
  currency: currencySchema,
  walletId: idSchema,
  categoryId: z.string().max(LIMITS.MAX_ID_LEN),
  contactId: z.string().max(LIMITS.MAX_ID_LEN),
  scope: z.enum(['personal', 'business']),
  paymentMethod: z.string().trim().max(LIMITS.MAX_NAME_LEN),
  reference: z.string().trim().max(LIMITS.MAX_REF_LEN),
  note: z.string().trim().max(LIMITS.MAX_NOTE_LEN),
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  effectiveTime: z.string().regex(/^\d{2}:\d{2}$/),
});

export const transferInputSchema = z.object({
  fromWalletId: idSchema,
  toWalletId: idSchema,
  outAmountMinor: z.number().int().positive('Le montant sortant doit être positif.'),
  inAmountMinor: z.number().int().positive('Le montant entrant doit être positif.'),
  feeMinor: z.number().int().min(0),
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  note: z.string().trim().max(LIMITS.MAX_NOTE_LEN),
});

export const debtInputSchema = z.object({
  direction: z.enum(['i_owe', 'owed_to_me']),
  contactName: z
    .string()
    .trim()
    .min(1, 'Le nom du contact est requis.')
    .max(LIMITS.MAX_NAME_LEN),
  contactPhone: z.string().trim().max(LIMITS.MAX_PHONE_LEN),
  principalMinor: z.number().int().positive('Le montant principal doit être positif.'),
  currency: currencySchema,
  walletId: z.string().max(LIMITS.MAX_ID_LEN), // '' = no immediate cashflow
  isCreditExpense: z.boolean(),
  categoryId: z.string().max(LIMITS.MAX_ID_LEN),
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dueAt: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
  reason: z.string().trim().max(LIMITS.MAX_REASON_LEN),
  note: z.string().trim().max(LIMITS.MAX_NOTE_LEN),
});

export const budgetInputSchema = z.object({
  name: z.string().trim().min(1, 'Nom requis.').max(LIMITS.MAX_NAME_LEN),
  currency: currencySchema,
  categoryId: z.string().max(LIMITS.MAX_ID_LEN),
  period: z.enum(['day', 'week', 'month', 'year']),
  limitMinor: z.number().int().positive('Le plafond doit être positif.'),
  warningThresholdPct: z.number().int().min(10).max(99),
  criticalThresholdPct: z.number().int().min(50).max(200),
});

export const goalInputSchema = z.object({
  name: z.string().trim().min(1, 'Nom requis.').max(LIMITS.MAX_NAME_LEN),
  currency: currencySchema,
  targetMinor: z.number().int().positive('La cible doit être positive.'),
  deadline: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
  walletId: z.string().max(LIMITS.MAX_ID_LEN),
});

export const exchangeRateInputSchema = z.object({
  rateScaled: z.number().int().positive().max(LIMITS.MAX_RATE_SCALED),
  source: z.string().trim().min(1, 'Indiquez la source du taux.').max(LIMITS.MAX_SOURCE_LEN),
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const safeBackupSchema = z.object({
  app: z.literal('MyCash'),
  version: z.number().int().positive(),
  exportedAt: z.string(),
  wallets: z.array(z.record(z.string(), z.unknown())).max(200).optional(),
  categories: z.array(z.record(z.string(), z.unknown())).max(300).optional(),
  transactions: z.array(z.record(z.string(), z.unknown())).max(10000).optional(),
  debts: z.array(z.record(z.string(), z.unknown())).max(1000).optional(),
  debtPayments: z.array(z.record(z.string(), z.unknown())).max(5000).optional(),
  budgets: z.array(z.record(z.string(), z.unknown())).max(200).optional(),
  exchangeRates: z.array(z.record(z.string(), z.unknown())).max(1000).optional(),
  savingsGoals: z.array(z.record(z.string(), z.unknown())).max(200).optional(),
  goalContributions: z.array(z.record(z.string(), z.unknown())).max(2000).optional(),
});
