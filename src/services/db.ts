import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  deleteDoc,
} from 'firebase/firestore';
import { DEFAULT_CATEGORIES } from '../domain/defaults.ts';
import { gomaDateTimeToIso, todayGomaDateKey } from '../domain/dates.ts';
import { computeNextDueDate } from '../domain/recurring.ts';
import {
  AuditLog,
  Budget,
  Category,
  Contact,
  CurrencyCode,
  Debt,
  DebtDirection,
  DebtPayment,
  ExchangeRate,
  ExpenseScope,
  GoalContribution,
  OperationGroup,
  RecurringTemplate,
  SavingsGoal,
  Transaction,
  TransactionKind,
  UserProfile,
  UserSettings,
  Wallet,
  WalletType,
} from '../domain/types.ts';
import { OperationType, db, handleFirestoreError } from '../firebase/firebase.ts';

export function makeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
  return `${prefix}_${rand}`;
}

export interface UserFinancialSnapshot {
  profile: UserProfile | null;
  settings: UserSettings | null;
  wallets: Wallet[];
  categories: Category[];
  contacts: Contact[];
  transactions: Transaction[];
  debts: Debt[];
  debtPayments: DebtPayment[];
  budgets: Budget[];
  exchangeRates: ExchangeRate[];
  savingsGoals: SavingsGoal[];
  goalContributions: GoalContribution[];
  recurringTemplates: RecurringTemplate[];
  auditLogs: AuditLog[];
  pendingTxIds: Set<string>;
  pendingSyncCount: number;
}

let offlineQueuedWrites = 0;
const offlineQueuedListeners = new Set<(count: number) => void>();

function notifyOfflineQueuedWrites() {
  for (const listener of offlineQueuedListeners) {
    listener(offlineQueuedWrites);
  }
}

export function subscribeOfflineQueuedWrites(listener: (count: number) => void): () => void {
  offlineQueuedListeners.add(listener);
  listener(offlineQueuedWrites);
  return () => {
    offlineQueuedListeners.delete(listener);
  };
}

const OFFLINE_LOCAL_ENQUEUE_MS = 180;
const FLAKY_NETWORK_FALLBACK_MS = 2200;

function isOfflineLikeError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('unavailable') ||
    msg.includes('offline') ||
    msg.includes('network') ||
    msg.includes('failed to get document')
  );
}

/**
 * Firestore's persistentLocalCache commits writes to IndexedDB synchronously and
 * updates local onSnapshot listeners immediately, but the returned Promise waits
 * indefinitely for a server ACK while offline. Resolve once locally queued so
 * the loading overlay never hangs; Firestore syncs automatically on reconnect.
 */
async function waitForWrite(writePromise: Promise<unknown>): Promise<void> {
  let settled = false;
  let queuedForSync = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const tracked = writePromise.then(
    () => {
      if (queuedForSync) {
        offlineQueuedWrites = Math.max(0, offlineQueuedWrites - 1);
        notifyOfflineQueuedWrites();
      }
    },
    (err) => {
      if (queuedForSync) {
        offlineQueuedWrites = Math.max(0, offlineQueuedWrites - 1);
        notifyOfflineQueuedWrites();
        console.error('Delayed Firestore sync error:', err);
        return;
      }
      throw err;
    }
  );

  const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
  const timeoutMs = isOffline ? OFFLINE_LOCAL_ENQUEUE_MS : FLAKY_NETWORK_FALLBACK_MS;

  await new Promise<void>((resolve, reject) => {
    timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      queuedForSync = true;
      offlineQueuedWrites += 1;
      notifyOfflineQueuedWrites();
      resolve();
    }, timeoutMs);

    tracked.then(
      () => {
        if (settled) return;
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        resolve();
      },
      (err) => {
        if (settled) return;
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        if (typeof navigator !== 'undefined' && !navigator.onLine && isOfflineLikeError(err)) {
          resolve();
          return;
        }
        reject(err);
      }
    );
  });
}

const nowIso = () => new Date().toISOString();

function userCol(uid: string, name: string) {
  return collection(db, 'users', uid, name);
}

function userDoc(uid: string, name: string, id: string) {
  return doc(db, 'users', uid, name, id);
}

function appendAudit(
  batch: ReturnType<typeof writeBatch>,
  uid: string,
  action: string,
  entityType: string,
  entityId: string,
  reason = ''
) {
  const logId = makeId('log');
  const log: AuditLog = {
    id: logId,
    uid,
    action,
    entityType,
    entityId,
    actorUid: uid,
    reason: reason.slice(0, 240),
    timestamp: nowIso(),
  };
  batch.set(userDoc(uid, 'audit_logs', logId), log);
}

export async function ensureUserProfile(
  uid: string,
  fallbackDisplayName: string,
  email: string
): Promise<UserProfile> {
  const profileRef = doc(db, 'users', uid);
  try {
    const snap = await getDoc(profileRef);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const ts = nowIso();
    const profile: UserProfile = {
      uid,
      displayName: (fallbackDisplayName || 'Utilisateur').slice(0, 80),
      locale: 'fr-CD',
      timeZone: 'Africa/Lubumbashi',
      onboardingCompleted: false,
      offlineCacheConsent: true,
      createdAt: ts,
      updatedAt: ts,
    };
    const settings: UserSettings = {
      id: 'default',
      uid,
      locale: 'fr-CD',
      displayCurrencyMode: 'separate',
      timeZone: 'Africa/Lubumbashi',
      theme: 'system',
      overdraftPolicy: 'warn',
      budgetAlertWarningPct: 80,
      budgetAlertCriticalPct: 100,
      assistantEnabled: true,
      notificationEmail: email.slice(0, 120),
      weeklyReminderEnabled: false,
      updatedAt: ts,
    };
    const batch = writeBatch(db);
    batch.set(profileRef, profile);
    batch.set(userDoc(uid, 'settings', 'default'), settings);
    await waitForWrite(batch.commit());
    return profile;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }
}

