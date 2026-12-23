import React, { useMemo, useState } from 'react';
import { CalendarPlus, Plus, Ban, HandCoins, Trash2 } from 'lucide-react';
import { formatDateFr, todayGomaDateKey } from '../../domain/dates.ts';
import { computeDebtSummaries, validateDebtRepayment } from '../../domain/ledger.ts';
import { formatMoney, parseAmountToMinor } from '../../domain/money.ts';
import { Debt, DebtDirection, DebtPayment, DebtStatus, DebtSummary, Wallet } from '../../domain/types.ts';
import {
  cancelDebt,
  deleteAllCancelledDebts,
  deleteCancelledDebt,
  recordDebtRepayment,
  updateDebtCalendarEvent,
} from '../../services/db.ts';
import { WorkspaceAuthError, createDebtCalendarReminder } from '../../services/workspace.ts';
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
  debts: Debt[];
  debtPayments: DebtPayment[];
  wallets: Wallet[];
  onAddDebt: () => void;
  onRequireReauth: () => Promise<void>;
  onToast: (msg: string) => void;
}

const STATUS_LABELS: Record<DebtStatus, string> = {
  open: 'Ouvert',
  partially_settled: 'Partiellement réglé',
  settled: 'Réglé',
  overdue: 'En retard',
  cancelled: 'Annulé',
};

