import React, { useMemo, useState } from 'react';
import { Edit3, Plus, Target, Trash2, PiggyBank } from 'lucide-react';
import { formatDateFr, todayGomaDateKey } from '../../domain/dates.ts';
import { computeBudgetSummaries, computeGoalSummaries } from '../../domain/ledger.ts';
import { formatMoney, minorToInputString, parseAmountToMinor } from '../../domain/money.ts';
import {
  Budget,
  Category,
  CurrencyCode,
  GoalContribution,
  SavingsGoal,
  Transaction,
  Wallet,
} from '../../domain/types.ts';
import {
  addGoalContribution,
  createBudget,
  createSavingsGoal,
  deleteBudget,
  deleteSavingsGoal,
  updateBudget,
  updateSavingsGoal,
} from '../../services/db.ts';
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
  budgets: Budget[];
  goals: SavingsGoal[];
  goalContributions: GoalContribution[];
  transactions: Transaction[];
  categories: Category[];
  wallets: Wallet[];
  onToast: (msg: string) => void;
}

export const BudgetsView: React.FC<Props> = ({
  uid,
  budgets,
  goals,
  goalContributions,
  transactions,
  categories,
  wallets,
  onToast,
}) => {
  const { runWithLoading } = useActionLoading();
  const [budgetModal, setBudgetModal] = useState(false);
  const [editingBudget, setEditingBudget] = useState<Budget | null>(null);
  const [goalModal, setGoalModal] = useState(false);
  const [editingGoal, setEditingGoal] = useState<SavingsGoal | null>(null);
  const [contribGoal, setContribGoal] = useState<SavingsGoal | null>(null);
  const [deleteBudgetTarget, setDeleteBudgetTarget] = useState<Budget | null>(null);
  const [deleteGoalTarget, setDeleteGoalTarget] = useState<SavingsGoal | null>(null);

  // Budget form
  const [bName, setBName] = useState('');
  const [bCur, setBCur] = useState<CurrencyCode>('USD');
  const [bCatId, setBCatId] = useState('');
  const [bPeriod, setBPeriod] = useState<'day' | 'week' | 'month' | 'year'>('month');
  const [bLimit, setBLimit] = useState('');
  const [bWarn, setBWarn] = useState('80');
  const [bCrit, setBCrit] = useState('100');

  // Goal form
  const [gName, setGName] = useState('');
  const [gCur, setGCur] = useState<CurrencyCode>('USD');
  const [gTarget, setGTarget] = useState('');
  const [gDeadline, setGDeadline] = useState('');
  const [gWalletId, setGWalletId] = useState('');

  // Contribution form
  const [cAmount, setCAmount] = useState('');
  const [cFromWalletId, setCFromWalletId] = useState('');
  const [cDate, setCDate] = useState(todayGomaDateKey());

  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const budgetSummaries = useMemo(
    () => computeBudgetSummaries(budgets, transactions),
    [budgets, transactions]
  );
  const goalSummaries = useMemo(
    () => computeGoalSummaries(goals, goalContributions),
    [goals, goalContributions]
  );
  const cMap = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);
  const expenseCats = categories.filter((c) => !c.archived && c.type === 'expense');
  const activeWallets = wallets.filter((w) => !w.archived);

  const openCreateBudget = () => {
    setEditingBudget(null);
    setBName('');
    setBCur('USD');
    setBCatId('');
    setBPeriod('month');
    setBLimit('');
    setBWarn('80');
    setBCrit('100');
    setErr(null);
    setBudgetModal(true);
  };

  const openEditBudget = (budget: Budget) => {
    setEditingBudget(budget);
    setBName(budget.name);
    setBCur(budget.currency);
    setBCatId(budget.categoryId);
    setBPeriod(budget.period);
    setBLimit(minorToInputString(budget.limitMinor, budget.currency));
    setBWarn(String(budget.warningThresholdPct));
    setBCrit(String(budget.criticalThresholdPct));
    setErr(null);
    setBudgetModal(true);
  };

  const openCreateGoal = () => {
    setEditingGoal(null);
    setGName('');
    setGCur('USD');
    setGTarget('');
    setGDeadline('');
    setGWalletId('');
    setErr(null);
    setGoalModal(true);
  };

  const openEditGoal = (goal: SavingsGoal) => {
    setEditingGoal(goal);
    setGName(goal.name);
    setGCur(goal.currency);
    setGTarget(minorToInputString(goal.targetMinor, goal.currency));
    setGDeadline(goal.deadline);
    setGWalletId(goal.walletId);
    setErr(null);
    setGoalModal(true);
  };

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    const currency = editingBudget ? editingBudget.currency : bCur;
    const limitMinor = parseAmountToMinor(bLimit, currency);
    if (!limitMinor) {
      setErr('Plafond invalide.');
      return;
    }
    const warning = Math.min(99, Math.max(10, Number(bWarn) || 80));
    const critical = Math.min(200, Math.max(50, Number(bCrit) || 100));
    setBusy(true);
    try {
      if (editingBudget) {
        await runWithLoading('Mise à jour du budget…', () =>
          updateBudget(uid, editingBudget.id, {
            name: bName.trim(),
            categoryId: bCatId,
            period: bPeriod,
            limitMinor,
            warningThresholdPct: warning,
            criticalThresholdPct: critical,
          })
        );
        onToast('Budget mis à jour.');
      } else {
        await runWithLoading('Création du budget…', () =>
          createBudget(uid, {
            name: bName.trim(),
            currency,
            categoryId: bCatId,
            period: bPeriod,
            limitMinor,
            warningThresholdPct: warning,
            criticalThresholdPct: critical,
          })
        );
        onToast('Budget créé.');
      }
      setBudgetModal(false);
      setEditingBudget(null);
      setBName('');
      setBLimit('');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Erreur.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    const currency = editingGoal ? editingGoal.currency : gCur;
    const targetMinor = parseAmountToMinor(gTarget, currency);
    if (!targetMinor) {
      setErr('Montant cible invalide.');
      return;
    }
    setBusy(true);
    try {
      if (editingGoal) {
        await runWithLoading('Mise à jour de l’objectif…', () =>
          updateSavingsGoal(uid, editingGoal.id, {
            name: gName.trim(),
            targetMinor,
            deadline: gDeadline,
            walletId: gWalletId,
          })
        );
        onToast('Objectif d’épargne mis à jour.');
      } else {
        await runWithLoading('Création de l’objectif d’épargne…', () =>
          createSavingsGoal(uid, {
            name: gName.trim(),
            currency,
            targetMinor,
            deadline: gDeadline,
            walletId: gWalletId,
          })
        );
        onToast('Objectif d’épargne créé.');
      }
      setGoalModal(false);
      setEditingGoal(null);
      setGName('');
      setGTarget('');
      setGDeadline('');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Erreur.');
    } finally {
      setBusy(false);
    }
  };

  const handleContribute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contribGoal) return;
    setErr(null);
    const amountMinor = parseAmountToMinor(cAmount, contribGoal.currency);
    if (!amountMinor) {
      setErr('Montant invalide.');
      return;
    }
    setBusy(true);
    try {
      await runWithLoading('Enregistrement de la contribution…', () =>
        addGoalContribution(uid, {
          goal: contribGoal,
          amountMinor,
          fromWalletId: cFromWalletId,
          date: cDate,
        })
      );
      setContribGoal(null);
      setCAmount('');
      onToast('Contribution d’épargne ajoutée (non comptée en dépense).');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Erreur.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteBudget = async () => {
    if (!deleteBudgetTarget) return;
    setBusy(true);
    try {
      await runWithLoading('Suppression du budget…', () =>
        deleteBudget(uid, deleteBudgetTarget.id)
      );
      setDeleteBudgetTarget(null);
      onToast('Budget supprimé.');
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Erreur.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteGoal = async () => {
    if (!deleteGoalTarget) return;
    setBusy(true);
    try {
      await runWithLoading('Suppression de l’objectif…', () =>
        deleteSavingsGoal(uid, deleteGoalTarget.id)
      );
      setDeleteGoalTarget(null);
      onToast('Objectif supprimé.');
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Erreur.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 sm:space-y-8 w-full min-w-0 max-w-full">
      {/* Budgets section */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#0F2942] dark:text-white">Budgets</h2>
            <p className="text-xs text-[#43474D] dark:text-[#C3C6CE]">
              Alertes configurables à 80 % et 100 % · comparaison avec la période précédente.
            </p>
          </div>
          <Button variant="emerald" size="sm" onClick={openCreateBudget}>
            <Plus className="w-4 h-4" />
            Nouveau budget
          </Button>
        </div>

        {budgetSummaries.length === 0 ? (
          <Card>
            <EmptyState
              title="Aucun budget défini"
              description="Fixez des plafonds par devise et catégorie pour suivre vos dépenses en temps réel."
              actionLabel="Créer un budget"
              onAction={openCreateBudget}
              icon={<Target className="w-5 h-5" />}
            />
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4 mc-stagger min-w-0">
            {budgetSummaries.map((s) => {
              const barColor =
                s.alertLevel === 'critical'
                  ? 'bg-[#BA1A1A] dark:bg-[#FFB4AB]'
                  : s.alertLevel === 'warning'
                  ? 'bg-[#C89B3C] dark:bg-[#F0BF5C]'
                  : 'bg-[#1B7A5E] dark:bg-[#81D7B6]';
              const statusText =
                s.alertLevel === 'critical'
                  ? 'Dépassé / critique'
                  : s.alertLevel === 'warning'
                  ? 'Seuil d’alerte atteint'
                  : 'Sous contrôle';
              return (
                <Card key={s.budget.id} className="p-4 sm:p-5 mc-card-pad space-y-3 min-w-0">
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="min-w-0 flex-1">
                      <h3 className="text-base font-bold text-[#0F2942] dark:text-white truncate">
                        {s.budget.name}
                      </h3>
                      <p className="text-xs text-[#74777E] dark:text-[#8D9198]">
                        {s.budget.categoryId ? cMap.get(s.budget.categoryId) : 'Toutes catégories'} ·{' '}
                        {s.budget.currency} · {statusText}
                      </p>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditBudget(s.budget)}
                        title="Modifier"
                        aria-label="Modifier ce budget"
                        className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-[#74777E] hover:text-[#0F2942] dark:hover:text-white cursor-pointer"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteBudgetTarget(s.budget)}
                        title="Supprimer"
                        aria-label="Supprimer ce budget"
                        className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-[#74777E] hover:text-[#BA1A1A] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="h-2.5 w-full rounded-full bg-[#EFEDF0] dark:bg-[#292A2C] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-700 ease-out ${barColor}`}
                      style={{ width: `${Math.min(100, s.percentUsed)}%` }}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                    <span>
                      Consommé :{' '}
                      <strong className="font-mono">
                        {formatMoney(s.consumedMinor, s.budget.currency)}
                      </strong>{' '}
                      ({s.percentUsed} %)
                    </span>
                    <span className="text-[#43474D] dark:text-[#C3C6CE]">
                      Restant :{' '}
                      <strong className="font-mono">
                        {formatMoney(s.remainingMinor, s.budget.currency)}
                      </strong>
                    </span>
                  </div>
                  <p className="text-[11px] text-[#74777E] dark:text-[#8D9198] tabular-nums">
                    Période précédente : {formatMoney(s.previousConsumedMinor, s.budget.currency)}
                    {s.deltaPercent !== null ? ` (${s.deltaPercent > 0 ? '+' : ''}${s.deltaPercent} %)` : ''}
                  </p>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* Savings goals section */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#0F2942] dark:text-white">
              Objectifs d’épargne
            </h2>
            <p className="text-xs text-[#43474D] dark:text-[#C3C6CE]">
              Les contributions d’épargne ne sont jamais comptées comme des dépenses.
            </p>
          </div>
          <Button variant="primary" size="sm" onClick={openCreateGoal}>
            <Plus className="w-4 h-4" />
            Nouvel objectif
          </Button>
        </div>

        {goalSummaries.length === 0 ? (
          <Card>
            <EmptyState
              title="Aucun objectif d’épargne"
              description="Créez un objectif chiffré (fonds d’urgence, matériel, formation) et suivez votre progression."
              actionLabel="Créer un objectif"
              onAction={openCreateGoal}
              icon={<PiggyBank className="w-5 h-5" />}
            />
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4 mc-stagger min-w-0">
            {goalSummaries.map((g) => (
              <Card key={g.goal.id} className="p-4 sm:p-5 mc-card-pad space-y-3 min-w-0">
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <div className="min-w-0 flex-1">
                    <h3 className="text-base font-bold text-[#0F2942] dark:text-white truncate">
                      {g.goal.name}
                    </h3>
                    <p className="text-xs text-[#74777E] dark:text-[#8D9198]">
                      Cible {formatMoney(g.goal.targetMinor, g.goal.currency)}
                      {g.goal.deadline ? ` · Avant le ${formatDateFr(g.goal.deadline)}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditGoal(g.goal)}
                      title="Modifier"
                      aria-label="Modifier cet objectif"
                      className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-[#74777E] hover:text-[#0F2942] dark:hover:text-white cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteGoalTarget(g.goal)}
                      title="Supprimer"
                      aria-label="Supprimer cet objectif"
                      className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-[#74777E] hover:text-[#BA1A1A] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="h-2.5 w-full rounded-full bg-[#EFEDF0] dark:bg-[#292A2C] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#1B7A5E] dark:bg-[#81D7B6] transition-all duration-700 ease-out"
                    style={{ width: `${g.percentComplete}%` }}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                  <span>
                    Épargné :{' '}
                    <strong className="font-mono">
                      {formatMoney(g.contributedMinor, g.goal.currency)}
                    </strong>{' '}
                    ({g.percentComplete} %)
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setContribGoal(g.goal);
                      setCAmount('');
                      setCFromWalletId('');
                    }}
                  >
                    Contribuer
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      <Modal
        open={budgetModal}
        onClose={() => {
          setBudgetModal(false);
          setEditingBudget(null);
        }}
        title={editingBudget ? 'Modifier le budget' : 'Nouveau budget'}
        subtitle={
          editingBudget
            ? `Devise verrouillée (${editingBudget.currency}) pour préserver le suivi historique.`
            : undefined
        }
        maxWidthClass="max-w-md"
        dismissDisabled={busy}
      >
        <form onSubmit={handleSaveBudget} className="space-y-4">
          <div>
            <FieldLabel>Nom</FieldLabel>
            <Input value={bName} onChange={(e) => setBName(e.target.value)} placeholder="Ex. Alimentation mensuelle" required maxLength={80} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel>Devise</FieldLabel>
              <Select
                value={editingBudget ? editingBudget.currency : bCur}
                onChange={(e) => setBCur(e.target.value as CurrencyCode)}
                disabled={Boolean(editingBudget)}
              >
                <option value="USD">USD</option>
                <option value="CDF">CDF</option>
              </Select>
            </div>
            <div>
              <FieldLabel>Période</FieldLabel>
              <Select value={bPeriod} onChange={(e) => setBPeriod(e.target.value as 'day' | 'week' | 'month' | 'year')}>
                <option value="day">Jour</option>
                <option value="week">Semaine (lun–dim)</option>
                <option value="month">Mois</option>
                <option value="year">Année (jan–déc)</option>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel>Plafond ({editingBudget ? editingBudget.currency : bCur})</FieldLabel>
              <Input inputMode="decimal" className="tabular-nums" value={bLimit} onChange={(e) => setBLimit(e.target.value)} required />
            </div>
            <div>
              <FieldLabel>Catégorie</FieldLabel>
              <Select value={bCatId} onChange={(e) => setBCatId(e.target.value)}>
                <option value="">Toutes dépenses</option>
                {expenseCats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel>Alerte (%)</FieldLabel>
              <Input type="number" min={10} max={99} value={bWarn} onChange={(e) => setBWarn(e.target.value)} />
            </div>
            <div>
              <FieldLabel>Critique (%)</FieldLabel>
              <Input type="number" min={50} max={200} value={bCrit} onChange={(e) => setBCrit(e.target.value)} />
            </div>
          </div>
          {err && <p className="text-sm text-[#BA1A1A] dark:text-[#FFB4AB]">{err}</p>}
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setBudgetModal(false);
                setEditingBudget(null);
              }}
              disabled={busy}
            >
              Annuler
            </Button>
            <Button type="submit" variant="emerald" disabled={busy}>
              {editingBudget ? 'Enregistrer' : 'Créer'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={goalModal}
        onClose={() => {
          setGoalModal(false);
          setEditingGoal(null);
        }}
        title={editingGoal ? 'Modifier l’objectif d’épargne' : 'Nouvel objectif d’épargne'}
        subtitle={
          editingGoal
            ? `Devise verrouillée (${editingGoal.currency}) pour préserver vos contributions.`
            : undefined
        }
        maxWidthClass="max-w-md"
        dismissDisabled={busy}
      >
        <form onSubmit={handleSaveGoal} className="space-y-4">
          <div>
            <FieldLabel>Nom de l’objectif</FieldLabel>
            <Input value={gName} onChange={(e) => setGName(e.target.value)} placeholder="Ex. Fonds d’urgence" required maxLength={80} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel>Devise</FieldLabel>
              <Select
                value={editingGoal ? editingGoal.currency : gCur}
                onChange={(e) => setGCur(e.target.value as CurrencyCode)}
                disabled={Boolean(editingGoal)}
              >
                <option value="USD">USD</option>
                <option value="CDF">CDF</option>
              </Select>
            </div>
            <div>
              <FieldLabel>Cible ({editingGoal ? editingGoal.currency : gCur})</FieldLabel>
              <Input inputMode="decimal" className="tabular-nums" value={gTarget} onChange={(e) => setGTarget(e.target.value)} required />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel>Échéance (facultatif)</FieldLabel>
              <Input type="date" value={gDeadline} onChange={(e) => setGDeadline(e.target.value)} />
            </div>
            <div>
              <FieldLabel>Portefeuille épargne</FieldLabel>
              <Select value={gWalletId} onChange={(e) => setGWalletId(e.target.value)}>
                <option value="">Aucun lié</option>
                {activeWallets
                  .filter((w) => w.currency === (editingGoal ? editingGoal.currency : gCur))
                  .map((w) => (
                    <option key={w.id} value={w.id}>{w.name}</option>
                  ))}
              </Select>
            </div>
          </div>
          {err && <p className="text-sm text-[#BA1A1A] dark:text-[#FFB4AB]">{err}</p>}
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setGoalModal(false);
                setEditingGoal(null);
              }}
              disabled={busy}
            >
              Annuler
            </Button>
            <Button type="submit" variant="emerald" disabled={busy}>
              {editingGoal ? 'Enregistrer' : 'Créer'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(contribGoal)} onClose={() => setContribGoal(null)} title="Ajouter une contribution" maxWidthClass="max-w-md" dismissDisabled={busy}>
        {contribGoal && (
          <form onSubmit={handleContribute} className="space-y-4">
            <p className="text-xs text-[#43474D] dark:text-[#C3C6CE]">
              Objectif : <strong>{contribGoal.name}</strong> ({contribGoal.currency})
            </p>
            <div>
              <FieldLabel>Montant ({contribGoal.currency})</FieldLabel>
              <Input inputMode="decimal" className="tabular-nums" value={cAmount} onChange={(e) => setCAmount(e.target.value)} required />
            </div>
            <div>
              <FieldLabel>Prélever depuis (facultatif)</FieldLabel>
              <Select value={cFromWalletId} onChange={(e) => setCFromWalletId(e.target.value)}>
                <option value="">Déjà mis de côté (aucun débit)</option>
                {activeWallets
                  .filter((w) => w.currency === contribGoal.currency && w.id !== contribGoal.walletId)
                  .map((w) => (
                    <option key={w.id} value={w.id}>{w.name}</option>
                  ))}
              </Select>
            </div>
            <div>
              <FieldLabel>Date</FieldLabel>
              <Input type="date" value={cDate} onChange={(e) => setCDate(e.target.value)} />
            </div>
            {err && <p className="text-sm text-[#BA1A1A] dark:text-[#FFB4AB]">{err}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setContribGoal(null)}>Annuler</Button>
              <Button type="submit" variant="emerald" disabled={busy}>Ajouter</Button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(deleteBudgetTarget)}
        onClose={() => setDeleteBudgetTarget(null)}
        onConfirm={handleConfirmDeleteBudget}
        title="Supprimer ce budget ?"
        description={
          deleteBudgetTarget
            ? `Le budget « ${deleteBudgetTarget.name} » sera supprimé définitivement. Vos opérations enregistrées restent intactes.`
            : ''
        }
        confirmLabel="Supprimer"
        danger
        busy={busy}
      />

      <ConfirmModal
        open={Boolean(deleteGoalTarget)}
        onClose={() => setDeleteGoalTarget(null)}
        onConfirm={handleConfirmDeleteGoal}
        title="Supprimer cet objectif d’épargne ?"
        description={
          deleteGoalTarget
            ? `L’objectif « ${deleteGoalTarget.name} » sera supprimé. Les transferts déjà réalisés vers vos portefeuilles restent conservés.`
            : ''
        }
        confirmLabel="Supprimer"
        danger
        busy={busy}
      />
    </div>
  );
};