export async function completeOnboarding(params: {
  uid: string;
  displayName: string;
  displayCurrencyMode: 'separate' | 'convert_usd' | 'convert_cdf';
  offlineCacheConsent: boolean;
  initialWallets: Array<{
    name: string;
    type: WalletType;
    currency: CurrencyCode;
    openingAmountMinor: number;
  }>;
}): Promise<void> {
  const { uid, displayName, displayCurrencyMode, offlineCacheConsent, initialWallets } = params;
  const ts = nowIso();
  const today = todayGomaDateKey();
  const batch = writeBatch(db);

  batch.update(doc(db, 'users', uid), {
    displayName: displayName.trim().slice(0, 80),
    onboardingCompleted: true,
    offlineCacheConsent,
    updatedAt: ts,
  });

  batch.update(userDoc(uid, 'settings', 'default'), {
    displayCurrencyMode,
    updatedAt: ts,
  });

  // Seed default French categories once during explicit onboarding
  for (const cat of DEFAULT_CATEGORIES) {
    const categoryDoc: Category = {
      id: cat.id,
      uid,
      name: cat.name,
      type: cat.type,
      icon: cat.icon,
      color: cat.color,
      archived: false,
      createdAt: ts,
    };
    batch.set(userDoc(uid, 'categories', cat.id), categoryDoc);
  }

  for (const w of initialWallets) {
    const id = makeId('wal');
    const wallet: Wallet = {
      id,
      uid,
      name: w.name.trim().slice(0, 80),
      type: w.type,
      currency: w.currency,
      openingAmountMinor: w.openingAmountMinor,
      openingDate: today,
      archived: false,
      createdAt: ts,
      updatedAt: ts,
    };
    batch.set(userDoc(uid, 'wallets', id), wallet);
  }

  appendAudit(batch, uid, 'onboarding_completed', 'user', uid, 'Configuration initiale');

  try {
    await waitForWrite(batch.commit());
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/onboarding`);
  }
}

export async function updateProfile(
  uid: string,
  patch: Partial<Pick<UserProfile, 'displayName' | 'offlineCacheConsent'>>
): Promise<void> {
  try {
    await waitForWrite(
      updateDoc(doc(db, 'users', uid), {
        ...patch,
        updatedAt: nowIso(),
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function updateSettings(
  uid: string,
  patch: Partial<Omit<UserSettings, 'id' | 'uid' | 'updatedAt'>>
): Promise<void> {
  try {
    await waitForWrite(
      updateDoc(userDoc(uid, 'settings', 'default'), {
        ...patch,
        updatedAt: nowIso(),
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/settings/default`);
  }
}

export async function createWallet(
  uid: string,
  input: Omit<Wallet, 'id' | 'uid' | 'archived' | 'createdAt' | 'updatedAt'>
): Promise<Wallet> {
  const id = makeId('wal');
  const ts = nowIso();
  const wallet: Wallet = {
    id,
    uid,
    name: input.name.trim().slice(0, 80),
    type: input.type,
    currency: input.currency,
    openingAmountMinor: input.openingAmountMinor,
    openingDate: input.openingDate,
    archived: false,
    createdAt: ts,
    updatedAt: ts,
  };
  const batch = writeBatch(db);
  batch.set(userDoc(uid, 'wallets', id), wallet);
  appendAudit(batch, uid, 'wallet_created', 'wallet', id, wallet.name);
  try {
    await waitForWrite(batch.commit());
    return wallet;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${uid}/wallets/${id}`);
  }
}

export async function updateWallet(
  uid: string,
  walletId: string,
  patch: Partial<Pick<Wallet, 'name' | 'type' | 'openingAmountMinor' | 'openingDate' | 'archived'>>
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(userDoc(uid, 'wallets', walletId), {
    ...patch,
    updatedAt: nowIso(),
  });
  appendAudit(batch, uid, 'wallet_updated', 'wallet', walletId, patch.name ?? '');
  try {
    await waitForWrite(batch.commit());
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/wallets/${walletId}`);
  }
}

export async function deleteArchivedWallet(uid: string, wallet: Wallet): Promise<void> {
  if (!wallet.archived) {
    throw new Error('Archivez d’abord ce portefeuille avant de le supprimer définitivement.');
  }
  const batch = writeBatch(db);
  batch.delete(userDoc(uid, 'wallets', wallet.id));
  appendAudit(batch, uid, 'wallet_deleted', 'wallet', wallet.id, wallet.name);
  try {
    await waitForWrite(batch.commit());
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/wallets/${wallet.id}`);
  }
}

export async function createCategory(
  uid: string,
  input: Omit<Category, 'id' | 'uid' | 'archived' | 'createdAt'>
): Promise<void> {
  const id = makeId('cat');
  const cat: Category = {
    id,
    uid,
    name: input.name.trim().slice(0, 80),
    type: input.type,
    icon: input.icon.slice(0, 40),
    color: input.color.slice(0, 20),
    archived: false,
    createdAt: nowIso(),
  };
  try {
    await waitForWrite(setDoc(userDoc(uid, 'categories', id), cat));
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${uid}/categories/${id}`);
  }
}

