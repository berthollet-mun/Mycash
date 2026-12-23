import React, { useMemo, useState } from 'react';
import { Camera, FileText, ArrowLeftRight, AlertCircle, Check } from 'lucide-react';
import { todayGomaDateKey } from '../domain/dates.ts';
import {
  EXTERNAL_WALLET_ID,
  computeDebtSummaries,
  computeWalletBalances,
  validateDebtRepayment,
} from '../domain/ledger.ts';
import {
  convertCdfToUsdMinor,
  convertUsdToCdfMinor,
  formatMoney,
  formatRateScaled,
  getLatestExchangeRate,
  parseAmountToMinor,
  parseNonNegativeAmountToMinor,
  parseRateToScaled,
} from '../domain/money.ts';
import {
  Category,
  CurrencyCode,
  Debt,
  DebtDirection,
  DebtPayment,
  ExchangeRate,
  ExpenseScope,
  OverdraftPolicy,
  Transaction,
  Wallet,
} from '../domain/types.ts';
import {
  ParsedDraftItem,
  ReceiptExtraction,
  analyzeReceiptImage,
  parseNaturalLanguageDrafts,
} from '../services/ai.ts';
import {
  createDebtRecord,
  createTransaction,
  createTransferOrFx,
  recordDebtRepayment,
} from '../services/db.ts';
import { useActionLoading } from './ActionLoadingProvider.tsx';
import { Button, FieldLabel, Input, Modal, Select, Textarea } from './ui/Primitives.tsx';

export type QuickAddTab = 'expense' | 'income' | 'transfer' | 'debt' | 'repayment' | 'assistant';

interface Props {
  open: boolean;
  initialTab?: QuickAddTab;
  onClose: () => void;
  uid: string;
  wallets: Wallet[];
  categories: Category[];
  transactions: Transaction[];
  debts: Debt[];
  debtPayments: DebtPayment[];
  exchangeRates: ExchangeRate[];
  overdraftPolicy: OverdraftPolicy;
  assistantEnabled: boolean;
  onSaved: (message: string) => void;
}

