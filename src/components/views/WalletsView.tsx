import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeftRight,
  Edit3,
  Plus,
  RotateCcw,
  Trash2,
  Wallet as WalletIcon,
} from 'lucide-react';
import { WALLET_TYPES, WALLET_TYPE_LABELS } from '../../domain/defaults.ts';
import { todayGomaDateKey } from '../../domain/dates.ts';
import { computeWalletBalances } from '../../domain/ledger.ts';
import {
  formatMoney,
  minorToInputString,
  parseNonNegativeAmountToMinor,
} from '../../domain/money.ts';
import { CurrencyCode, Transaction, Wallet, WalletType } from '../../domain/types.ts';
import { createWallet, deleteArchivedWallet, updateWallet } from '../../services/db.ts';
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
} from '../ui/Primitives.tsx';

interface Props {
  uid: string;
  wallets: Wallet[];
  transactions: Transaction[];
  pendingTxIds: Set<string>;
  onOpenTransfer: () => void;
  onToast: (msg: string) => void;
}

export const WalletsView: React.FC<Props> = ({
  uid,
  wallets,
  transactions,
  pendingTxIds,
  onOpenTransfer,
  onToast,
}) => {
  const { runWithLoading } = useActionLoading();
  const [showArchived, setShowArchived] = useState(false);

  // Create state
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [type, setType] = useState<WalletType>('mpesa');
  const [currency, setCurrency] = useState<CurrencyCode>('USD');
  const [openingInput, setOpeningInput] = useState('0');
  const [openingDate, setOpeningDate] = useState(todayGomaDateKey());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Edit state
  const [editTarget, setEditTarget] = useState<Wallet | null>(null);
  const [editName, setEditName] = useState('');
  const [editType, setEditType] = useState<WalletType>('cash');
  const [editOpeningInput, setEditOpeningInput] = useState('0');
  const [editOpeningDate, setEditOpeningDate] = useState(todayGomaDateKey());
  const [editError, setEditError] = useState<string | null>(null);

  // Permanent delete state (archived wallets only)
  const [deleteTarget, setDeleteTarget] = useState<Wallet | null>(null);

  const balances = useMemo(
    () => computeWalletBalances(wallets, transactions, pendingTxIds),
    [wallets, transactions, pendingTxIds]
  );

  const archivedCount = useMemo(
    () => wallets.filter((w) => w.archived).length,
    [wallets]
  );

  const visible = balances.filter((b) => (showArchived ? true : !b.wallet.archived));

  const linkedTxCountForDelete = useMemo(() => {
    if (!deleteTarget) return 0;
    return transactions.filter((t) => t.walletId === deleteTarget.id).length;
  }, [deleteTarget, transactions]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Indiquez un nom de portefeuille.');
      return;
    }
    const minor = parseNonNegativeAmountToMinor(openingInput, currency);
    if (minor === null) {
      setError('Solde d’ouverture invalide.');
      return;
    }
    setBusy(true);
    try {
      await runWithLoading('Création du portefeuille…', () =>
        createWallet(uid, {
          name: name.trim(),
          type,
          currency,
          openingAmountMinor: minor,
          openingDate,
        })
      );
      setModalOpen(false);
      setName('');
      setOpeningInput('0');
      onToast('Portefeuille créé.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la création.');
    } finally {
      setBusy(false);
    }
  };

  const openEdit = (wallet: Wallet) => {
    setEditTarget(wallet);
    setEditName(wallet.name);
    setEditType(wallet.type);
    setEditOpeningInput(minorToInputString(wallet.openingAmountMinor, wallet.currency));
    setEditOpeningDate(wallet.openingDate);
    setEditError(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setEditError(null);
    if (!editName.trim()) {
      setEditError('Indiquez un nom de portefeuille.');
      return;
    }
    const minor = parseNonNegativeAmountToMinor(editOpeningInput, editTarget.currency);
    if (minor === null) {
      setEditError(
        `Solde d’ouverture invalide (${
          editTarget.currency === 'CDF' ? 'francs entiers' : 'USD avec 2 décimales max'
        }).`
      );
      return;
    }
    setBusy(true);
    try {
      await runWithLoading('Mise à jour du portefeuille…', () =>
        updateWallet(uid, editTarget.id, {
          name: editName.trim().slice(0, 80),
          type: editType,
          openingAmountMinor: minor,
          openingDate: editOpeningDate,
        })
      );
      setEditTarget(null);
      onToast('Portefeuille mis à jour.');
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Erreur lors de la mise à jour.');
    } finally {
      setBusy(false);
    }
  };

  const toggleArchive = async (wallet: Wallet) => {
    try {
      await runWithLoading(
        wallet.archived ? 'Réactivation du portefeuille…' : 'Archivage du portefeuille…',
        () => updateWallet(uid, wallet.id, { archived: !wallet.archived })
      );
      onToast(
        wallet.archived
          ? 'Portefeuille réactivé.'
          : 'Portefeuille archivé. Vous pouvez le réactiver ou le supprimer définitivement depuis les archives.'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await runWithLoading('Suppression définitive du portefeuille…', () =>
        deleteArchivedWallet(uid, deleteTarget)
      );
      setDeleteTarget(null);
      onToast('Portefeuille supprimé définitivement.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur lors de la suppression.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5 w-full min-w-0 max-w-full">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <Button variant="emerald" size="sm" onClick={() => setModalOpen(true)}>
            <Plus className="w-4 h-4" />
            Nouveau portefeuille
          </Button>
          <Button variant="secondary" size="sm" onClick={onOpenTransfer}>
            <ArrowLeftRight className="w-4 h-4" />
            Transfert / Change
          </Button>
        </div>
        <button
          type="button"
          onClick={() => setShowArchived((s) => !s)}
          className="text-xs font-semibold text-[#43474D] dark:text-[#C3C6CE] hover:underline cursor-pointer"
        >
          {showArchived
            ? 'Masquer les archives'
            : `Afficher les archives${archivedCount > 0 ? ` (${archivedCount})` : ''}`}
        </button>
      </div>

      {visible.length === 0 ? (
        <Card>
          <EmptyState
            title="Aucun portefeuille actif"
            description="Ajoutez Espèces, M-Pesa, Airtel Money, Orange Money ou votre compte bancaire."
            actionLabel="Créer un portefeuille"
            onAction={() => setModalOpen(true)}
            icon={<WalletIcon className="w-5 h-5" />}
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4 mc-stagger min-w-0">
          {visible.map(({ wallet, confirmedMinor, pendingDeltaMinor, inflowsMinor, outflowsMinor }) => (
            <Card
              key={wallet.id}
              className={`p-4 sm:p-5 mc-card-pad flex flex-col justify-between gap-4 min-w-0 ${
                wallet.archived ? 'opacity-80 border-dashed' : ''
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-[#0F2942] dark:text-white truncate">
                      {wallet.name}
                    </h3>
                    <p className="text-xs text-[#74777E] dark:text-[#8D9198]">
                      {WALLET_TYPE_LABELS[wallet.type]} · {wallet.currency}
                      {wallet.archived ? ' · Archivé' : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(wallet)}
                      title="Modifier le portefeuille"
                      aria-label={`Modifier ${wallet.name}`}
                      className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl text-[#43474D] dark:text-[#C3C6CE] hover:bg-[#F5F3F5] dark:hover:bg-[#292A2C] cursor-pointer mc-press"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleArchive(wallet)}
                      title={wallet.archived ? 'Réactiver' : 'Archiver'}
                      aria-label={wallet.archived ? `Réactiver ${wallet.name}` : `Archiver ${wallet.name}`}
                      className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl text-[#43474D] dark:text-[#C3C6CE] hover:bg-[#F5F3F5] dark:hover:bg-[#292A2C] cursor-pointer mc-press"
                    >
                      {wallet.archived ? (
                        <RotateCcw className="w-4 h-4" />
                      ) : (
                        <Archive className="w-4 h-4" />
                      )}
                    </button>
                    {wallet.archived && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(wallet)}
                        title="Supprimer définitivement"
                        aria-label={`Supprimer définitivement ${wallet.name}`}
                        className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl text-[#BA1A1A] dark:text-[#FFB4AB] hover:bg-[#FFDAD6]/50 dark:hover:bg-[#93000A]/30 cursor-pointer mc-press"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                <p
                  className={`text-2xl font-bold font-mono tabular-nums mt-4 ${
                    confirmedMinor < 0
                      ? 'text-[#BA1A1A] dark:text-[#FFB4AB]'
                      : 'text-[#0F2942] dark:text-white'
                  }`}
                >
                  {formatMoney(confirmedMinor, wallet.currency)}
                </p>
                {pendingDeltaMinor !== 0 && (
                  <p className="text-xs text-[#7B5900] dark:text-[#F0BF5C] tabular-nums mt-0.5">
                    En attente : {formatMoney(pendingDeltaMinor, wallet.currency, { signed: true })}
                  </p>
                )}
              </div>

              <div className="pt-3 border-t border-[#EFEDF0] dark:border-[#292A2C] grid grid-cols-3 gap-2 text-[11px] tabular-nums min-w-0">
                <div className="min-w-0">
                  <span className="text-[#74777E] block truncate">Ouverture</span>
                  <span className="font-mono font-medium block truncate">
                    {formatMoney(wallet.openingAmountMinor, wallet.currency, { compact: true })}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-[#74777E] block truncate">Entrées</span>
                  <span className="font-mono font-medium text-[#1B7A5E] dark:text-[#81D7B6] block truncate">
                    {formatMoney(inflowsMinor, wallet.currency, { compact: true })}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-[#74777E] block truncate">Sorties</span>
                  <span className="font-mono font-medium text-[#BA1A1A] dark:text-[#FFB4AB] block truncate">
                    {formatMoney(outflowsMinor, wallet.currency, { compact: true })}
                  </span>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <p className="text-xs text-[#74777E] dark:text-[#8D9198]">
        Vous pouvez modifier le nom, le type ou le solde d’ouverture d’un portefeuille à tout moment.
        Pour supprimer définitivement un portefeuille, archivez-le d’abord puis affichez les archives.
      </p>

      {/* Create wallet modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Nouveau portefeuille"
        subtitle="Chaque portefeuille est strictement mono-devise."
        maxWidthClass="max-w-md"
        dismissDisabled={busy}
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <FieldLabel htmlFor="nw-name">Nom du portefeuille</FieldLabel>
            <Input
              id="nw-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex. M-Pesa USD"
              required
              maxLength={80}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel htmlFor="nw-type">Type</FieldLabel>
              <Select
                id="nw-type"
                value={type}
                onChange={(e) => setType(e.target.value as WalletType)}
              >
                {WALLET_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {WALLET_TYPE_LABELS[t]}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <FieldLabel htmlFor="nw-cur">Devise</FieldLabel>
              <Select
                id="nw-cur"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
              >
                <option value="USD">USD</option>
                <option value="CDF">CDF</option>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel htmlFor="nw-open">Solde d’ouverture</FieldLabel>
              <Input
                id="nw-open"
                inputMode="decimal"
                className="tabular-nums"
                value={openingInput}
                onChange={(e) => setOpeningInput(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel htmlFor="nw-date">Date d’ouverture</FieldLabel>
              <Input
                id="nw-date"
                type="date"
                value={openingDate}
                onChange={(e) => setOpeningDate(e.target.value)}
                required
              />
            </div>
          </div>
          {error && <p className="text-sm text-[#BA1A1A] dark:text-[#FFB4AB]">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)} disabled={busy}>
              Annuler
            </Button>
            <Button type="submit" variant="emerald" loading={busy}>
              {busy ? 'Création…' : 'Créer'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit wallet modal */}
      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title="Modifier le portefeuille"
        subtitle={
          editTarget
            ? `Devise : ${editTarget.currency} (figée pour préserver la cohérence des écritures).`
            : undefined
        }
        maxWidthClass="max-w-md"
        dismissDisabled={busy}
      >
        {editTarget && (
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div>
              <FieldLabel htmlFor="ew-name">Nom du portefeuille</FieldLabel>
              <Input
                id="ew-name"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
                maxLength={80}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <FieldLabel htmlFor="ew-type">Type</FieldLabel>
                <Select
                  id="ew-type"
                  value={editType}
                  onChange={(e) => setEditType(e.target.value as WalletType)}
                >
                  {WALLET_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {WALLET_TYPE_LABELS[t]}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <FieldLabel htmlFor="ew-cur">Devise</FieldLabel>
                <Input id="ew-cur" value={editTarget.currency} disabled className="opacity-70" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <FieldLabel htmlFor="ew-open">
                  Solde d’ouverture ({editTarget.currency})
                </FieldLabel>
                <Input
                  id="ew-open"
                  inputMode="decimal"
                  className="tabular-nums"
                  value={editOpeningInput}
                  onChange={(e) => setEditOpeningInput(e.target.value)}
                  required
                />
              </div>
              <div>
                <FieldLabel htmlFor="ew-date">Date d’ouverture</FieldLabel>
                <Input
                  id="ew-date"
                  type="date"
                  value={editOpeningDate}
                  onChange={(e) => setEditOpeningDate(e.target.value)}
                  required
                />
              </div>
            </div>
            {editError && (
              <p className="text-sm text-[#BA1A1A] dark:text-[#FFB4AB]">{editError}</p>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setEditTarget(null)} disabled={busy}>
                Annuler
              </Button>
              <Button type="submit" variant="emerald" loading={busy}>
                {busy ? 'Enregistrement…' : 'Enregistrer'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Permanent delete confirmation modal (archived wallets only) */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="Supprimer définitivement ce portefeuille ?"
        description={
          deleteTarget
            ? `Le portefeuille archivé « ${deleteTarget.name} » (${deleteTarget.currency}) sera supprimé définitivement et cette action est irréversible.${
                linkedTxCountForDelete > 0
                  ? ` Attention : ${linkedTxCountForDelete} opération(s) liée(s) resteront visibles dans le journal sous la mention « Portefeuille supprimé ».`
                  : ''
              }`
            : ''
        }
        confirmLabel="Supprimer définitivement"
        danger
        busy={busy}
      />
    </div>
  );
};