export async function updateCategory(
  uid: string,
  categoryId: string,
  patch: Partial<Pick<Category, 'name' | 'color' | 'archived'>>
): Promise<void> {
  try {
    await waitForWrite(updateDoc(userDoc(uid, 'categories', categoryId), patch));
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/categories/${categoryId}`);
  }
}

export async function createTransaction(
  uid: string,
  input: {
    id?: string;
    kind: Extract<TransactionKind, 'expense' | 'income' | 'fee_expense' | 'adjustment_in' | 'adjustment_out'>;
    amountMinor: number;
    currency: CurrencyCode;
    walletId: string;
    categoryId: string;
    contactId?: string;
    scope: ExpenseScope;
    paymentMethod?: string;
    reference?: string;
    note?: string;
    effectiveDate: string;
    effectiveTime?: string;
    idempotencyKey?: string;
  }
): Promise<Transaction> {
  const id = input.id || makeId('tx');
  const ts = nowIso();
  const tx: Transaction = {
    id,
    uid,
    kind: input.kind,
    amountMinor: input.amountMinor,
    currency: input.currency,
    walletId: input.walletId,
    categoryId: input.categoryId,
    contactId: input.contactId ?? '',
    debtId: '',
    goalId: '',
    groupId: '',
    scope: input.scope,
    paymentMethod: (input.paymentMethod ?? '').trim().slice(0, 80),
    reference: (input.reference ?? '').trim().slice(0, 80),
    note: (input.note ?? '').trim().slice(0, 500),
    occurredAt: gomaDateTimeToIso(input.effectiveDate, input.effectiveTime ?? '12:00'),
    effectiveDate: input.effectiveDate,
    status: 'confirmed',
    cancelReason: '',
    idempotencyKey: input.idempotencyKey || makeId('idem'),
    createdAt: ts,
    updatedAt: ts,
  };
  const batch = writeBatch(db);
  batch.set(userDoc(uid, 'transactions', id), tx);
  appendAudit(batch, uid, 'tx_created', 'transaction', id, tx.note || tx.kind);
  try {
    await waitForWrite(batch.commit());
    return tx;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${uid}/transactions/${id}`);
  }
}

export async function updateTransaction(
  uid: string,
  txId: string,
  patch: Partial<
    Pick<
      Transaction,
      | 'amountMinor'
      | 'categoryId'
      | 'contactId'
      | 'scope'
      | 'paymentMethod'
      | 'reference'
      | 'note'
      | 'occurredAt'
      | 'effectiveDate'
    >
  >
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(userDoc(uid, 'transactions', txId), {
    ...patch,
    updatedAt: nowIso(),
  });
  appendAudit(batch, uid, 'tx_updated', 'transaction', txId, 'Correction utilisateur');
  try {
    await waitForWrite(batch.commit());
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/transactions/${txId}`);
  }
}

export async function cancelTransaction(
  uid: string,
  tx: Transaction,
  reason: string
): Promise<void> {
  const cleanReason = reason.trim().slice(0, 240) || 'Annulation utilisateur';
  const ts = nowIso();
  const batch = writeBatch(db);
  batch.update(userDoc(uid, 'transactions', tx.id), {
    status: 'cancelled',
    cancelReason: cleanReason,
    updatedAt: ts,
  });
  if (tx.groupId) {
    batch.update(userDoc(uid, 'operation_groups', tx.groupId), {
      status: 'cancelled',
    });
  }
  appendAudit(batch, uid, 'tx_cancelled', 'transaction', tx.id, cleanReason);
  try {
    await waitForWrite(batch.commit());
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/transactions/${tx.id}`);
  }
}

/**
 * Atomic transfer or FX exchange between two wallets.
 * Optional fee is recorded explicitly as a separate `fee_expense` entry.
 */