export const QuickAddModal: React.FC<Props> = ({
  open,
  initialTab = 'expense',
  onClose,
  uid,
  wallets,
  categories,
  transactions,
  debts,
  debtPayments,
  exchangeRates,
  overdraftPolicy,
  assistantEnabled,
  onSaved,
}) => {
  const activeWallets = useMemo(() => wallets.filter((w) => !w.archived), [wallets]);
  const latestRate = useMemo(() => getLatestExchangeRate(exchangeRates), [exchangeRates]);
  const walletBalances = useMemo(
    () => computeWalletBalances(activeWallets, transactions),
    [activeWallets, transactions]
  );
  const openDebts = useMemo(
    () =>
      computeDebtSummaries(debts, debtPayments).filter(
        (d) => d.debt.status === 'confirmed' && d.remainingMinor > 0
      ),
    [debts, debtPayments]
  );

  const { runWithLoading } = useActionLoading();
  const [tab, setTab] = useState<QuickAddTab>(initialTab);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [overdraftAck, setOverdraftAck] = useState(false);

  // Sync tab and protect real wallet balances when modal opens
  React.useEffect(() => {
    if (open) {
      setTab(initialTab);
      setWalletId(EXTERNAL_WALLET_ID);
      setRepayWalletId('');
      setDebtImpactMode('tracking_only');
      setDebtWalletId('');
      setError(null);
      setOverdraftAck(false);
    }
  }, [open, initialTab]);

  // Expense / Income state — defaults to untracked (never alters real wallet balances unless user explicitly selects a wallet)
  const [amountInput, setAmountInput] = useState('');
  const [walletId, setWalletId] = useState<string>(EXTERNAL_WALLET_ID);
  const [entryCurrency, setEntryCurrency] = useState<CurrencyCode>('CDF');
  const [categoryId, setCategoryId] = useState('');
  const [scope, setScope] = useState<ExpenseScope>('personal');
  const [effectiveDate, setEffectiveDate] = useState(todayGomaDateKey());
  const [effectiveTime, setEffectiveTime] = useState(() => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  });
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');

  // Transfer / FX state
  const [fromWalletId, setFromWalletId] = useState('');
  const [toWalletId, setToWalletId] = useState('');
  const [outAmountInput, setOutAmountInput] = useState('');
  const [inAmountInput, setInAmountInput] = useState('');
  const [feeInput, setFeeInput] = useState('0');
  const [customRateInput, setCustomRateInput] = useState('');

  // Debt state — defaults strictly to tracking only (never modifies existing wallet balances unless user opts in)
  const [debtDirection, setDebtDirection] = useState<DebtDirection>('i_owe');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [debtAmountInput, setDebtAmountInput] = useState('');
  const [debtCurrency, setDebtCurrency] = useState<CurrencyCode>('USD');
  const [debtImpactMode, setDebtImpactMode] = useState<'tracking_only' | 'wallet_cash' | 'credit_expense'>('tracking_only');
  const [debtWalletId, setDebtWalletId] = useState('');
  const [debtDueAt, setDebtDueAt] = useState('');
  const [debtReason, setDebtReason] = useState('');

  // Repayment state
  const [selectedDebtId, setSelectedDebtId] = useState('');
  const [repayAmountInput, setRepayAmountInput] = useState('');
  const [repayWalletId, setRepayWalletId] = useState('');

  // Assistant state
  const [aiText, setAiText] = useState('');
  const [aiConsent, setAiConsent] = useState(false);
  const [aiDrafts, setAiDrafts] = useState<ParsedDraftItem[]>([]);
  const [receiptResult, setReceiptResult] = useState<ReceiptExtraction | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  const selectedWallet =
    walletId && walletId !== EXTERNAL_WALLET_ID
      ? activeWallets.find((w) => w.id === walletId) || null
      : null;
  const activeEntryCurrency: CurrencyCode = selectedWallet?.currency ?? entryCurrency;
  const fromWallet =
    activeWallets.find((w) => w.id === fromWalletId) || activeWallets[0] || null;
  const toWallet =
    activeWallets.find((w) => w.id === toWalletId) ||
    activeWallets.find((w) => w.id !== fromWallet?.id) ||
    null;

  const isFx = Boolean(fromWallet && toWallet && fromWallet.currency !== toWallet.currency);

  const filteredCategories = useMemo(
    () =>
      categories.filter(
        (c) => !c.archived && c.type === (tab === 'income' ? 'income' : 'expense')
      ),
    [categories, tab]
  );

  const selectedDebtSummary =
    openDebts.find((d) => d.debt.id === selectedDebtId) || openDebts[0] || null;

  const matchingRepayWallets = useMemo(
    () =>
      selectedDebtSummary
        ? activeWallets.filter((w) => w.currency === selectedDebtSummary.debt.currency)
        : [],
    [activeWallets, selectedDebtSummary]
  );

  const autoConvertFx = () => {
    if (!fromWallet || !toWallet || !isFx) return;
    const outMinor = parseAmountToMinor(outAmountInput, fromWallet.currency);
    if (!outMinor) return;
    const rate =
      parseRateToScaled(customRateInput) ?? latestRate?.rateScaled ?? null;
    if (!rate) {
      setError('Aucun taux de change disponible. Saisissez un taux CDF pour 1 USD.');
      return;
    }
    const converted =
      fromWallet.currency === 'USD'
        ? convertUsdToCdfMinor(outMinor, rate)
        : convertCdfToUsdMinor(outMinor, rate);
    setInAmountInput(
      toWallet.currency === 'CDF'
        ? String(converted)
        : (converted / 100).toFixed(2)
    );
    setError(null);
  };

  const resetInputs = () => {
    setAmountInput('');
    setWalletId(EXTERNAL_WALLET_ID);
    setReference('');
    setNote('');
    setOutAmountInput('');
    setInAmountInput('');
    setFeeInput('0');
    setContactName('');
    setContactPhone('');
    setDebtAmountInput('');
    setDebtReason('');
    setDebtDueAt('');
    setRepayAmountInput('');
    setRepayWalletId('');
    setDebtImpactMode('tracking_only');
    setDebtWalletId('');
    setOverdraftAck(false);
    setError(null);
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const minor = parseAmountToMinor(amountInput, activeEntryCurrency);
    if (minor === null) {
      setError(
        `Montant invalide (${
          activeEntryCurrency === 'CDF'
            ? 'entier positif en francs congolais'
            : 'montant positif avec max 2 décimales'
        }).`
      );
      return;
    }

    if (tab === 'expense' && selectedWallet) {
      const wb = walletBalances.find((b) => b.wallet.id === selectedWallet.id);
      if (wb && wb.confirmedMinor - minor < 0) {
        if (overdraftPolicy === 'block') {
          setError(
            `Opération bloquée : « ${selectedWallet.name} » deviendrait négatif (solde : ${formatMoney(
              wb.confirmedMinor,
              selectedWallet.currency
            )}).`
          );
          return;
        }
        if (overdraftPolicy === 'warn' && !overdraftAck) {
          setError(
            `Attention : « ${selectedWallet.name} » passera à ${formatMoney(
              wb.confirmedMinor - minor,
              selectedWallet.currency
            )}. Cochez la confirmation pour continuer.`
          );
          setOverdraftAck(true);
          return;
        }
      }
    }

    setBusy(true);
    try {
      await runWithLoading(
        tab === 'income' ? 'Enregistrement du revenu…' : 'Enregistrement de la dépense…',
        () =>
          createTransaction(uid, {
            kind: tab === 'income' ? 'income' : 'expense',
            amountMinor: minor,
            currency: activeEntryCurrency,
            walletId: selectedWallet ? selectedWallet.id : EXTERNAL_WALLET_ID,
            categoryId: categoryId || filteredCategories[0]?.id || '',
            scope,
            reference,
            note,
            effectiveDate,
            effectiveTime,
          })
      );
      resetInputs();
      onSaved(
        selectedWallet
          ? tab === 'income'
            ? `Revenu ajouté sur « ${selectedWallet.name} ».`
            : `Dépense déduite de « ${selectedWallet.name} ».`
          : tab === 'income'
          ? 'Revenu enregistré (vos soldes actuels restent intacts).'
          : 'Dépense enregistrée (vos soldes actuels restent intacts).'
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Échec de l'enregistrement.");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!fromWallet || !toWallet || fromWallet.id === toWallet.id) {
      setError('Sélectionnez deux portefeuilles distincts.');
      return;
    }
    const outMinor = parseAmountToMinor(outAmountInput, fromWallet.currency);
    if (outMinor === null) {
      setError(`Montant sortant invalide (${fromWallet.currency}).`);
      return;
    }
    const inMinor = isFx
      ? parseAmountToMinor(inAmountInput, toWallet.currency)
      : outMinor;
    if (inMinor === null) {
      setError(`Montant entrant invalide (${toWallet.currency}).`);
      return;
    }
    const feeMinor = parseNonNegativeAmountToMinor(feeInput, fromWallet.currency);
    if (feeMinor === null) {
      setError('Frais invalides.');
      return;
    }

    setBusy(true);
    try {
      await runWithLoading(
        isFx ? 'Validation de l’opération de change…' : 'Validation du transfert interne…',
        () =>
          createTransferOrFx(uid, {
            fromWallet,
            toWallet,
            outAmountMinor: outMinor,
            inAmountMinor: inMinor,
            feeMinor,
            effectiveDate,
            note,
          })
      );
      resetInputs();
      onSaved(isFx ? 'Opération de change enregistrée.' : 'Transfert interne enregistré.');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec du transfert.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDebt = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!contactName.trim()) {
      setError('Le nom du contact est requis.');
      return;
    }
    const minor = parseAmountToMinor(debtAmountInput, debtCurrency);
    if (minor === null) {
      setError(`Montant principal invalide (${debtCurrency}).`);
      return;
    }
    const useWalletCash = debtImpactMode === 'wallet_cash';
    const useCreditExpense = debtDirection === 'i_owe' && debtImpactMode === 'credit_expense';
    if (useWalletCash) {
      if (!debtWalletId) {
        setError('Sélectionnez le portefeuille réellement débité ou crédité aujourd’hui.');
        return;
      }
      const w = activeWallets.find((x) => x.id === debtWalletId);
      if (w && w.currency !== debtCurrency) {
        setError(`Le portefeuille sélectionné doit être en ${debtCurrency}.`);
        return;
      }
    }

    setBusy(true);
    try {
      await runWithLoading(
        debtDirection === 'i_owe' ? 'Enregistrement de la dette…' : 'Enregistrement de la créance…',
        () =>
          createDebtRecord(uid, {
            direction: debtDirection,
            contactName,
            contactPhone,
            principalMinor: minor,
            currency: debtCurrency,
            walletId: useWalletCash ? debtWalletId : '',
            isCreditExpense: useCreditExpense,
            categoryId: categoryId || categories.find((c) => c.type === 'expense')?.id || '',
            effectiveDate,
            dueAt: debtDueAt,
            reason: debtReason,
            note,
          })
      );
      resetInputs();
      onSaved(
        useWalletCash
          ? debtDirection === 'i_owe'
            ? 'Dette enregistrée avec encaissement sur le portefeuille choisi.'
            : 'Créance enregistrée avec décaissement sur le portefeuille choisi.'
          : debtDirection === 'i_owe'
          ? 'Dette enregistrée (aucun portefeuille modifié).'
          : 'Créance enregistrée (aucun portefeuille modifié).'
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Échec de l'enregistrement.");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRepayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!selectedDebtSummary) {
      setError('Aucune dette ou créance ouverte.');
      return;
    }
    const minor = parseAmountToMinor(repayAmountInput, selectedDebtSummary.debt.currency);
    if (minor === null) {
      setError(`Montant invalide (${selectedDebtSummary.debt.currency}).`);
      return;
    }
    const check = validateDebtRepayment(
      selectedDebtSummary.debt,
      selectedDebtSummary.payments,
      minor,
      selectedDebtSummary.debt.currency
    );
    if (!check.ok) {
      setError(check.error);
      return;
    }

    setBusy(true);
    try {
      await runWithLoading('Enregistrement du remboursement…', () =>
        recordDebtRepayment(uid, {
          debt: selectedDebtSummary.debt,
          amountMinor: minor,
          walletId: repayWalletId,
          effectiveDate,
          note,
        })
      );
      resetInputs();
      onSaved('Remboursement enregistré.');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec du remboursement.');
    } finally {
      setBusy(false);
    }
  };

  const handleParseText = async () => {
    if (!aiConsent) {
      setError('Cochez votre consentement avant d’envoyer ce texte à l’assistant.');
      return;
    }
    setError(null);
    setAiLoading(true);
    setAiDrafts([]);
    try {
      const catNames = categories.filter((c) => !c.archived).map((c) => c.name);
      const drafts = await runWithLoading('Analyse de votre texte…', () =>
        parseNaturalLanguageDrafts(aiText, catNames)
      );
      setAiDrafts(drafts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Assistant indisponible.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleReceiptFile = async (file: File | undefined) => {
    if (!file) return;
    if (!aiConsent) {
      setError('Veuillez d’abord confirmer le consentement d’analyse de l’image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Fichier trop volumineux (maximum 5 Mo).');
      return;
    }
    setError(null);
    setAiLoading(true);
    setReceiptResult(null);
    try {
      const extracted = await runWithLoading('Analyse du reçu en cours…', async () => {
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const result = String(reader.result || '');
            resolve(result.split(',')[1] || '');
          };
          reader.onerror = () => reject(new Error('Impossible de lire le fichier image.'));
          reader.readAsDataURL(file);
        });
        const catNames = categories.filter((c) => !c.archived).map((c) => c.name);
        return analyzeReceiptImage(base64, file.type, catNames);
      });
      setReceiptResult(extracted);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Échec de l'analyse du reçu.");
    } finally {
      setAiLoading(false);
    }
  };

  const applyDraftToForm = (draft: {
    kind: 'expense' | 'income';
    amountText: string;
    currency: CurrencyCode;
    suggestedCategoryName: string;
    note: string;
    date?: string;
    reference?: string;
  }) => {
    // Keep wallet untracked by default so AI suggestions never alter real wallet balances implicitly
    setWalletId(EXTERNAL_WALLET_ID);
    setEntryCurrency(draft.currency);
    const matchCat = categories.find(
      (c) =>
        c.type === draft.kind &&
        c.name.toLowerCase().includes(draft.suggestedCategoryName.toLowerCase())
    );
    if (matchCat) setCategoryId(matchCat.id);
    setAmountInput(draft.amountText);
    setNote(draft.note);
    if (draft.date && /^\d{4}-\d{2}-\d{2}$/.test(draft.date)) setEffectiveDate(draft.date);
    if (draft.reference) setReference(draft.reference);
    setTab(draft.kind);
    setError(null);
  };

  const tabs: Array<{ id: QuickAddTab; label: string }> = [
    { id: 'expense', label: 'Dépense' },
    { id: 'income', label: 'Revenu' },
    { id: 'transfer', label: 'Transfert' },
    { id: 'debt', label: 'Dette' },
    { id: 'repayment', label: 'Rembours.' },
    ...(assistantEnabled ? [{ id: 'assistant' as const, label: 'Reçu / IA' }] : []),
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Nouvelle opération"
      subtitle="Saisie rapide en entiers exacts (USD centimes / CDF francs)."
      maxWidthClass="max-w-xl"
      dismissDisabled={busy || aiLoading}
    >
      <div className="space-y-4 w-full min-w-0 max-w-full">
        <div className="w-full max-w-full min-w-0 flex items-center gap-1 p-1 rounded-xl bg-[#F5F3F5] dark:bg-[#121315] overflow-x-auto no-scrollbar snap-x">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setError(null);
                setOverdraftAck(false);
              }}
              className={`snap-start px-3 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer mc-press ${
                tab === t.id
                  ? 'bg-white dark:bg-[#292A2C] text-[#0F2942] dark:text-white shadow-xs'
                  : 'text-[#43474D] dark:text-[#C3C6CE] hover:text-[#0F2942] dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {(tab === 'expense' || tab === 'income') && (
          <form onSubmit={handleSaveEntry} className="space-y-4">
            <div className="space-y-3">
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <FieldLabel htmlFor="qa-wallet">Impact sur mes portefeuilles</FieldLabel>
                  <Select
                    id="qa-wallet"
                    value={selectedWallet?.id ?? EXTERNAL_WALLET_ID}
                    onChange={(e) => {
                      setWalletId(e.target.value);
                      setOverdraftAck(false);
                    }}
                  >
                    <option value={EXTERNAL_WALLET_ID}>
                      Hors portefeuille suivi (ne modifie aucun solde)
                    </option>
                    {activeWallets.map((w) => {
                      const bal = walletBalances.find((b) => b.wallet.id === w.id)?.confirmedMinor ?? 0;
                      return (
                        <option key={w.id} value={w.id}>
                          {tab === 'income' ? 'Ajouter sur' : 'Retirer de'} {w.name} ({formatMoney(bal, w.currency)})
                        </option>
                      );
                    })}
                  </Select>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {!selectedWallet && (
                    <div>
                      <FieldLabel htmlFor="qa-cur">Devise</FieldLabel>
                      <Select
                        id="qa-cur"
                        value={entryCurrency}
                        onChange={(e) => setEntryCurrency(e.target.value as CurrencyCode)}
                      >
                        <option value="CDF">CDF</option>
                        <option value="USD">USD</option>
                      </Select>
                    </div>
                  )}
                  <div className={!selectedWallet ? 'col-span-2' : 'col-span-3'}>
                    <FieldLabel htmlFor="qa-amount">
                      Montant ({activeEntryCurrency})
                    </FieldLabel>
                    <Input
                      id="qa-amount"
                      inputMode="decimal"
                      className="tabular-nums font-semibold"
                      placeholder={activeEntryCurrency === 'CDF' ? 'Ex. 2000' : 'Ex. 12.50'}
                      value={amountInput}
                      onChange={(e) => {
                        setAmountInput(e.target.value);
                        setOverdraftAck(false);
                      }}
                      required
                    />
                  </div>
                </div>
              </div>

              {(() => {
                const parsedMinor = parseAmountToMinor(amountInput, activeEntryCurrency);
                if (!selectedWallet) {
                  return (
                    <p className="text-xs text-[#43474D] dark:text-[#C3C6CE] bg-[#F5F3F5] dark:bg-[#121315] rounded-xl px-3 py-2">
                      Vos soldes disponibles (USD et CDF) restent <strong>strictement intacts</strong>.
                      Choisissez un portefeuille ci-dessus uniquement si vous{' '}
                      {tab === 'income' ? 'ajoutez' : 'retirez'} réellement cet argent.
                    </p>
                  );
                }
                const currentMinor =
                  walletBalances.find((b) => b.wallet.id === selectedWallet.id)?.confirmedMinor ?? 0;
                const nextMinor =
                  parsedMinor !== null
                    ? currentMinor + (tab === 'income' ? parsedMinor : -parsedMinor)
                    : null;
                return (
                  <p className="text-xs text-[#0F2942] dark:text-[#D1E4FF] bg-[#E9F1FF] dark:bg-[#0F2942]/60 rounded-xl px-3 py-2 tabular-nums">
                    Impact sur « <strong>{selectedWallet.name}</strong> » :{' '}
                    <span className="font-mono">{formatMoney(currentMinor, selectedWallet.currency)}</span>
                    {nextMinor !== null && (
                      <>
                        {' '}
                        →{' '}
                        <strong className="font-mono">
                          {formatMoney(nextMinor, selectedWallet.currency)}
                        </strong>
                      </>
                    )}
                  </p>
                );
              })()}
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <FieldLabel htmlFor="qa-cat">Catégorie</FieldLabel>
                <Select
                  id="qa-cat"
                  value={categoryId || filteredCategories[0]?.id || ''}
                  onChange={(e) => setCategoryId(e.target.value)}
                >
                  {filteredCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <FieldLabel htmlFor="qa-scope">Périmètre</FieldLabel>
                <Select
                  id="qa-scope"
                  value={scope}
                  onChange={(e) => setScope(e.target.value as ExpenseScope)}
                >
                  <option value="personal">Personnel</option>
                  <option value="business">Professionnel</option>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <FieldLabel htmlFor="qa-date">Date effective</FieldLabel>
                <Input
                  id="qa-date"
                  type="date"
                  value={effectiveDate}
                  onChange={(e) => setEffectiveDate(e.target.value)}
                  required
                />
              </div>
              <div>
                <FieldLabel htmlFor="qa-time">Heure (Goma)</FieldLabel>
                <Input
                  id="qa-time"
                  type="time"
                  value={effectiveTime}
                  onChange={(e) => setEffectiveTime(e.target.value)}
                />
              </div>
              <div className="col-span-2 sm:col-span-1">
                <FieldLabel htmlFor="qa-ref">Référence</FieldLabel>
                <Input
                  id="qa-ref"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="Facultatif"
                  maxLength={80}
                />
              </div>
            </div>

            <div>
              <FieldLabel htmlFor="qa-note">Note (facultatif)</FieldLabel>
              <Textarea
                id="qa-note"
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ex. Courses au marché Virunga"
                maxLength={500}
              />
            </div>

            {error && (
              <div className="flex items-start gap-2 text-sm text-[#BA1A1A] dark:text-[#FFB4AB]" role="alert">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <Button variant="secondary" onClick={onClose} disabled={busy}>
                Annuler
              </Button>
              <Button type="submit" variant={tab === 'income' ? 'emerald' : 'primary'} disabled={busy}>
                {busy
                  ? 'Enregistrement…'
                  : overdraftAck
                  ? 'Confirmer malgré le découvert'
                  : tab === 'income'
                  ? 'Enregistrer le revenu'
                  : 'Enregistrer la dépense'}
              </Button>
            </div>
          </form>
        )}

        {tab === 'transfer' && (
          <form onSubmit={handleSaveTransfer} className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <FieldLabel htmlFor="tr-from">Depuis le portefeuille</FieldLabel>
                <Select
                  id="tr-from"
                  value={fromWallet?.id || ''}
                  onChange={(e) => setFromWalletId(e.target.value)}
                >
                  {activeWallets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} ({w.currency})
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <FieldLabel htmlFor="tr-to">Vers le portefeuille</FieldLabel>
                <Select
                  id="tr-to"
                  value={toWallet?.id || ''}
                  onChange={(e) => setToWalletId(e.target.value)}
                >
                  {activeWallets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} ({w.currency})
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <FieldLabel htmlFor="tr-out">
                  Montant sortant ({fromWallet?.currency || 'USD'})
                </FieldLabel>
                <Input
                  id="tr-out"
                  inputMode="decimal"
                  className="tabular-nums"
                  value={outAmountInput}
                  onChange={(e) => setOutAmountInput(e.target.value)}
                  required
                />
              </div>
              {isFx && (
                <div>
                  <FieldLabel htmlFor="tr-in">
                    Montant entrant ({toWallet?.currency})
                  </FieldLabel>
                  <Input
                    id="tr-in"
                    inputMode="decimal"
                    className="tabular-nums"
                    value={inAmountInput}
                    onChange={(e) => setInAmountInput(e.target.value)}
                    required
                  />
                </div>
              )}
              <div>
                <FieldLabel htmlFor="tr-fee">
                  Frais séparés ({fromWallet?.currency || 'USD'})
                </FieldLabel>
                <Input
                  id="tr-fee"
                  inputMode="decimal"
                  className="tabular-nums"
                  value={feeInput}
                  onChange={(e) => setFeeInput(e.target.value)}
                />
              </div>
              <div>
                <FieldLabel htmlFor="tr-date">Date effective</FieldLabel>
                <Input
                  id="tr-date"
                  type="date"
                  value={effectiveDate}
                  onChange={(e) => setEffectiveDate(e.target.value)}
                />
              </div>
            </div>

            {isFx && (
              <div className="p-3 rounded-xl bg-[#E9F1FF] dark:bg-[#0F2942]/60 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#0F2942] dark:text-[#D1E4FF]">
                  <span>
                    Change USD/CDF · Dernier taux :{' '}
                    {latestRate ? `1 USD = ${formatRateScaled(latestRate.rateScaled)}` : 'non défini'}
                  </span>
                  <button
                    type="button"
                    onClick={autoConvertFx}
                    className="font-semibold underline cursor-pointer"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5 inline mr-1" />
                    Calculer
                  </button>
                </div>
                <Input
                  inputMode="decimal"
                  placeholder="Taux manuel (CDF pour 1 USD), facultatif"
                  value={customRateInput}
                  onChange={(e) => setCustomRateInput(e.target.value)}
                  className="tabular-nums"
                />
              </div>
            )}

            <div>
              <FieldLabel htmlFor="tr-note">Note (facultatif)</FieldLabel>
              <Input
                id="tr-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ex. Dépôt vers M-Pesa"
                maxLength={500}
              />
            </div>

            <p className="text-xs text-[#74777E] dark:text-[#8D9198]">
              Un transfert interne n’est pas comptabilisé comme une dépense. Les frais éventuels sont
              enregistrés séparément en charge.
            </p>

            {error && <p className="text-sm text-[#BA1A1A] dark:text-[#FFB4AB]" role="alert">{error}</p>}

            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={onClose} disabled={busy}>
                Annuler
              </Button>
              <Button type="submit" variant="emerald" disabled={busy}>
                {busy ? 'Validation…' : isFx ? 'Valider le change' : 'Valider le transfert'}
              </Button>
            </div>
          </form>
        )}

        {tab === 'debt' && (
          <form onSubmit={handleSaveDebt} className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <FieldLabel htmlFor="db-dir">Sens</FieldLabel>
                <Select
                  id="db-dir"
                  value={debtDirection}
                  onChange={(e) => {
                    const next = e.target.value as DebtDirection;
                    setDebtDirection(next);
                    if (next === 'owed_to_me' && debtImpactMode === 'credit_expense') {
                      setDebtImpactMode('tracking_only');
                    }
                  }}
                >
                  <option value="i_owe">Je dois (emprunt / dette)</option>
                  <option value="owed_to_me">On me doit (prêt / créance)</option>
                </Select>
              </div>
              <div>
                <FieldLabel htmlFor="db-cur">Devise</FieldLabel>
                <Select
                  id="db-cur"
                  value={debtCurrency}
                  onChange={(e) => {
                    setDebtCurrency(e.target.value as CurrencyCode);
                    setDebtWalletId('');
                  }}
                >
                  <option value="USD">USD</option>
                  <option value="CDF">CDF</option>
                </Select>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <FieldLabel htmlFor="db-name">Contact</FieldLabel>
                <Input
                  id="db-name"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Nom de la personne"
                  required
                  maxLength={80}
                />
              </div>
              <div>
                <FieldLabel htmlFor="db-phone">Téléphone (facultatif)</FieldLabel>
                <Input
                  id="db-phone"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="+243..."
                  maxLength={32}
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <FieldLabel htmlFor="db-amt">Principal ({debtCurrency})</FieldLabel>
                <Input
                  id="db-amt"
                  inputMode="decimal"
                  className="tabular-nums"
                  value={debtAmountInput}
                  onChange={(e) => setDebtAmountInput(e.target.value)}
                  required
                />
              </div>
              <div>
                <FieldLabel htmlFor="db-due">Échéance (facultatif)</FieldLabel>
                <Input
                  id="db-due"
                  type="date"
                  value={debtDueAt}
                  onChange={(e) => setDebtDueAt(e.target.value)}
                />
              </div>
            </div>

            <fieldset className="space-y-2 p-3 rounded-xl bg-[#F5F3F5] dark:bg-[#121315]">
              <legend className="text-xs font-semibold text-[#0F2942] dark:text-[#E3E2E4] mb-1">
                Impact sur mes portefeuilles actuels
              </legend>

              <label className="flex items-start gap-2.5 text-xs text-[#1B1C1E] dark:text-[#E3E2E4] cursor-pointer">
                <input
                  type="radio"
                  name="debt-impact"
                  checked={debtImpactMode === 'tracking_only'}
                  onChange={() => {
                    setDebtImpactMode('tracking_only');
                    setDebtWalletId('');
                  }}
                  className="mt-0.5 accent-[#1B7A5E]"
                />
                <span>
                  <strong>Suivi uniquement (recommandé)</strong> — ne modifie aucun de mes soldes
                  actuels. Utile tant que le paiement ne part pas de l’argent déjà suivi.
                </span>
              </label>

              <label className="flex items-start gap-2.5 text-xs text-[#43474D] dark:text-[#C3C6CE] cursor-pointer">
                <input
                  type="radio"
                  name="debt-impact"
                  checked={debtImpactMode === 'wallet_cash'}
                  onChange={() => setDebtImpactMode('wallet_cash')}
                  className="mt-0.5 accent-[#1B7A5E]"
                />
                <span>
                  <strong>Mouvement réel sur un portefeuille</strong> —{' '}
                  {debtDirection === 'i_owe'
                    ? 'ajouter cet emprunt au portefeuille choisi aujourd’hui.'
                    : 'soustraire ce prêt du portefeuille choisi aujourd’hui.'}
                </span>
              </label>

              {debtDirection === 'i_owe' && (
                <label className="flex items-start gap-2.5 text-xs text-[#43474D] dark:text-[#C3C6CE] cursor-pointer">
                  <input
                    type="radio"
                    name="debt-impact"
                    checked={debtImpactMode === 'credit_expense'}
                    onChange={() => {
                      setDebtImpactMode('credit_expense');
                      setDebtWalletId('');
                    }}
                    className="mt-0.5 accent-[#1B7A5E]"
                  />
                  <span>
                    <strong>Achat à crédit</strong> — enregistrer la dépense une fois sans débiter
                    aucun portefeuille avant le remboursement.
                  </span>
                </label>
              )}

              {debtImpactMode === 'wallet_cash' && (
                <div className="pt-2 space-y-1.5">
                  <FieldLabel htmlFor="db-wallet">
                    Portefeuille concerné ({debtCurrency})
                  </FieldLabel>
                  <Select
                    id="db-wallet"
                    value={debtWalletId}
                    onChange={(e) => setDebtWalletId(e.target.value)}
                    required
                  >
                    <option value="">Choisir un portefeuille…</option>
                    {activeWallets
                      .filter((w) => w.currency === debtCurrency)
                      .map((w) => {
                        const bal = walletBalances.find((b) => b.wallet.id === w.id)?.confirmedMinor ?? 0;
                        return (
                          <option key={w.id} value={w.id}>
                            {w.name} ({formatMoney(bal, w.currency)})
                          </option>
                        );
                      })}
                  </Select>
                  {debtWalletId && (() => {
                    const target = activeWallets.find((w) => w.id === debtWalletId);
                    const parsed = parseAmountToMinor(debtAmountInput, debtCurrency);
                    if (!target) return null;
                    const current = walletBalances.find((b) => b.wallet.id === target.id)?.confirmedMinor ?? 0;
                    const next = parsed !== null ? current + (debtDirection === 'i_owe' ? parsed : -parsed) : null;
                    return (
                      <p className="text-[11px] text-[#0F2942] dark:text-[#D1E4FF] tabular-nums">
                        Impact sur « {target.name} » : {formatMoney(current, target.currency)}
                        {next !== null ? ` → ${formatMoney(next, target.currency)}` : ''}
                      </p>
                    );
                  })()}
                </div>
              )}
            </fieldset>

            <div>
              <FieldLabel htmlFor="db-reason">Motif</FieldLabel>
              <Input
                id="db-reason"
                value={debtReason}
                onChange={(e) => setDebtReason(e.target.value)}
                placeholder="Ex. Avance chantier / facture fournisseur"
                maxLength={240}
              />
            </div>

            {error && <p className="text-sm text-[#BA1A1A] dark:text-[#FFB4AB]" role="alert">{error}</p>}

            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={onClose} disabled={busy}>
                Annuler
              </Button>
              <Button type="submit" variant="primary" disabled={busy}>
                {busy ? 'Enregistrement…' : 'Enregistrer'}
              </Button>
            </div>
          </form>
        )}

        {tab === 'repayment' && (
          <form onSubmit={handleSaveRepayment} className="space-y-4">
            {openDebts.length === 0 ? (
              <p className="text-sm text-[#43474D] dark:text-[#C3C6CE] py-6 text-center">
                Aucune dette ni créance ouverte à rembourser.
              </p>
            ) : (
              <>
                <div>
                  <FieldLabel htmlFor="rp-debt">Dette ou créance</FieldLabel>
                  <Select
                    id="rp-debt"
                    value={selectedDebtSummary?.debt.id || ''}
                    onChange={(e) => {
                      setSelectedDebtId(e.target.value);
                      setRepayWalletId('');
                    }}
                  >
                    {openDebts.map((s) => (
                      <option key={s.debt.id} value={s.debt.id}>
                        {s.debt.direction === 'i_owe' ? 'Je dois' : 'On me doit'} · {s.debt.contactName} — restant{' '}
                        {formatMoney(s.remainingMinor, s.debt.currency)}
                      </option>
                    ))}
                  </Select>
                </div>

                {selectedDebtSummary && (
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <FieldLabel htmlFor="rp-amt">
                        Montant ({selectedDebtSummary.debt.currency}) · max{' '}
                        {formatMoney(selectedDebtSummary.remainingMinor, selectedDebtSummary.debt.currency)}
                      </FieldLabel>
                      <Input
                        id="rp-amt"
                        inputMode="decimal"
                        className="tabular-nums"
                        value={repayAmountInput}
                        onChange={(e) => setRepayAmountInput(e.target.value)}
                        required
                      />
                    </div>
                    <div>
                      <FieldLabel htmlFor="rp-wallet">Portefeuille ({selectedDebtSummary.debt.currency})</FieldLabel>
                      <Select
                        id="rp-wallet"
                        value={repayWalletId}
                        onChange={(e) => setRepayWalletId(e.target.value)}
                      >
                        <option value="">Hors portefeuille suivi (ne modifie aucun solde)</option>
                        {matchingRepayWallets.map((w) => {
                          const bal = walletBalances.find((b) => b.wallet.id === w.id)?.confirmedMinor ?? 0;
                          return (
                            <option key={w.id} value={w.id}>
                              {w.name} ({formatMoney(bal, w.currency)})
                            </option>
                          );
                        })}
                      </Select>
                      {repayWalletId ? (() => {
                        const target = matchingRepayWallets.find((w) => w.id === repayWalletId);
                        const parsed = parseAmountToMinor(repayAmountInput, selectedDebtSummary.debt.currency);
                        if (!target) return null;
                        const current = walletBalances.find((b) => b.wallet.id === target.id)?.confirmedMinor ?? 0;
                        const next =
                          parsed !== null
                            ? current + (selectedDebtSummary.debt.direction === 'i_owe' ? -parsed : parsed)
                            : null;
                        return (
                          <p className="text-[11px] text-[#0F2942] dark:text-[#D1E4FF] mt-1 tabular-nums">
                            Impact sur « {target.name} » : {formatMoney(current, target.currency)}
                            {next !== null ? ` → ${formatMoney(next, target.currency)}` : ''}
                          </p>
                        );
                      })() : (
                        <p className="text-[11px] text-[#74777E] dark:text-[#8D9198] mt-1">
                          Vos soldes restent intacts tant que vous ne choisissez pas un portefeuille réel.
                        </p>
                      )}
                    </div>
                  </div>
                )}

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <FieldLabel htmlFor="rp-date">Date effective</FieldLabel>
                    <Input
                      id="rp-date"
                      type="date"
                      value={effectiveDate}
                      onChange={(e) => setEffectiveDate(e.target.value)}
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="rp-note">Note</FieldLabel>
                    <Input
                      id="rp-note"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Facultatif"
                      maxLength={500}
                    />
                  </div>
                </div>

                {error && <p className="text-sm text-[#BA1A1A] dark:text-[#FFB4AB]" role="alert">{error}</p>}

                <div className="flex flex-wrap justify-end gap-2">
                  <Button variant="secondary" onClick={onClose} disabled={busy}>
                    Annuler
                  </Button>
                  <Button type="submit" variant="emerald" disabled={busy}>
                    {busy ? 'Enregistrement…' : 'Enregistrer le remboursement'}
                  </Button>
                </div>
              </>
            )}
          </form>
        )}

        {tab === 'assistant' && assistantEnabled && (
          <div className="space-y-4">
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#EAF6F1] dark:bg-[#002E21]/50 text-xs text-[#1B1C1E] dark:text-[#E3E2E4] cursor-pointer">
              <input
                type="checkbox"
                checked={aiConsent}
                onChange={(e) => setAiConsent(e.target.checked)}
                className="mt-0.5 accent-[#1B7A5E]"
              />
              <span>
                J’accepte d’envoyer uniquement le texte saisi ou l’image du reçu sélectionné pour proposer un
                brouillon vérifiable. Aucune écriture n’est effectuée sans ma confirmation.
              </span>
            </label>

            <div className="space-y-2">
              <FieldLabel htmlFor="ai-text">Saisie en langage naturel</FieldLabel>
              <Textarea
                id="ai-text"
                rows={2}
                value={aiText}
                onChange={(e) => setAiText(e.target.value)}
                placeholder="Ex. J'ai dépensé 3000 FC pour le transport et 5 USD pour Internet"
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleParseText}
                  disabled={aiLoading || !aiText.trim()}
                >
                  <FileText className="w-4 h-4" />
                  {aiLoading ? 'Analyse…' : 'Proposer des brouillons'}
                </Button>

                <label className="inline-flex items-center gap-2 rounded-lg border border-[#C3C6CE] dark:border-[#43474D] px-3 py-1.5 text-xs font-semibold min-h-[38px] cursor-pointer hover:bg-[#F5F3F5] dark:hover:bg-[#292A2C]">
                  <Camera className="w-4 h-4" />
                  <span>Analyser photo de reçu</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(e) => handleReceiptFile(e.target.files?.[0])}
                  />
                </label>
              </div>
            </div>

            {error && <p className="text-sm text-[#BA1A1A] dark:text-[#FFB4AB]" role="alert">{error}</p>}

            {aiDrafts.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-[#EFEDF0] dark:border-[#292A2C]">
                <p className="text-xs font-semibold text-[#0F2942] dark:text-[#E3E2E4]">
                  Brouillons proposés (cliquez pour vérifier puis enregistrer) :
                </p>
                {aiDrafts.map((d, i) => (
                  <div
                    key={i}
                    className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-[#F5F3F5] dark:bg-[#121315] min-w-0"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold tabular-nums">
                        {d.kind === 'income' ? '+' : '−'} {d.amountText} {d.currency} · {d.suggestedCategoryName}
                      </p>
                      <p className="text-xs text-[#43474D] dark:text-[#C3C6CE] truncate">{d.note}</p>
                      {d.uncertaintyNote && (
                        <p className="text-xs text-[#7B5900] dark:text-[#F0BF5C] mt-0.5">
                          À vérifier : {d.uncertaintyNote}
                        </p>
                      )}
                    </div>
                    <Button size="sm" variant="emerald" onClick={() => applyDraftToForm(d)}>
                      <Check className="w-3.5 h-3.5" />
                      Utiliser
                    </Button>
                  </div>
                ))}
              </div>
            )}

            {receiptResult && (
              <div className="p-4 rounded-xl bg-[#F5F3F5] dark:bg-[#121315] space-y-2 border-t border-[#EFEDF0] dark:border-[#292A2C] min-w-0">
                <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold tabular-nums">
                      {receiptResult.amountText} {receiptResult.currency} — {receiptResult.merchant || 'Reçu'}
                    </p>
                    <p className="text-xs text-[#43474D] dark:text-[#C3C6CE]">
                      {receiptResult.effectiveDate || 'Date illisible'} · {receiptResult.suggestedCategoryName}
                    </p>
                    {receiptResult.summary && (
                      <p className="text-xs text-[#43474D] dark:text-[#C3C6CE] mt-1">{receiptResult.summary}</p>
                    )}
                    {receiptResult.uncertainFields?.length > 0 && (
                      <p className="text-xs text-[#7B5900] dark:text-[#F0BF5C] mt-1">
                        Champs incertains : {receiptResult.uncertainFields.join(', ')}
                      </p>
                    )}
                  </div>
                  <Button
                    size="sm"
                    variant="emerald"
                    onClick={() =>
                      applyDraftToForm({
                        kind: 'expense',
                        amountText: receiptResult.amountText,
                        currency: receiptResult.currency,
                        suggestedCategoryName: receiptResult.suggestedCategoryName,
                        note: `${receiptResult.merchant ? receiptResult.merchant + ' — ' : ''}${receiptResult.summary}`,
                        date: receiptResult.effectiveDate,
                        reference: receiptResult.reference,
                      })
                    }
                  >
                    Pré-remplir
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