export const DebtsView: React.FC<Props> = ({
  uid,
  debts,
  debtPayments,
  wallets,
  onAddDebt,
  onRequireReauth,
  onToast,
}) => {
  const { runWithLoading } = useActionLoading();
  const [directionFilter, setDirectionFilter] = useState<'ALL' | DebtDirection>('ALL');
  const [repayTarget, setRepayTarget] = useState<DebtSummary | null>(null);
  const [repayAmount, setRepayAmount] = useState('');
  const [repayWalletId, setRepayWalletId] = useState('');
  const [repayDate, setRepayDate] = useState(todayGomaDateKey());
  const [repayErr, setRepayErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [calendarTarget, setCalendarTarget] = useState<Debt | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Debt | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<DebtSummary | null>(null);
  const [purgeOpen, setPurgeOpen] = useState(false);

  const summaries = useMemo(
    () =>
      computeDebtSummaries(debts, debtPayments).sort((a, b) =>
        b.debt.openedAt.localeCompare(a.debt.openedAt)
      ),
    [debts, debtPayments]
  );

  const filtered = summaries.filter((s) =>
    directionFilter === 'ALL' ? true : s.debt.direction === directionFilter
  );

  const cancelledDebts = useMemo(
    () => debts.filter((d) => d.status === 'cancelled'),
    [debts]
  );

  const handleRepay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repayTarget) return;
    setRepayErr(null);
    const minor = parseAmountToMinor(repayAmount, repayTarget.debt.currency);
    if (minor === null) {
      setRepayErr(`Montant invalide (${repayTarget.debt.currency}).`);
      return;
    }
    const check = validateDebtRepayment(
      repayTarget.debt,
      repayTarget.payments,
      minor,
      repayTarget.debt.currency
    );
    if (!check.ok) {
      setRepayErr(check.error);
      return;
    }

    setBusy(true);
    try {
      await runWithLoading('Enregistrement du remboursement…', () =>
        recordDebtRepayment(uid, {
          debt: repayTarget.debt,
          amountMinor: minor,
          walletId: repayWalletId,
          effectiveDate: repayDate,
        })
      );
      setRepayTarget(null);
      setRepayAmount('');
      onToast('Remboursement enregistré.');
    } catch (err) {
      setRepayErr(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCalendar = async () => {
    if (!calendarTarget) return;
    setBusy(true);
    try {
      await runWithLoading('Création du rappel Google Calendar…', async () => {
        const { eventId } = await createDebtCalendarReminder(calendarTarget);
        await updateDebtCalendarEvent(uid, calendarTarget.id, eventId);
      });
      setCalendarTarget(null);
      onToast('Rappel ajouté dans Google Calendar.');
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        setCalendarTarget(null);
        onToast(err.message);
        await onRequireReauth();
      } else {
        onToast(err instanceof Error ? err.message : 'Erreur Google Calendar.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    if (!cancelTarget) return;
    setBusy(true);
    try {
      await runWithLoading('Annulation du dossier…', () =>
        cancelDebt(uid, cancelTarget, cancelReason || 'Annulation dossier')
      );
      setCancelTarget(null);
      setCancelReason('');
      onToast('Dossier annulé.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCancelled = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await runWithLoading('Suppression définitive du dossier…', () =>
        deleteCancelledDebt(uid, deleteTarget.debt, deleteTarget.payments)
      );
      setDeleteTarget(null);
      onToast('Dossier annulé supprimé définitivement.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur lors de la suppression.');
    } finally {
      setBusy(false);
    }
  };

  const handlePurgeCancelled = async () => {
    if (cancelledDebts.length === 0) return;
    setBusy(true);
    try {
      await runWithLoading('Suppression des dossiers annulés…', () =>
        deleteAllCancelledDebts(uid, cancelledDebts, debtPayments)
      );
      setPurgeOpen(false);
      onToast(`${cancelledDebts.length} dossier(s) annulé(s) supprimé(s) définitivement.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur lors de la suppression.');
    } finally {
      setBusy(false);
    }
  };

  const activeWallets = wallets.filter((w) => !w.archived);

  return (
    <div className="space-y-4 w-full min-w-0 max-w-full">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F5F3F5] dark:bg-[#1B1C1E] max-w-full overflow-x-auto no-scrollbar">
          {(
            [
              ['ALL', 'Tous'],
              ['i_owe', 'Je dois'],
              ['owed_to_me', 'On me doit'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setDirectionFilter(id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer mc-press ${
                directionFilter === id
                  ? 'bg-white dark:bg-[#292A2C] text-[#0F2942] dark:text-white shadow-xs'
                  : 'text-[#43474D] dark:text-[#C3C6CE]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {cancelledDebts.length > 0 && (
            <Button variant="secondary" size="sm" onClick={() => setPurgeOpen(true)}>
              <Trash2 className="w-4 h-4 text-[#BA1A1A] dark:text-[#FFB4AB]" />
              Supprimer les annulées ({cancelledDebts.length})
            </Button>
          )}
          <Button variant="emerald" size="sm" onClick={onAddDebt}>
            <Plus className="w-4 h-4" />
            Nouvelle dette / créance
          </Button>
        </div>
      </div>

      <p className="text-xs text-[#43474D] dark:text-[#C3C6CE] bg-[#F5F3F5] dark:bg-[#1B1C1E] rounded-xl px-3.5 py-2.5">
        Les dettes et créances sont suivies séparément : elles ne modifient jamais automatiquement
        vos portefeuilles réels. Vos soldes USD et CDF restent strictement intacts tant que vous ne
        choisissez pas explicitement un portefeuille lors d’un paiement réel.
      </p>

      {filtered.length === 0 ? (
        <Card>
          <EmptyState
            title="Aucune dette ni créance"
            description="Suivez ce que vous devez à des tiers et ce qu’ils vous doivent, avec remboursements partiels et rappels d’échéance."
            actionLabel="Ajouter un dossier"
            onAction={onAddDebt}
            icon={<HandCoins className="w-5 h-5" />}
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4 mc-stagger min-w-0">
          {filtered.map((s) => {
            const { debt, remainingMinor, paidMinor, displayStatus, payments } = s;
            const isOverdue = displayStatus === 'overdue';
            const canRepay = debt.status === 'confirmed' && remainingMinor > 0;
            return (
              <Card key={debt.id} className={`p-4 sm:p-5 mc-card-pad space-y-3 min-w-0 ${debt.status === 'cancelled' ? 'opacity-60' : ''}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs text-[#43474D] dark:text-[#C3C6CE]">
                      {debt.direction === 'i_owe' ? 'Je dois' : 'On me doit'} ·{' '}
                      <span
                        className={
                          isOverdue
                            ? 'text-[#BA1A1A] dark:text-[#FFB4AB] font-semibold'
                            : displayStatus === 'settled'
                            ? 'text-[#1B7A5E] dark:text-[#81D7B6] font-semibold'
                            : ''
                        }
                      >
                        {STATUS_LABELS[displayStatus]}
                      </span>
                    </p>
                    <h3 className="text-base font-bold text-[#0F2942] dark:text-white mt-0.5 truncate">
                      {debt.contactName}
                    </h3>
                    {debt.reason && (
                      <p className="text-xs text-[#43474D] dark:text-[#C3C6CE] mt-0.5">{debt.reason}</p>
                    )}
                  </div>
                  <div className="text-right tabular-nums shrink-0">
                    <p className="text-lg font-bold font-mono text-[#0F2942] dark:text-white">
                      {formatMoney(remainingMinor, debt.currency)}
                    </p>
                    <p className="text-[11px] text-[#74777E]">
                      sur {formatMoney(debt.principalMinor, debt.currency)}
                    </p>
                  </div>
                </div>

                <div className="text-xs text-[#74777E] dark:text-[#8D9198] flex flex-wrap gap-x-3 gap-y-1">
                  <span>Ouvert : {formatDateFr(debt.openedAt.slice(0, 10))}</span>
                  {debt.dueAt && <span>Échéance : {formatDateFr(debt.dueAt)}</span>}
                  {paidMinor > 0 && (
                    <span className="tabular-nums">Réglé : {formatMoney(paidMinor, debt.currency)}</span>
                  )}
                  {debt.isCreditExpense && <span>Achat à crédit</span>}
                  {debt.calendarEventId && <span>Rappel Agenda créé</span>}
                </div>

                {payments.length > 0 && (
                  <div className="pt-2 border-t border-[#EFEDF0] dark:border-[#292A2C] space-y-1">
                    {payments.slice(0, 3).map((p) => (
                      <div key={p.id} className="flex justify-between text-xs text-[#43474D] dark:text-[#C3C6CE] tabular-nums">
                        <span>Remboursement {formatDateFr(p.effectiveDate)}</span>
                        <span className="font-mono font-medium">
                          {formatMoney(p.amountMinor, p.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="pt-2 flex flex-wrap items-center gap-2">
                  {canRepay && (
                    <Button
                      variant="emerald"
                      size="sm"
                      onClick={() => {
                        setRepayTarget(s);
                        setRepayAmount('');
                        setRepayWalletId('');
                        setRepayErr(null);
                      }}
                    >
                      Rembourser
                    </Button>
                  )}
                  {debt.dueAt && debt.status === 'confirmed' && remainingMinor > 0 && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setCalendarTarget(debt)}
                    >
                      <CalendarPlus className="w-4 h-4" />
                      Rappel Agenda
                    </Button>
                  )}
                  {debt.status === 'confirmed' && (
                    <button
                      type="button"
                      onClick={() => {
                        setCancelTarget(debt);
                        setCancelReason('');
                      }}
                      className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-[#BA1A1A] dark:text-[#FFB4AB] hover:underline cursor-pointer"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      Annuler
                    </button>
                  )}
                  {debt.status === 'cancelled' && (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(s)}
                      className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-[#BA1A1A] dark:text-[#FFB4AB] hover:underline cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Supprimer définitivement
                    </button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={Boolean(repayTarget)}
        onClose={() => setRepayTarget(null)}
        title="Enregistrer un remboursement"
        maxWidthClass="max-w-md"
        dismissDisabled={busy}
      >
        {repayTarget && (
          <form onSubmit={handleRepay} className="space-y-4">
            <p className="text-xs text-[#43474D] dark:text-[#C3C6CE]">
              {repayTarget.debt.contactName} · Restant dû :{' '}
              <strong className="font-mono tabular-nums">
                {formatMoney(repayTarget.remainingMinor, repayTarget.debt.currency)}
              </strong>
            </p>
            <div>
              <FieldLabel>Montant ({repayTarget.debt.currency})</FieldLabel>
              <Input
                inputMode="decimal"
                className="tabular-nums"
                value={repayAmount}
                onChange={(e) => setRepayAmount(e.target.value)}
                required
              />
            </div>
            <div>
              <FieldLabel>Portefeuille ({repayTarget.debt.currency})</FieldLabel>
              <Select value={repayWalletId} onChange={(e) => setRepayWalletId(e.target.value)}>
                <option value="">Hors portefeuille suivi (ne modifie aucun solde)</option>
                {activeWallets
                  .filter((w) => w.currency === repayTarget.debt.currency)
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
              </Select>
              <p className="text-[11px] text-[#74777E] dark:text-[#8D9198] mt-1">
                Laissez « Hors portefeuille suivi » si vous utilisez un autre argent que vos soldes enregistrés.
              </p>
            </div>
            <div>
              <FieldLabel>Date effective</FieldLabel>
              <Input type="date" value={repayDate} onChange={(e) => setRepayDate(e.target.value)} />
            </div>
            {repayErr && <p className="text-sm text-[#BA1A1A] dark:text-[#FFB4AB]">{repayErr}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setRepayTarget(null)} disabled={busy}>
                Annuler
              </Button>
              <Button type="submit" variant="emerald" disabled={busy}>
                {busy ? 'Enregistrement…' : 'Valider'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(calendarTarget)}
        onClose={() => setCalendarTarget(null)}
        onConfirm={handleCreateCalendar}
        title="Créer un rappel Google Calendar ?"
        description={
          calendarTarget
            ? `Un événement sera ajouté à votre agenda principal le ${formatDateFr(
                calendarTarget.dueAt
              )} à 09:00 (heure de Goma) pour : ${calendarTarget.contactName} (${formatMoney(
                calendarTarget.principalMinor,
                calendarTarget.currency
              )}).`
            : ''
        }
        confirmLabel="Ajouter à l’agenda"
        busy={busy}
      />

      <ConfirmModal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        onConfirm={handleCancel}
        title="Annuler ce dossier ?"
        description="La dette/créance et son éventuelle écriture initiale liée seront marquées comme annulées. Vous pourrez ensuite la supprimer définitivement."
        confirmLabel="Annuler le dossier"
        danger
        busy={busy}
      >
        <div>
          <FieldLabel>Motif</FieldLabel>
          <Input
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Ex. Saisie en double"
            maxLength={240}
          />
        </div>
      </ConfirmModal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteCancelled}
        title="Supprimer définitivement ce dossier annulé ?"
        description={
          deleteTarget
            ? `Le dossier « ${deleteTarget.debt.contactName} »${
                deleteTarget.payments.length > 0
                  ? ` et ses ${deleteTarget.payments.length} remboursement(s) associé(s)`
                  : ''
              } seront supprimés définitivement. Vos portefeuilles réels ne sont pas modifiés.`
            : ''
        }
        confirmLabel="Supprimer définitivement"
        danger
        busy={busy}
      />

      <ConfirmModal
        open={purgeOpen}
        onClose={() => setPurgeOpen(false)}
        onConfirm={handlePurgeCancelled}
        title="Supprimer toutes les dettes annulées ?"
        description={`${cancelledDebts.length} dossier(s) annulé(s) et leurs remboursements associés seront supprimés définitivement. Vos dossiers actifs et vos portefeuilles réels restent intacts.`}
        confirmLabel="Tout supprimer"
        danger
        busy={busy}
      />
    </div>
  );
};