export async function createTransferOrFx(
  uid: string,
  input: {
    fromWallet: Wallet;
    toWallet: Wallet;
    outAmountMinor: number;
    inAmountMinor: number;
    feeMinor: number;
    effectiveDate: string;
    note?: string;
    idempotencyKey?: string;
  }
): Promise<string> {
  const { fromWallet, toWallet, outAmountMinor, inAmountMinor, feeMinor, effectiveDate, note = '' } = input;
  const isFx = fromWallet.currency !== toWallet.currency;
  const groupId = makeId('grp');
  const outId = makeId('tx');
  const inId = makeId('tx');
  const feeId = feeMinor > 0 ? makeId('tx') : null;
  const idem = input.idempotencyKey || makeId('idem');
  const ts = nowIso();
  const occurredAt = gomaDateTimeToIso(effectiveDate, '12:00');
  const cleanNote = note.trim().slice(0, 500);

  const outTx: Transaction = {
    id: outId,
    uid,
    kind: isFx ? 'fx_out' : 'transfer_out',
    amountMinor: outAmountMinor,
    currency: fromWallet.currency,
    walletId: fromWallet.id,
    categoryId: '',
    contactId: '',
    debtId: '',
    goalId: '',
    groupId,
    scope: 'personal',
    paymentMethod: '',
    reference: '',
    note: cleanNote || `${isFx ? 'Change' : 'Transfert'} vers ${toWallet.name}`,
    occurredAt,
    effectiveDate,
    status: 'confirmed',
    cancelReason: '',
    idempotencyKey: `${idem}_out`,
    createdAt: ts,
    updatedAt: ts,
  };

  const inTx: Transaction = {
    id: inId,
    uid,
    kind: isFx ? 'fx_in' : 'transfer_in',
    amountMinor: inAmountMinor,
    currency: toWallet.currency,
    walletId: toWallet.id,
    categoryId: '',
    contactId: '',
    debtId: '',
    goalId: '',
    groupId,
    scope: 'personal',
    paymentMethod: '',
    reference: '',
    note: cleanNote || `${isFx ? 'Change' : 'Transfert'} depuis ${fromWallet.name}`,
    occurredAt,
    effectiveDate,
    status: 'confirmed',
    cancelReason: '',
    idempotencyKey: `${idem}_in`,
    createdAt: ts,
    updatedAt: ts,
  };

  const linkedEntryIds = [outId, inId];
  const batch = writeBatch(db);
  batch.set(userDoc(uid, 'transactions', outId), outTx);
  batch.set(userDoc(uid, 'transactions', inId), inTx);

  if (feeId) {
    linkedEntryIds.push(feeId);
    const feeTx: Transaction = {
      id: feeId,
      uid,
      kind: 'fee_expense',
      amountMinor: feeMinor,
      currency: fromWallet.currency,
      walletId: fromWallet.id,
      categoryId: 'cat_frais',
      contactId: '',
      debtId: '',
      goalId: '',
      groupId,
      scope: 'personal',
      paymentMethod: '',
      reference: '',
      note: `Frais de ${isFx ? 'change' : 'transfert'} (${fromWallet.name} → ${toWallet.name})`.slice(0, 500),
      occurredAt,
      effectiveDate,
      status: 'confirmed',
      cancelReason: '',
      idempotencyKey: `${idem}_fee`,
      createdAt: ts,
      updatedAt: ts,
    };
    batch.set(userDoc(uid, 'transactions', feeId), feeTx);
  }

  const group: OperationGroup = {
    id: groupId,
    uid,
    kind: isFx ? 'fx_exchange' : 'transfer',
    linkedEntryIds,
    idempotencyKey: idem,
    note: cleanNote,
    status: 'confirmed',
    createdAt: ts,
  };
  batch.set(userDoc(uid, 'operation_groups', groupId), group);
  appendAudit(batch, uid, isFx ? 'fx_created' : 'transfer_created', 'operation_group', groupId, cleanNote);

  try {
    await waitForWrite(batch.commit());
    return groupId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/operation_groups/${groupId}`);
  }
}

export async function createDebtRecord(
  uid: string,
  input: {
    direction: DebtDirection;
    contactName: string;
    contactPhone?: string;
    principalMinor: number;
    currency: CurrencyCode;
    walletId: string; // '' if no immediate cash movement
    isCreditExpense: boolean;
    categoryId?: string;
    effectiveDate: string;
    dueAt: string;
    reason: string;
    note: string;
  }
): Promise<Debt> {
  const debtId = makeId('dbt');
  const contactId = makeId('ctc');
  const ts = nowIso();
  const openedAt = gomaDateTimeToIso(input.effectiveDate, '12:00');
  const batch = writeBatch(db);

  const contact: Contact = {
    id: contactId,
    uid,
    name: input.contactName.trim().slice(0, 80),
    phone: (input.contactPhone ?? '').trim().slice(0, 32),
    note: '',
    createdAt: ts,
    updatedAt: ts,
  };
  batch.set(userDoc(uid, 'contacts', contactId), contact);

  let linkedOperationId = '';
  if (input.isCreditExpense && input.direction === 'i_owe') {
    // Credit expense convention: expense recorded ONCE immediately, wallet NOT debited yet
    const txId = makeId('tx');
    const groupId = makeId('grp');
    linkedOperationId = txId;
    const tx: Transaction = {
      id: txId,
      uid,
      kind: 'expense',
      amountMinor: input.principalMinor,
      currency: input.currency,
      walletId: input.walletId || 'virtual_credit',
      categoryId: input.categoryId || 'cat_autres_dep',
      contactId,
      debtId,
      goalId: '',
      groupId,
      scope: 'personal',
      paymentMethod: 'Achat à crédit',
      reference: '',
      note: `Achat à crédit (${input.contactName}) : ${input.reason}`.trim().slice(0, 500),
      occurredAt: openedAt,
      effectiveDate: input.effectiveDate,
      status: 'confirmed',
      cancelReason: '',
      idempotencyKey: makeId('idem'),
      createdAt: ts,
      updatedAt: ts,
    };
    batch.set(userDoc(uid, 'transactions', txId), tx);
    batch.set(userDoc(uid, 'operation_groups', groupId), {
      id: groupId,
      uid,
      kind: 'credit_expense',
      linkedEntryIds: [txId],
      idempotencyKey: makeId('idem'),
      note: input.reason.slice(0, 500),
      status: 'confirmed',
      createdAt: ts,
    } satisfies OperationGroup);
  } else if (input.walletId) {
    // Real cash movement: borrow increases cash (NOT income), lend decreases cash (NOT expense)
    const txId = makeId('tx');
    const groupId = makeId('grp');
    linkedOperationId = txId;
    const tx: Transaction = {
      id: txId,
      uid,
      kind: input.direction === 'i_owe' ? 'debt_borrow_in' : 'debt_lend_out',
      amountMinor: input.principalMinor,
      currency: input.currency,
      walletId: input.walletId,
      categoryId: '',
      contactId,
      debtId,
      goalId: '',
      groupId,
      scope: 'personal',
      paymentMethod: '',
      reference: '',
      note: `${input.direction === 'i_owe' ? 'Emprunt reçu de' : 'Prêt accordé à'} ${input.contactName}${input.reason ? ` — ${input.reason}` : ''}`.slice(0, 500),
      occurredAt: openedAt,
      effectiveDate: input.effectiveDate,
      status: 'confirmed',
      cancelReason: '',
      idempotencyKey: makeId('idem'),
      createdAt: ts,
      updatedAt: ts,
    };
    batch.set(userDoc(uid, 'transactions', txId), tx);
    batch.set(userDoc(uid, 'operation_groups', groupId), {
      id: groupId,
      uid,
      kind: 'debt_create',
      linkedEntryIds: [txId],
      idempotencyKey: makeId('idem'),
      note: input.reason.slice(0, 500),
      status: 'confirmed',
      createdAt: ts,
    } satisfies OperationGroup);
  }

  const debt: Debt = {
    id: debtId,
    uid,
    direction: input.direction,
    contactId,
    contactName: input.contactName.trim().slice(0, 80),
    principalMinor: input.principalMinor,
    currency: input.currency,
    openedAt,
    dueAt: input.dueAt,
    walletId: input.walletId,
    linkedOperationId,
    isCreditExpense: input.isCreditExpense,
    reason: input.reason.trim().slice(0, 240),
    note: input.note.trim().slice(0, 500),
    status: 'confirmed',
    cancelReason: '',
    calendarEventId: '',
    createdAt: ts,
    updatedAt: ts,
  };

  batch.set(userDoc(uid, 'debts', debtId), debt);
  appendAudit(batch, uid, 'debt_created', 'debt', debtId, `${debt.direction} ${debt.contactName}`);
  try {
    await waitForWrite(batch.commit());
    return debt;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${uid}/debts/${debtId}`);
  }
}

