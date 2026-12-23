import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Search,
  Ban,
  Edit3,
} from 'lucide-react';
import { formatDateFr, formatGomaTime } from '../../domain/dates.ts';
import {
  CREDIT_WALLET_ID,
  EXTERNAL_WALLET_ID,
  getCashflowSign,
  getTransactionKindLabel,
  getWalletDisplayName,
} from '../../domain/ledger.ts';
import { formatMoney, minorToInputString, parseAmountToMinor } from '../../domain/money.ts';
import {
  Category,
  CurrencyCode,
  Transaction,
  Wallet,
} from '../../domain/types.ts';
import { cancelTransaction, updateTransaction } from '../../services/db.ts';
import { useActionLoading } from '../ActionLoadingProvider.tsx';
import {
  Button,
  Card,
  ConfirmModal,
  EmptyState,
  FieldLabel,
  Input,
  Modal,
  Select,
  Textarea,
} from '../ui/Primitives.tsx';

interface Props {
  uid: string;
  transactions: Transaction[];
  wallets: Wallet[];
  categories: Category[];
  pendingTxIds: Set<string>;
  onToast: (msg: string) => void;
}

const PAGE_SIZE = 25;

export const ActivitiesView: React.FC<Props> = ({
  uid,
  transactions,
  wallets,
  categories,
  pendingTxIds,
  onToast,
}) => {
  const { runWithLoading } = useActionLoading();
  const [search, setSearch] = useState('');
  const [currencyFilter, setCurrencyFilter] = useState<'ALL' | CurrencyCode>('ALL');
  const [walletFilter, setWalletFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'confirmed' | 'cancelled'>('ALL');
  const [page, setPage] = useState(1);

  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [editAmount, setEditAmount] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editCatId, setEditCatId] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const [editErr, setEditErr] = useState<string | null>(null);

  const [cancelTarget, setCancelTarget] = useState<Transaction | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelBusy, setCancelBusy] = useState(false);

  const wMap = useMemo(() => new Map(wallets.map((w) => [w.id, w.name])), [wallets]);
  const cMap = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);

  const filteredWithoutCurrency = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (walletFilter && tx.walletId !== walletFilter) return false;
      if (categoryFilter && tx.categoryId !== categoryFilter) return false;
      if (statusFilter !== 'ALL' && tx.status !== statusFilter) return false;
      if (q) {
        const hay = [
          tx.note,
          tx.reference,
          getWalletDisplayName(tx.walletId, wMap, ''),
          cMap.get(tx.categoryId) ?? '',
          getTransactionKindLabel(tx.kind),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [transactions, walletFilter, categoryFilter, statusFilter, search, wMap, cMap]);

  const currencyCounts = useMemo(() => {
    let usd = 0;
    let cdf = 0;
    for (const tx of filteredWithoutCurrency) {
      if (tx.currency === 'USD') usd += 1;
      else if (tx.currency === 'CDF') cdf += 1;
    }
    return { ALL: filteredWithoutCurrency.length, USD: usd, CDF: cdf };
  }, [filteredWithoutCurrency]);

  const filtered = useMemo(
    () =>
      currencyFilter === 'ALL'
        ? filteredWithoutCurrency
        : filteredWithoutCurrency.filter((tx) => tx.currency === currencyFilter),
    [filteredWithoutCurrency, currencyFilter]
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const openEdit = (tx: Transaction) => {
    setSelectedTx(tx);
    setEditAmount(minorToInputString(tx.amountMinor, tx.currency));
    setEditNote(tx.note);
    setEditDate(tx.effectiveDate);
    setEditCatId(tx.categoryId);
    setEditErr(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTx) return;
    const minor = parseAmountToMinor(editAmount, selectedTx.currency);
    if (minor === null) {
      setEditErr('Montant invalide.');
      return;
    }
    setEditBusy(true);
    try {
      await runWithLoading('Mise à jour de l’opération…', () =>
        updateTransaction(uid, selectedTx.id, {
          amountMinor: minor,
          note: editNote.trim().slice(0, 500),
          effectiveDate: editDate,
          categoryId: editCatId,
        })
      );
      setSelectedTx(null);
      onToast('Opération mise à jour.');
    } catch (err) {
      setEditErr(err instanceof Error ? err.message : 'Erreur lors de la mise à jour.');
    } finally {
      setEditBusy(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    setCancelBusy(true);
    try {
      await runWithLoading('Annulation et actualisation du journal…', () =>
        cancelTransaction(uid, cancelTarget, cancelReason || 'Correction / annulation')
      );
      setCancelTarget(null);
      setCancelReason('');
      onToast('Opération annulée de manière traçable.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur lors de l’annulation.');
    } finally {
      setCancelBusy(false);
    }
  };

  return (
    <div className="space-y-4 w-full min-w-0 max-w-full">
      {/* Quick USD / CDF segmented filter */}
      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div
          role="group"
          aria-label="Filtrer par devise"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F5F3F5] dark:bg-[#1B1C1E] border border-[#C3C6CE]/50 dark:border-[#43474D]/60 max-w-full overflow-x-auto no-scrollbar"
        >
          {(
            [
              { id: 'ALL', label: 'Toutes' },
              { id: 'USD', label: 'USD' },
              { id: 'CDF', label: 'CDF' },
            ] as const
          ).map(({ id, label }) => {
            const active = currencyFilter === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setCurrencyFilter(id);
                  setPage(1);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer mc-press ${
                  active
                    ? 'bg-[#0F2942] text-white dark:bg-[#B0C9E8] dark:text-[#0F2942] shadow-xs'
                    : 'text-[#43474D] dark:text-[#C3C6CE] hover:bg-white/70 dark:hover:bg-[#292A2C]'
                }`}
              >
                <span>{label}</span>
                <span
                  className={`font-mono text-[11px] tabular-nums px-1.5 py-0.5 rounded-md ${
                    active
                      ? 'bg-white/18 text-white dark:bg-[#0F2942]/15 dark:text-[#0F2942]'
                      : 'bg-[#E3E2E4]/70 dark:bg-[#292A2C] text-[#43474D] dark:text-[#C3C6CE]'
                  }`}
                >
                  {currencyCounts[id]}
                </span>
              </button>
            );
          })}
        </div>
        <span className="text-xs text-[#74777E] dark:text-[#8D9198] tabular-nums">
          {filtered.length} opération{filtered.length > 1 ? 's' : ''}
          {currencyFilter !== 'ALL' ? ` en ${currencyFilter}` : ''}
        </span>
      </div>

      <Card className="p-3.5 sm:p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3 min-w-0">
          <div className="lg:col-span-2 relative">
            <Search className="w-4 h-4 text-[#74777E] absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              className="pl-9"
              placeholder="Rechercher une note, référence, catégorie…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <Select
            value={walletFilter}
            onChange={(e) => {
              setWalletFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Tous portefeuilles</option>
            <option value={EXTERNAL_WALLET_ID}>Hors portefeuille suivi</option>
            <option value={CREDIT_WALLET_ID}>Achat à crédit</option>
            {wallets.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} ({w.currency})
              </option>
            ))}
          </Select>
          <Select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'ALL' | 'confirmed' | 'cancelled');
              setPage(1);
            }}
          >
            <option value="ALL">Tous statuts</option>
            <option value="confirmed">Confirmées</option>
            <option value="cancelled">Annulées</option>
          </Select>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#74777E] dark:text-[#8D9198]">
          <span>{filtered.length} opération(s) trouvée(s)</span>
          <Select
            className="w-full sm:w-auto min-h-[38px] sm:min-h-[34px] py-1 text-xs"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Toutes catégories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </div>
      </Card>

      <Card className="overflow-hidden">
        {paged.length === 0 ? (
          <EmptyState
            title="Aucune opération correspondante"
            description="Ajustez vos filtres ou ajoutez une nouvelle opération."
          />
        ) : (
          <>
            {/* Mobile Flutter-style ListTile view (zero horizontal scroll) */}
            <ul className="md:hidden divide-y divide-[#EFEDF0] dark:divide-[#292A2C] mc-list-stagger">
              {paged.map((tx) => {
                const isIn = getCashflowSign(tx.kind) === 1;
                const isCancelled = tx.status === 'cancelled';
                const isPending = pendingTxIds.has(tx.id);
                const canEdit =
                  !isCancelled &&
                  (tx.kind === 'expense' || tx.kind === 'income' || tx.kind === 'fee_expense');
                return (
                  <li
                    key={tx.id}
                    className={`p-4 space-y-2.5 transition-colors hover:bg-[#FAF9FB] dark:hover:bg-[#1F2022] ${
                      isCancelled ? 'opacity-55' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5 min-w-0">
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <span
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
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
                        </span>
                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-sm font-semibold truncate text-[#1B1C1E] dark:text-[#E3E2E4] ${
                              isCancelled ? 'line-through' : ''
                            }`}
                          >
                            {tx.note || cMap.get(tx.categoryId) || getTransactionKindLabel(tx.kind)}
                          </p>
                          <p className="text-xs text-[#74777E] dark:text-[#8D9198] mt-0.5 break-words">
                            {formatDateFr(tx.effectiveDate)} · {formatGomaTime(tx.occurredAt)} ·{' '}
                            {getWalletDisplayName(tx.walletId, wMap)}
                          </p>
                          <p className="text-[11px] text-[#74777E] dark:text-[#8D9198] mt-0.5 break-words">
                            {getTransactionKindLabel(tx.kind)}
                            {cMap.get(tx.categoryId) ? ` · ${cMap.get(tx.categoryId)}` : ''}
                            {tx.scope === 'business' ? ' · Pro' : ''}
                            {isPending ? ' · En attente sync' : ''}
                            {isCancelled ? ` · Annulée` : ''}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`text-xs sm:text-sm font-mono font-bold tabular-nums whitespace-nowrap shrink-0 ${
                          isCancelled
                            ? 'line-through text-[#74777E]'
                            : isIn
                            ? 'text-[#1B7A5E] dark:text-[#81D7B6]'
                            : 'text-[#BA1A1A] dark:text-[#FFB4AB]'
                        }`}
                      >
                        {formatMoney(isIn ? tx.amountMinor : -tx.amountMinor, tx.currency, {
                          signed: true,
                        })}
                      </span>
                    </div>
                    {!isCancelled && (
                      <div className="flex flex-wrap items-center justify-end gap-2 pl-0 sm:pl-11">
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openEdit(tx)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#43474D] dark:text-[#C3C6CE] bg-[#F5F3F5] dark:bg-[#292A2C] cursor-pointer mc-press"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Modifier
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setCancelTarget(tx);
                            setCancelReason('');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#BA1A1A] dark:text-[#FFB4AB] bg-[#FFDAD6]/45 dark:bg-[#93000A]/30 cursor-pointer mc-press"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          Annuler
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>

            {/* Desktop table view */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#EFEDF0] dark:border-[#292A2C] text-xs font-semibold text-[#43474D] dark:text-[#C3C6CE]">
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Libellé &amp; catégorie</th>
                    <th className="py-3 px-4">Portefeuille</th>
                    <th className="py-3 px-4 text-right">Montant</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEDF0] dark:divide-[#292A2C]">
                {paged.map((tx) => {
                  const isIn = getCashflowSign(tx.kind) === 1;
                  const isCancelled = tx.status === 'cancelled';
                  const isPending = pendingTxIds.has(tx.id);
                  const canEdit =
                    !isCancelled &&
                    (tx.kind === 'expense' || tx.kind === 'income' || tx.kind === 'fee_expense');
                  return (
                    <tr
                      key={tx.id}
                      className={`hover:bg-[#FAF9FB] dark:hover:bg-[#1F2022] ${
                        isCancelled ? 'opacity-55' : ''
                      }`}
                    >
                      <td className="py-3 px-4 text-xs tabular-nums whitespace-nowrap text-[#43474D] dark:text-[#C3C6CE]">
                        <div>{formatDateFr(tx.effectiveDate)}</div>
                        <div className="text-[#74777E] dark:text-[#8D9198]">
                          {formatGomaTime(tx.occurredAt)}
                        </div>
                      </td>
                      <td className="py-3 px-4 min-w-[200px]">
                        <div className="flex items-center gap-2">
                          <span
                            className={
                              isIn
                                ? 'text-[#1B7A5E] dark:text-[#81D7B6]'
                                : 'text-[#BA1A1A] dark:text-[#FFB4AB]'
                            }
                          >
                            {isIn ? (
                              <ArrowDownLeft className="w-4 h-4" />
                            ) : (
                              <ArrowUpRight className="w-4 h-4" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <p
                              className={`text-sm font-medium truncate ${
                                isCancelled ? 'line-through' : ''
                              }`}
                            >
                              {tx.note || cMap.get(tx.categoryId) || getTransactionKindLabel(tx.kind)}
                            </p>
                            <p className="text-xs text-[#74777E] dark:text-[#8D9198]">
                              {getTransactionKindLabel(tx.kind)}
                              {cMap.get(tx.categoryId) ? ` · ${cMap.get(tx.categoryId)}` : ''}
                              {tx.scope === 'business' ? ' · Pro' : ''}
                              {isPending ? ' · En attente sync' : ''}
                              {isCancelled ? ` · Annulée (${tx.cancelReason || 'motif'})` : ''}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#43474D] dark:text-[#C3C6CE] whitespace-nowrap">
                        {getWalletDisplayName(tx.walletId, wMap)}
                      </td>
                      <td
                        className={`py-3 px-4 text-sm font-mono font-semibold tabular-nums text-right whitespace-nowrap ${
                          isCancelled
                            ? 'line-through text-[#74777E]'
                            : isIn
                            ? 'text-[#1B7A5E] dark:text-[#81D7B6]'
                            : 'text-[#BA1A1A] dark:text-[#FFB4AB]'
                        }`}
                      >
                        {formatMoney(isIn ? tx.amountMinor : -tx.amountMinor, tx.currency, {
                          signed: true,
                        })}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {!isCancelled && (
                          <div className="inline-flex items-center gap-1">
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => openEdit(tx)}
                                title="Modifier"
                                aria-label="Modifier l'opération"
                                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-[#43474D] dark:text-[#C3C6CE] hover:bg-[#EFEDF0] dark:hover:bg-[#292A2C] cursor-pointer"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setCancelTarget(tx);
                                setCancelReason('');
                              }}
                              title="Annuler (traçable)"
                              aria-label="Annuler l'opération"
                              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-[#BA1A1A] dark:text-[#FFB4AB] hover:bg-[#FFDAD6]/50 dark:hover:bg-[#93000A]/30 cursor-pointer"
                            >
                              <Ban className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}

        {totalPages > 1 && (
          <div className="px-4 py-3 border-t border-[#EFEDF0] dark:border-[#292A2C] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="tabular-nums text-[#74777E]">
              Page {page} / {totalPages}
            </span>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Précédent
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Suivant
              </Button>
            </div>
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(selectedTx)}
        onClose={() => setSelectedTx(null)}
        title="Modifier l’opération"
        maxWidthClass="max-w-md"
        dismissDisabled={editBusy}
      >
        {selectedTx && (
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <FieldLabel>Montant ({selectedTx.currency})</FieldLabel>
                <Input
                  inputMode="decimal"
                  className="tabular-nums"
                  value={editAmount}
                  onChange={(e) => setEditAmount(e.target.value)}
                  required
                />
              </div>
              <div>
                <FieldLabel>Date effective</FieldLabel>
                <Input
                  type="date"
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  required
                />
              </div>
            </div>
            <div>
              <FieldLabel>Catégorie</FieldLabel>
              <Select value={editCatId} onChange={(e) => setEditCatId(e.target.value)}>
                {categories
                  .filter((c) => c.type === (selectedTx.kind === 'income' ? 'income' : 'expense'))
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </Select>
            </div>
            <div>
              <FieldLabel>Note</FieldLabel>
              <Textarea
                rows={2}
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                maxLength={500}
              />
            </div>
            {editErr && <p className="text-sm text-[#BA1A1A] dark:text-[#FFB4AB]">{editErr}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setSelectedTx(null)} disabled={editBusy}>
                Annuler
              </Button>
              <Button type="submit" variant="emerald" disabled={editBusy}>
                {editBusy ? 'Mise à jour…' : 'Enregistrer'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        onConfirm={handleConfirmCancel}
        title="Annuler cette opération ?"
        description="L’écriture restera visible dans le journal d’audit avec le statut « Annulée » mais sera exclue des soldes, budgets et rapports."
        confirmLabel="Annuler l’opération"
        danger
        busy={cancelBusy}
      >
        <div>
          <FieldLabel htmlFor="cancel-reason">Motif d’annulation (obligatoire)</FieldLabel>
          <Input
            id="cancel-reason"
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Ex. Double saisie ou erreur de montant"
            maxLength={240}
          />
        </div>
      </ConfirmModal>
    </div>
  );
};