export async function recordDebtRepayment(
  uid: string,
  input: {
    debt: Debt;
    amountMinor: number;
    walletId: string; // '' if settled outside tracked wallet
    effectiveDate: string;
    note?: string;
  }
): Promise<DebtPayment> {
  const paymentId = makeId('pay');
  const ts = nowIso();
  const paidAt = gomaDateTimeToIso(input.effectiveDate, '12:00');
  const batch = writeBatch(db);
  let linkedOperationId = '';

  if (input.walletId) {
    const txId = makeId('tx');
    const groupId = makeId('grp');
    linkedOperationId = txId;
    const tx: Transaction = {
      id: txId,
      uid,
      kind: input.debt.direction === 'i_owe' ? 'debt_repayment_out' : 'debt_repayment_in',
      amountMinor: input.amountMinor,
      currency: input.debt.currency,
      walletId: input.walletId,
      categoryId: '',
      contactId: input.debt.contactId,
      debtId: input.debt.id,
      goalId: '',
      groupId,
      scope: 'personal',
      paymentMethod: '',
      reference: '',
      note: `${input.debt.direction === 'i_owe' ? 'Remboursement à' : 'Remboursement reçu de'} ${input.debt.contactName}`.slice(0, 500),
      occurredAt: paidAt,
      effectiveDate: input.effectiveDate,
      status: 'confirmed',
      cancelReason: '',
      idempotencyKey: makeId('idem'),
      createdAt: ts,
      updatedAt: ts,
    };
    batch.set(userDoc(uid, 'transactions', txId), tx);
    batch.set(userDoc(uid, 'operation_groups', groupId), {
      id: groupId,
      uid,
      kind: 'debt_repayment',
      linkedEntryIds: [txId],
      idempotencyKey: makeId('idem'),
      note: (input.note ?? '').slice(0, 500),
      status: 'confirmed',
      createdAt: ts,
    } satisfies OperationGroup);
  }

  const payment: DebtPayment = {
    id: paymentId,
    uid,
    debtId: input.debt.id,
    amountMinor: input.amountMinor,
    currency: input.debt.currency,
    walletId: input.walletId,
    paidAt,
    effectiveDate: input.effectiveDate,
    linkedOperationId,
    note: (input.note ?? '').trim().slice(0, 500),
    status: 'confirmed',
    cancelReason: '',
    idempotencyKey: makeId('idem'),
    createdAt: ts,
  };
  batch.set(userDoc(uid, 'debt_payments', paymentId), payment);
  appendAudit(batch, uid, 'debt_repayment', 'debt_payment', paymentId, input.debt.contactName);
  try {
    await waitForWrite(batch.commit());
    return payment;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${uid}/debt_payments/${paymentId}`);
  }
}

export async function updateDebtCalendarEvent(
  uid: string,
  debtId: string,
  calendarEventId: string
): Promise<void> {
  try {
    await waitForWrite(
      updateDoc(userDoc(uid, 'debts', debtId), {
        calendarEventId: calendarEventId.slice(0, 200),
        updatedAt: nowIso(),
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/debts/${debtId}`);
  }
}

export async function cancelDebt(uid: string, debt: Debt, reason: string): Promise<void> {
  const cleanReason = reason.trim().slice(0, 240) || 'Annulation utilisateur';
  const ts = nowIso();
  const batch = writeBatch(db);
  batch.update(userDoc(uid, 'debts', debt.id), {
    status: 'cancelled',
    cancelReason: cleanReason,
    updatedAt: ts,
  });
  if (debt.linkedOperationId) {
    batch.update(userDoc(uid, 'transactions', debt.linkedOperationId), {
      status: 'cancelled',
      cancelReason: cleanReason,
      updatedAt: ts,
    });
  }
  appendAudit(batch, uid, 'debt_cancelled', 'debt', debt.id, cleanReason);
  try {
    await waitForWrite(batch.commit());
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/debts/${debt.id}`);
  }
}

export async function deleteCancelledDebt(
  uid: string,
  debt: Debt,
  payments: DebtPayment[]
): Promise<void> {
  if (debt.status !== 'cancelled') {
    throw new Error('Annulez d’abord ce dossier avant de le supprimer définitivement.');
  }
  const batch = writeBatch(db);
  for (const p of payments) {
    if (p.debtId === debt.id) {
      batch.delete(userDoc(uid, 'debt_payments', p.id));
    }
  }
  batch.delete(userDoc(uid, 'debts', debt.id));
  appendAudit(batch, uid, 'debt_deleted', 'debt', debt.id, debt.contactName);
  try {
    await waitForWrite(batch.commit());
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/debts/${debt.id}`);
  }
}

export async function deleteAllCancelledDebts(
  uid: string,
  cancelledDebts: Debt[],
  allPayments: DebtPayment[]
): Promise<void> {
  const validCancelled = cancelledDebts.filter((d) => d.status === 'cancelled');
  if (validCancelled.length === 0) return;

  const cancelledIds = new Set(validCancelled.map((d) => d.id));
  const batch = writeBatch(db);
  let opCount = 0;

  for (const p of allPayments) {
    if (cancelledIds.has(p.debtId)) {
      batch.delete(userDoc(uid, 'debt_payments', p.id));
      opCount++;
    }
  }
  for (const d of validCancelled) {
    batch.delete(userDoc(uid, 'debts', d.id));
    opCount++;
    if (opCount >= 450) break;
  }
  appendAudit(
    batch,
    uid,
    'debts_cancelled_purged',
    'debt',
    'bulk',
    `${validCancelled.length} dossier(s) annulé(s) supprimé(s)`
  );
  try {
    await waitForWrite(batch.commit());
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/debts`);
  }
}

export async function createBudget(
  uid: string,
  input: Omit<Budget, 'id' | 'uid' | 'archived' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const id = makeId('bgt');
  const ts = nowIso();
  const budget: Budget = {
    id,
    uid,
    name: input.name.trim().slice(0, 80),
    currency: input.currency,
    categoryId: input.categoryId,
    period: input.period,
    limitMinor: input.limitMinor,
    warningThresholdPct: input.warningThresholdPct,
    criticalThresholdPct: input.criticalThresholdPct,
    archived: false,
    createdAt: ts,
    updatedAt: ts,
  };
  try {
    await waitForWrite(setDoc(userDoc(uid, 'budgets', id), budget));
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${uid}/budgets/${id}`);
  }
}

export async function updateBudget(
  uid: string,
  budgetId: string,
  patch: Pick<
    Budget,
    'name' | 'categoryId' | 'period' | 'limitMinor' | 'warningThresholdPct' | 'criticalThresholdPct'
  >
): Promise<void> {
  const cleanName = patch.name.trim().slice(0, 80);
  const batch = writeBatch(db);
  batch.update(userDoc(uid, 'budgets', budgetId), {
    name: cleanName,
    categoryId: patch.categoryId,
    period: patch.period,
    limitMinor: patch.limitMinor,
    warningThresholdPct: patch.warningThresholdPct,
    criticalThresholdPct: patch.criticalThresholdPct,
    updatedAt: nowIso(),
  });
  appendAudit(batch, uid, 'budget_updated', 'budget', budgetId, cleanName);
  try {
    await waitForWrite(batch.commit());
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/budgets/${budgetId}`);
  }
}

export async function deleteBudget(uid: string, budgetId: string): Promise<void> {
  try {
    await waitForWrite(deleteDoc(userDoc(uid, 'budgets', budgetId)));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/budgets/${budgetId}`);
  }
}

export async function createSavingsGoal(
  uid: string,
  input: Omit<SavingsGoal, 'id' | 'uid' | 'archived' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const id = makeId('gol');
  const ts = nowIso();
  const goal: SavingsGoal = {
    id,
    uid,
    name: input.name.trim().slice(0, 80),
    currency: input.currency,
    targetMinor: input.targetMinor,
    deadline: input.deadline,
    walletId: input.walletId,
    archived: false,
    createdAt: ts,
    updatedAt: ts,
  };
  try {
    await waitForWrite(setDoc(userDoc(uid, 'savings_goals', id), goal));
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${uid}/savings_goals/${id}`);
  }
}

export async function updateSavingsGoal(
  uid: string,
  goalId: string,
  patch: Pick<SavingsGoal, 'name' | 'targetMinor' | 'deadline' | 'walletId'>
): Promise<void> {
  const cleanName = patch.name.trim().slice(0, 80);
  const batch = writeBatch(db);
  batch.update(userDoc(uid, 'savings_goals', goalId), {
    name: cleanName,
    targetMinor: patch.targetMinor,
    deadline: patch.deadline,
    walletId: patch.walletId,
    updatedAt: nowIso(),
  });
  appendAudit(batch, uid, 'goal_updated', 'savings_goal', goalId, cleanName);
  try {
    await waitForWrite(batch.commit());
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/savings_goals/${goalId}`);
  }
}

export async function deleteSavingsGoal(uid: string, goalId: string): Promise<void> {
  try {
    await waitForWrite(deleteDoc(userDoc(uid, 'savings_goals', goalId)));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/savings_goals/${goalId}`);
  }
}

export async function addGoalContribution(
  uid: string,
  input: {
    goal: SavingsGoal;
    amountMinor: number;
    fromWalletId: string; // '' if external / already saved
    date: string;
    note?: string;
  }
): Promise<void> {
  const contribId = makeId('gct');
  const ts = nowIso();
  const batch = writeBatch(db);
  let linkedOperationId = '';

  if (input.fromWalletId && input.fromWalletId !== input.goal.walletId) {
    const outId = makeId('tx');
    const groupId = makeId('grp');
    linkedOperationId = outId;
    const outTx: Transaction = {
      id: outId,
      uid,
      kind: 'savings_out',
      amountMinor: input.amountMinor,
      currency: input.goal.currency,
      walletId: input.fromWalletId,
      categoryId: '',
      contactId: '',
      debtId: '',
      goalId: input.goal.id,
      groupId,
      scope: 'personal',
      paymentMethod: '',
      reference: '',
      note: `Épargne vers objectif : ${input.goal.name}`.slice(0, 500),
      occurredAt: gomaDateTimeToIso(input.date, '12:00'),
      effectiveDate: input.date,
      status: 'confirmed',
      cancelReason: '',
      idempotencyKey: makeId('idem'),
      createdAt: ts,
      updatedAt: ts,
    };
    batch.set(userDoc(uid, 'transactions', outId), outTx);
    const linkedIds = [outId];
    if (input.goal.walletId) {
      const inId = makeId('tx');
      linkedIds.push(inId);
      const inTx: Transaction = {
        ...outTx,
        id: inId,
        kind: 'savings_in',
        walletId: input.goal.walletId,
        idempotencyKey: makeId('idem'),
      };
      batch.set(userDoc(uid, 'transactions', inId), inTx);
    }
    batch.set(userDoc(uid, 'operation_groups', groupId), {
      id: groupId,
      uid,
      kind: 'savings_contribution',
      linkedEntryIds: linkedIds,
      idempotencyKey: makeId('idem'),
      note: input.goal.name.slice(0, 500),
      status: 'confirmed',
      createdAt: ts,
    } satisfies OperationGroup);
  }

  const contrib: GoalContribution = {
    id: contribId,
    uid,
    goalId: input.goal.id,
    amountMinor: input.amountMinor,
    currency: input.goal.currency,
    walletId: input.fromWalletId,
    date: input.date,
    linkedOperationId,
    note: (input.note ?? '').trim().slice(0, 500),
    status: 'confirmed',
    createdAt: ts,
  };
  batch.set(userDoc(uid, 'goal_contributions', contribId), contrib);
  appendAudit(batch, uid, 'goal_contribution', 'savings_goal', input.goal.id, input.goal.name);
  try {
    await waitForWrite(batch.commit());
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${uid}/goal_contributions/${contribId}`);
  }
}

export async function addExchangeRate(
  uid: string,
  input: { rateScaled: number; source: string; effectiveDate: string }
): Promise<ExchangeRate> {
  const id = makeId('fxr');
  const ts = nowIso();
  const rate: ExchangeRate = {
    id,
    uid,
    baseCurrency: 'USD',
    quoteCurrency: 'CDF',
    rateScaled: input.rateScaled,
    effectiveAt: gomaDateTimeToIso(input.effectiveDate, '12:00'),
    source: input.source.trim().slice(0, 120),
    authorUid: uid,
    createdAt: ts,
  };
  const batch = writeBatch(db);
  batch.set(userDoc(uid, 'exchange_rates', id), rate);
  appendAudit(batch, uid, 'rate_added', 'exchange_rate', id, rate.source);
  try {
    await waitForWrite(batch.commit());
    return rate;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${uid}/exchange_rates/${id}`);
  }
}

export async function createRecurringTemplate(
  uid: string,
  input: Omit<RecurringTemplate, 'id' | 'uid' | 'archived' | 'createdAt'>
): Promise<void> {
  const id = makeId('rec');
  const tpl: RecurringTemplate = {
    id,
    uid,
    title: input.title.trim().slice(0, 80),
    kind: input.kind,
    amountMinor: input.amountMinor,
    currency: input.currency,
    walletId: input.walletId,
    categoryId: input.categoryId,
    frequency: input.frequency,
    nextDate: input.nextDate,
    scope: input.scope,
    note: input.note.trim().slice(0, 500),
    archived: false,
    createdAt: nowIso(),
  };
  try {
    await waitForWrite(setDoc(userDoc(uid, 'recurring_templates', id), tpl));
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${uid}/recurring_templates/${id}`);
  }
}

export async function updateRecurringTemplate(
  uid: string,
  id: string,
  patch: Partial<
    Pick<
      RecurringTemplate,
      | 'title'
      | 'kind'
      | 'amountMinor'
      | 'currency'
      | 'walletId'
      | 'categoryId'
      | 'frequency'
      | 'nextDate'
      | 'scope'
      | 'note'
      | 'archived'
    >
  >
): Promise<void> {
  const clean: Record<string, unknown> = { ...patch };
  if (typeof patch.title === 'string') clean.title = patch.title.trim().slice(0, 80);
  if (typeof patch.note === 'string') clean.note = patch.note.trim().slice(0, 500);
  try {
    await waitForWrite(updateDoc(userDoc(uid, 'recurring_templates', id), clean));
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/recurring_templates/${id}`);
  }
}

/**
 * Atomically records a scheduled bill/income transaction and advances its nextDate
 * to the following recurrence cycle.
 */
export async function markRecurringPaidAndAdvance(
  uid: string,
  tpl: RecurringTemplate,
  effectiveDate: string
): Promise<{ tx: Transaction; nextDate: string }> {
  const txId = makeId('tx');
  const ts = nowIso();
  const nextDate = computeNextDueDate(tpl.nextDate, tpl.frequency);

  const tx: Transaction = {
    id: txId,
    uid,
    kind: tpl.kind,
    amountMinor: tpl.amountMinor,
    currency: tpl.currency,
    walletId: tpl.walletId,
    categoryId: tpl.categoryId,
    contactId: '',
    debtId: '',
    goalId: '',
    groupId: '',
    scope: tpl.scope,
    paymentMethod: '',
    reference: tpl.id,
    note: `${tpl.title}${tpl.note ? ` — ${tpl.note}` : ''}`.trim().slice(0, 500),
    occurredAt: gomaDateTimeToIso(effectiveDate, '12:00'),
    effectiveDate,
    status: 'confirmed',
    cancelReason: '',
    idempotencyKey: makeId('idem'),
    createdAt: ts,
    updatedAt: ts,
  };

  const batch = writeBatch(db);
  batch.set(userDoc(uid, 'transactions', txId), tx);
  batch.update(userDoc(uid, 'recurring_templates', tpl.id), { nextDate });
  appendAudit(
    batch,
    uid,
    'recurring_paid',
    'recurring_template',
    tpl.id,
    `${tpl.title} -> prochaine échéance ${nextDate}`
  );

  try {
    await waitForWrite(batch.commit());
    return { tx, nextDate };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/recurring_templates/${tpl.id}`);
  }
}

export async function deleteRecurringTemplate(uid: string, id: string): Promise<void> {
  try {
    await waitForWrite(deleteDoc(userDoc(uid, 'recurring_templates', id)));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/recurring_templates/${id}`);
  }
}

export function subscribeUserData(
  uid: string,
  onUpdate: (partial: Partial<UserFinancialSnapshot>) => void,
  onError: (err: Error) => void
): () => void {
  const unsubs: Array<() => void> = [];
  const pendingBySource = new Map<string, number>();
  const getTotalPending = () => {
    let total = 0;
    for (const count of pendingBySource.values()) total += count;
    return total;
  };
  const reportErr = (op: OperationType, path: string) => (err: unknown) => {
    try {
      handleFirestoreError(err, op, path);
    } catch (wrapped) {
      onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
    }
  };

  unsubs.push(
    onSnapshot(
      doc(db, 'users', uid),
      { includeMetadataChanges: true },
      (snap) => {
        pendingBySource.set('profile', snap.metadata.hasPendingWrites ? 1 : 0);
        onUpdate({
          profile: snap.exists() ? (snap.data() as UserProfile) : null,
          pendingSyncCount: getTotalPending(),
        });
      },
      reportErr(OperationType.GET, `users/${uid}`)
    )
  );

  unsubs.push(
    onSnapshot(
      userDoc(uid, 'settings', 'default'),
      { includeMetadataChanges: true },
      (snap) => {
        pendingBySource.set('settings', snap.metadata.hasPendingWrites ? 1 : 0);
        onUpdate({
          settings: snap.exists() ? (snap.data() as UserSettings) : null,
          pendingSyncCount: getTotalPending(),
        });
      },
      reportErr(OperationType.GET, `users/${uid}/settings/default`)
    )
  );

  const subCol = <T,>(
    name: string,
    key: keyof UserFinancialSnapshot,
    maxDocs: number,
    orderField?: string
  ) => {
    // Always constrain by uid to match firestore.rules list checks without requiring composite index builds.
    const q = query(userCol(uid, name), where('uid', '==', uid), limit(maxDocs));
    unsubs.push(
      onSnapshot(
        q,
        { includeMetadataChanges: true },
        (snap) => {
          const items = snap.docs.map((d) => d.data() as T);
          if (orderField) {
            items.sort((a, b) => {
              const av = String((a as Record<string, unknown>)[orderField] ?? '');
              const bv = String((b as Record<string, unknown>)[orderField] ?? '');
              return bv.localeCompare(av);
            });
          }
          let colPending = 0;
          const pendingIds = name === 'transactions' ? new Set<string>() : null;
          for (const d of snap.docs) {
            if (d.metadata.hasPendingWrites) {
              colPending += 1;
              if (pendingIds) pendingIds.add(d.id);
            }
          }
          pendingBySource.set(name, colPending);
          const payload: Partial<UserFinancialSnapshot> = {
            [key]: items,
            pendingSyncCount: getTotalPending(),
          };
          if (pendingIds) {
            payload.pendingTxIds = pendingIds;
          }
          onUpdate(payload);
        },
        reportErr(OperationType.LIST, `users/${uid}/${name}`)
      )
    );
  };

  subCol<Wallet>('wallets', 'wallets', 100);
  subCol<Category>('categories', 'categories', 150);
  subCol<Contact>('contacts', 'contacts', 200);
  subCol<Transaction>('transactions', 'transactions', 500, 'occurredAt');
  subCol<Debt>('debts', 'debts', 200);
  subCol<DebtPayment>('debt_payments', 'debtPayments', 500);
  subCol<Budget>('budgets', 'budgets', 100);
  subCol<ExchangeRate>('exchange_rates', 'exchangeRates', 100, 'effectiveAt');
  subCol<SavingsGoal>('savings_goals', 'savingsGoals', 100);
  subCol<GoalContribution>('goal_contributions', 'goalContributions', 300);
  subCol<RecurringTemplate>('recurring_templates', 'recurringTemplates', 100);
  subCol<AuditLog>('audit_logs', 'auditLogs', 50, 'timestamp');

  return () => {
    for (const u of unsubs) u();
  };
}

export async function exportFullBackupJson(uid: string): Promise<string> {
  const names = [
    'wallets',
    'categories',
    'contacts',
    'transactions',
    'debts',
    'debt_payments',
    'budgets',
    'exchange_rates',
    'savings_goals',
    'goal_contributions',
    'recurring_templates',
  ] as const;

  const out: Record<string, unknown> = {
    app: 'MyCash',
    version: 1,
    exportedAt: nowIso(),
    uid,
  };

  for (const name of names) {
    const snap = await getDocs(query(userCol(uid, name), where('uid', '==', uid), limit(1000)));
    out[name] = snap.docs.map((d) => d.data());
  }
  return JSON.stringify(out, null, 2);
}

/**
 * Validate and import only missing records (never overwrites existing records blindly).
 */
export async function previewAndRestoreBackup(
  uid: string,
  rawJson: Record<string, unknown>,
  dryRun = true
): Promise<{ toImportCount: number; skippedExistingCount: number }> {
  const wallets = Array.isArray(rawJson.wallets) ? (rawJson.wallets as Wallet[]) : [];
  const txs = Array.isArray(rawJson.transactions) ? (rawJson.transactions as Transaction[]) : [];

  const existingWalletsSnap = await getDocs(
    query(userCol(uid, 'wallets'), where('uid', '==', uid), limit(200))
  );
  const existingWIds = new Set(existingWalletsSnap.docs.map((d) => d.id));
  const existingTxsSnap = await getDocs(
    query(userCol(uid, 'transactions'), where('uid', '==', uid), limit(1000))
  );
  const existingTIds = new Set(existingTxsSnap.docs.map((d) => d.id));

  let toImport = 0;
  let skipped = 0;
  const batch = writeBatch(db);

  for (const w of wallets) {
    if (!w?.id || !w?.name || (w.currency !== 'USD' && w.currency !== 'CDF')) continue;
    if (existingWIds.has(w.id)) {
      skipped++;
      continue;
    }
    toImport++;
    if (!dryRun) {
      batch.set(userDoc(uid, 'wallets', w.id), { ...w, uid });
    }
  }

  for (const t of txs) {
    if (!t?.id || !t?.walletId || (t.currency !== 'USD' && t.currency !== 'CDF')) continue;
    if (existingTIds.has(t.id)) {
      skipped++;
      continue;
    }
    toImport++;
    if (!dryRun && toImport <= 450) {
      batch.set(userDoc(uid, 'transactions', t.id), { ...t, uid });
    }
  }

  if (!dryRun && toImport > 0) {
    appendAudit(batch, uid, 'backup_restored', 'user', uid, `${toImport} élément(s) importé(s)`);
    await waitForWrite(batch.commit());
  }

  return { toImportCount: toImport, skippedExistingCount: skipped };
}
