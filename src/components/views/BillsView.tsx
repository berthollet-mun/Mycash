import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Bell,
  BellOff,
  CalendarClock,
  CheckCircle2,
  Edit3,
  Plus,
  Repeat,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { formatDateFr, todayGomaDateKey } from '../../domain/dates.ts';
import { formatMoney, parseAmountToMinor } from '../../domain/money.ts';
import {
  BillNotificationPrefs,
  ReminderLeadDays,
  computeMonthlyRecurringLoad,
  getBrowserNotificationPermission,
  getDueStatus,
  getFrequencyLabel,
  isBrowserNotificationSupported,
} from '../../domain/recurring.ts';
import {
  Category,
  ExpenseScope,
  RecurringTemplate,
  Wallet,
} from '../../domain/types.ts';
import {
  createRecurringTemplate,
  deleteRecurringTemplate,
  markRecurringPaidAndAdvance,
  updateRecurringTemplate,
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
  recurringTemplates: RecurringTemplate[];
  wallets: Wallet[];
  categories: Category[];
  notifPrefs: BillNotificationPrefs;
  onNotifPrefsChange: (next: BillNotificationPrefs) => void;
  onToast: (msg: string) => void;
}

type BillFilter = 'all' | 'urgent' | 'expense' | 'income' | 'archived';

const STATUS_BADGE_CLASSES = {
  overdue:
    'bg-[#FFDAD6] text-[#93000A] dark:bg-[#93000A]/35 dark:text-[#FFB4AB] border border-[#BA1A1A]/25',
  today:
    'bg-[#FFEFD6] text-[#7B5900] dark:bg-[#8A6400]/35 dark:text-[#FFE9C6] border border-[#C89B3C]/40',
  soon:
    'bg-[#EAF6F1] text-[#1B7A5E] dark:bg-[#002E21]/60 dark:text-[#81D7B6] border border-[#1B7A5E]/30',
  upcoming:
    'bg-[#F5F3F5] text-[#43474D] dark:bg-[#292A2C] dark:text-[#C3C6CE] border border-[#C3C6CE]/50 dark:border-[#43474D]',
} as const;

export const BillsView: React.FC<Props> = ({
  uid,
  recurringTemplates,
  wallets,
  categories,
  notifPrefs,
  onNotifPrefsChange,
  onToast,
}) => {
  const { runWithLoading } = useActionLoading();
  const today = todayGomaDateKey();
  const activeWallets = useMemo(() => wallets.filter((w) => !w.archived), [wallets]);

  const [filter, setFilter] = useState<BillFilter>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<RecurringTemplate | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RecurringTemplate | null>(null);
  const [permState, setPermState] = useState<NotificationPermission | 'unsupported'>(() =>
    getBrowserNotificationPermission()
  );

  // Form fields
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const [amountInput, setAmountInput] = useState('');
  const [walletId, setWalletId] = useState(activeWallets[0]?.id || '');
  const [categoryId, setCategoryId] = useState('');
  const [frequency, setFrequency] = useState<RecurringTemplate['frequency']>('monthly');
  const [nextDate, setNextDate] = useState(today);
  const [scope, setScope] = useState<ExpenseScope>('personal');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selectedWallet =
    activeWallets.find((w) => w.id === walletId) || wallets.find((w) => w.id === walletId) || activeWallets[0];
  const filteredCategories = useMemo(
    () => categories.filter((c) => !c.archived && c.type === kind),
    [categories, kind]
  );

  const monthlyLoad = useMemo(
    () => computeMonthlyRecurringLoad(recurringTemplates),
    [recurringTemplates]
  );

  const enriched = useMemo(() => {
    return recurringTemplates
      .map((tpl) => ({
        tpl,
        due: getDueStatus(tpl.nextDate, today, notifPrefs.leadDays),
      }))
      .sort((a, b) => {
        if (a.tpl.archived !== b.tpl.archived) return a.tpl.archived ? 1 : -1;
        return a.tpl.nextDate.localeCompare(b.tpl.nextDate);
      });
  }, [recurringTemplates, today, notifPrefs.leadDays]);

  const counts = useMemo(() => {
    let overdueOrToday = 0;
    let soon = 0;
    let active = 0;
    let archived = 0;
    for (const item of enriched) {
      if (item.tpl.archived) {
        archived += 1;
        continue;
      }
      active += 1;
      if (item.due.status === 'overdue' || item.due.status === 'today') overdueOrToday += 1;
      else if (item.due.status === 'soon') soon += 1;
    }
    return { overdueOrToday, soon, active, archived };
  }, [enriched]);

  const visibleItems = useMemo(() => {
    return enriched.filter(({ tpl, due }) => {
      if (filter === 'archived') return tpl.archived;
      if (tpl.archived) return false;
      if (filter === 'urgent') return due.isUrgent;
      if (filter === 'expense') return tpl.kind === 'expense';
      if (filter === 'income') return tpl.kind === 'income';
      return true;
    });
  }, [enriched, filter]);

  const openCreateModal = () => {
    setEditing(null);
    setTitle('');
    setKind('expense');
    setAmountInput('');
    const w = activeWallets[0];
    setWalletId(w?.id || '');
    const defaultCat = categories.find((c) => !c.archived && c.type === 'expense');
    setCategoryId(defaultCat?.id || '');
    setFrequency('monthly');
    setNextDate(today);
    setScope('personal');
    setNote('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (tpl: RecurringTemplate) => {
    setEditing(tpl);
    setTitle(tpl.title);
    setKind(tpl.kind);
    const formatted =
      tpl.currency === 'USD'
        ? (tpl.amountMinor / 100).toFixed(2).replace('.', ',')
        : String(tpl.amountMinor);
    setAmountInput(formatted);
    setWalletId(tpl.walletId);
    setCategoryId(tpl.categoryId);
    setFrequency(tpl.frequency);
    setNextDate(tpl.nextDate);
    setScope(tpl.scope);
    setNote(tpl.note);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!title.trim()) {
      setFormError('Indiquez un intitulé (ex. Loyer, Internet, Abonnement).');
      return;
    }
    if (!selectedWallet) {
      setFormError('Créez d’abord un portefeuille actif.');
      return;
    }
    const minor = parseAmountToMinor(amountInput, selectedWallet.currency);
    if (!minor || minor <= 0) {
      setFormError(`Montant invalide (${selectedWallet.currency}).`);
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
      setFormError('Date d’échéance invalide.');
      return;
    }

    setBusy(true);
    try {
      const catId = categoryId || filteredCategories[0]?.id || '';
      if (editing) {
        await runWithLoading('Mise à jour de l’échéance…', () =>
          updateRecurringTemplate(uid, editing.id, {
            title: title.trim(),
            kind,
            amountMinor: minor,
            currency: selectedWallet.currency,
            walletId: selectedWallet.id,
            categoryId: catId,
            frequency,
            nextDate,
            scope,
            note: note.trim(),
          })
        );
        onToast(`Échéance « ${title.trim()} » mise à jour.`);
      } else {
        await runWithLoading('Planification de la facture…', () =>
          createRecurringTemplate(uid, {
            title: title.trim(),
            kind,
            amountMinor: minor,
            currency: selectedWallet.currency,
            walletId: selectedWallet.id,
            categoryId: catId,
            frequency,
            nextDate,
            scope,
            note: note.trim(),
          })
        );
        onToast(`Échéance « ${title.trim()} » planifiée pour le ${formatDateFr(nextDate)}.`);
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.');
    } finally {
      setBusy(false);
    }
  };

  const handleMarkPaid = async (tpl: RecurringTemplate) => {
    try {
      const result = await runWithLoading(`Validation de « ${tpl.title} »…`, () =>
        markRecurringPaidAndAdvance(uid, tpl, today)
      );
      onToast(
        `« ${tpl.title} » enregistré · prochaine échéance : ${formatDateFr(result.nextDate)}.`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur lors de l’enregistrement.');
    }
  };

  const handleToggleArchive = async (tpl: RecurringTemplate) => {
    try {
      await runWithLoading(
        tpl.archived ? 'Réactivation de l’échéance…' : 'Archivage de l’échéance…',
        () => updateRecurringTemplate(uid, tpl.id, { archived: !tpl.archived })
      );
      onToast(tpl.archived ? `« ${tpl.title} » réactivée.` : `« ${tpl.title} » archivée.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur.');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await runWithLoading('Suppression de l’échéance…', () =>
        deleteRecurringTemplate(uid, deleteTarget.id)
      );
      onToast(`« ${deleteTarget.title} » supprimée.`);
      setDeleteTarget(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur lors de la suppression.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleNotifications = async () => {
    if (notifPrefs.enabled) {
      onNotifPrefsChange({ ...notifPrefs, enabled: false });
      onToast('Rappels navigateur désactivés (les alertes intégrées restent actives).');
      return;
    }

    if (!isBrowserNotificationSupported()) {
      setPermState('unsupported');
      onToast('Ce navigateur ne gère pas les notifications système ; les alertes internes restent actives.');
      return;
    }

    try {
      const perm =
        Notification.permission === 'granted'
          ? 'granted'
          : await Notification.requestPermission();
      setPermState(perm);
      if (perm === 'granted') {
        onNotifPrefsChange({ ...notifPrefs, enabled: true });
        onToast('Notifications d’échéance activées.');
      } else {
        onNotifPrefsChange({ ...notifPrefs, enabled: false });
        onToast('Autorisation refusée : les alertes restent visibles dans la cloche de MyCash.');
      }
    } catch {
      onToast('Impossible d’activer les notifications sur ce navigateur.');
    }
  };

  const walletName = (id: string) => wallets.find((w) => w.id === id)?.name || 'Portefeuille';
  const categoryName = (id: string) => categories.find((c) => c.id === id)?.name || '';

  return (
    <div className="space-y-4 sm:space-y-6 w-full max-w-5xl min-w-0">
      {/* KPI summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 mc-stagger min-w-0">
        <Card
          variant={counts.overdueOrToday > 0 ? 'amber' : 'default'}
          className="p-4 sm:p-5 mc-card-pad"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#7B5900] dark:text-[#FFE9C6]">
              À traiter maintenant
            </p>
            <AlertTriangle className="w-4 h-4 text-[#7B5900] dark:text-[#FFE9C6] shrink-0" />
          </div>
          <p className="font-mono text-2xl font-bold tabular-nums mt-2 text-[#0F2942] dark:text-white">
            {counts.overdueOrToday}
          </p>
          <p className="text-[11px] text-[#43474D] dark:text-[#C3C6CE] mt-1">
            En retard ou dues aujourd’hui
          </p>
        </Card>

        <Card className="p-4 sm:p-5 mc-card-pad">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#43474D] dark:text-[#C3C6CE]">
              Échéances proches ({notifPrefs.leadDays} j)
            </p>
            <CalendarClock className="w-4 h-4 text-[#1B7A5E] dark:text-[#81D7B6] shrink-0" />
          </div>
          <p className="font-mono text-2xl font-bold tabular-nums mt-2 text-[#0F2942] dark:text-white">
            {counts.soon}
          </p>
          <p className="text-[11px] text-[#74777E] dark:text-[#8D9198] mt-1">
            {counts.active} factures / revenus actifs
          </p>
        </Card>

        <Card variant="navy" className="p-4 sm:p-5 mc-card-pad mc-hero-shimmer">
          <p className="text-xs font-semibold text-[#D1E4FF]">
            Charges mensuelles estimées
          </p>
          <div className="mt-2 space-y-0.5 font-mono tabular-nums text-white">
            <p className="text-lg font-bold">{formatMoney(monthlyLoad.expenseUSD, 'USD')}</p>
            <p className="text-lg font-bold text-[#81D7B6]">
              {formatMoney(monthlyLoad.expenseCDF, 'CDF')}
            </p>
          </div>
          <p className="text-[11px] text-[#B0C9E8] mt-1">Devises séparées (hors revenus)</p>
        </Card>
      </div>

      {/* Notification preferences bar */}
      <Card className="p-4 sm:p-5 mc-card-pad flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#EAF6F1] dark:bg-[#002E21] text-[#1B7A5E] dark:text-[#81D7B6] flex items-center justify-center shrink-0">
            {notifPrefs.enabled && permState === 'granted' ? (
              <Bell className="w-4 h-4" />
            ) : (
              <BellOff className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-[#0F2942] dark:text-white">
              Notifications d’échéance à venir
            </p>
            <p className="text-xs text-[#43474D] dark:text-[#C3C6CE] mt-0.5">
              {permState === 'unsupported'
                ? 'Alertes intégrées dans la cloche actives (notifications système non supportées ici).'
                : notifPrefs.enabled && permState === 'granted'
                ? `Rappel actif ${notifPrefs.leadDays} jour(s) avant chaque échéance.`
                : 'Recevez un rappel automatique avant la date limite de vos factures.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Select
            aria-label="Délai de rappel"
            value={String(notifPrefs.leadDays)}
            onChange={(e) =>
              onNotifPrefsChange({
                ...notifPrefs,
                leadDays: Number(e.target.value) as ReminderLeadDays,
              })
            }
            className="w-36"
          >
            <option value="1">1 j avant</option>
            <option value="3">3 j avant</option>
            <option value="7">7 j avant</option>
          </Select>

          <Button
            variant={notifPrefs.enabled && permState === 'granted' ? 'secondary' : 'emerald'}
            size="sm"
            onClick={handleToggleNotifications}
          >
            {notifPrefs.enabled && permState === 'granted' ? (
              <>
                <BellOff className="w-4 h-4" /> Couper
              </>
            ) : (
              <>
                <Bell className="w-4 h-4" /> Activer
              </>
            )}
          </Button>
        </div>
      </Card>

      {/* Toolbar: filters + add button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 min-w-0">
          {(
            [
              { id: 'all', label: `Actives (${counts.active})` },
              { id: 'urgent', label: `À venir (${counts.overdueOrToday + counts.soon})` },
              { id: 'expense', label: 'Factures' },
              { id: 'income', label: 'Revenus' },
              { id: 'archived', label: `Archivées (${counts.archived})` },
            ] as Array<{ id: BillFilter; label: string }>
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer mc-press ${
                  active
                    ? 'bg-[#0F2942] text-white dark:bg-[#B0C9E8] dark:text-[#19324B]'
                    : 'bg-white dark:bg-[#1B1C1E] border border-[#C3C6CE]/70 dark:border-[#43474D] text-[#43474D] dark:text-[#C3C6CE]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <Button variant="emerald" size="sm" onClick={openCreateModal} className="w-full sm:w-auto shrink-0">
          <Plus className="w-4 h-4" />
          Planifier une facture
        </Button>
      </div>

      {/* Scheduled bills list */}
      {visibleItems.length === 0 ? (
        <Card className="p-6">
          <EmptyState
            icon={<Repeat className="w-5 h-5" />}
            title={
              filter === 'archived'
                ? 'Aucune échéance archivée'
                : filter === 'urgent'
                ? 'Aucune échéance urgente'
                : 'Aucune facture récurrente planifiée'
            }
            description={
              filter === 'urgent'
                ? 'Toutes vos factures à venir sont à jour. Bravo !'
                : 'Ajoutez votre loyer, abonnement internet, salaire ou factures régulières pour être alerté avant l’échéance.'
            }
            actionLabel={filter === 'archived' ? undefined : 'Planifier une facture'}
            onAction={filter === 'archived' ? undefined : openCreateModal}
          />
        </Card>
      ) : (
        <div className="space-y-3 mc-list-stagger">
          {visibleItems.map(({ tpl, due }) => {
            const cat = categoryName(tpl.categoryId);
            return (
              <Card
                key={tpl.id}
                className="p-4 sm:p-5 mc-card-pad mc-card-interactive min-w-0"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <h3 className="text-sm sm:text-base font-bold text-[#0F2942] dark:text-white truncate">
                        {tpl.title}
                      </h3>
                      {!tpl.archived && (
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${
                            STATUS_BADGE_CLASSES[due.status]
                          }`}
                        >
                          {due.label}
                        </span>
                      )}
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#F5F3F5] dark:bg-[#292A2C] text-[#43474D] dark:text-[#C3C6CE] whitespace-nowrap">
                        {getFrequencyLabel(tpl.frequency)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#74777E] dark:text-[#8D9198]">
                      <span>Prochaine : {formatDateFr(tpl.nextDate)}</span>
                      <span>· {walletName(tpl.walletId)}</span>
                      {cat && <span>· {cat}</span>}
                      <span>· {tpl.scope === 'business' ? 'Pro' : 'Personnel'}</span>
                    </div>
                    {tpl.note && (
                      <p className="text-xs text-[#43474D] dark:text-[#C3C6CE] break-words">
                        {tpl.note}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col sm:items-end gap-2.5 shrink-0">
                    <p
                      className={`font-mono text-base sm:text-lg font-bold tabular-nums ${
                        tpl.kind === 'income'
                          ? 'text-[#1B7A5E] dark:text-[#81D7B6]'
                          : 'text-[#BA1A1A] dark:text-[#FFB4AB]'
                      }`}
                    >
                      {tpl.kind === 'income' ? '+' : '−'}
                      {formatMoney(tpl.amountMinor, tpl.currency)}
                    </p>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {!tpl.archived && (
                        <Button
                          variant="emerald"
                          size="sm"
                          onClick={() => handleMarkPaid(tpl)}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {tpl.kind === 'income' ? 'Encaisser' : 'Payer'}
                        </Button>
                      )}
                      <Button
                        variant="secondary"
                        size="sm"
                        aria-label={`Modifier ${tpl.title}`}
                        onClick={() => openEditModal(tpl)}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        aria-label={tpl.archived ? `Réactiver ${tpl.title}` : `Archiver ${tpl.title}`}
                        onClick={() => handleToggleArchive(tpl)}
                      >
                        {tpl.archived ? (
                          <RotateCcw className="w-3.5 h-3.5" />
                        ) : (
                          <Archive className="w-3.5 h-3.5" />
                        )}
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        aria-label={`Supprimer ${tpl.title}`}
                        onClick={() => setDeleteTarget(tpl)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Modifier l’échéance' : 'Planifier une facture récurrente'}
      >
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <FieldLabel>Intitulé</FieldLabel>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex. Loyer, Internet, Électricité, Salaire"
              maxLength={80}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <FieldLabel>Type</FieldLabel>
              <Select
                value={kind}
                onChange={(e) => {
                  const nextKind = e.target.value as 'expense' | 'income';
                  setKind(nextKind);
                  const first = categories.find((c) => !c.archived && c.type === nextKind);
                  setCategoryId(first?.id || '');
                }}
              >
                <option value="expense">Facture / Dépense</option>
                <option value="income">Revenu récurrent</option>
              </Select>
            </div>
            <div>
              <FieldLabel>Fréquence</FieldLabel>
              <Select
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as RecurringTemplate['frequency'])}
              >
                <option value="monthly">Mensuelle</option>
                <option value="weekly">Hebdomadaire</option>
                <option value="daily">Quotidienne</option>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <FieldLabel>Portefeuille</FieldLabel>
              <Select value={walletId} onChange={(e) => setWalletId(e.target.value)} required>
                {activeWallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.currency})
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <FieldLabel>Montant ({selectedWallet?.currency || 'USD'})</FieldLabel>
              <Input
                inputMode="decimal"
                className="tabular-nums"
                placeholder={selectedWallet?.currency === 'CDF' ? 'Ex. 25000' : 'Ex. 50,00'}
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <FieldLabel>Prochaine échéance</FieldLabel>
              <Input
                type="date"
                value={nextDate}
                onChange={(e) => setNextDate(e.target.value)}
                required
              />
            </div>
            <div>
              <FieldLabel>Catégorie</FieldLabel>
              <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">Aucune</option>
                {filteredCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <FieldLabel>Portée</FieldLabel>
              <Select value={scope} onChange={(e) => setScope(e.target.value as ExpenseScope)}>
                <option value="personal">Personnel</option>
                <option value="business">Activité / Pro</option>
              </Select>
            </div>
            <div>
              <FieldLabel>Note (optionnel)</FieldLabel>
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Réf. contrat ou rappel"
                maxLength={500}
              />
            </div>
          </div>

          {formError && (
            <p className="text-xs font-medium text-[#BA1A1A] dark:text-[#FFB4AB]">{formError}</p>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setModalOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" variant="emerald" size="sm" disabled={busy}>
              {busy ? 'Enregistrement…' : editing ? 'Mettre à jour' : 'Planifier'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Supprimer cette échéance ?"
        description={
          deleteTarget
            ? `« ${deleteTarget.title} » sera retirée du calendrier. Les opérations déjà enregistrées resteront intactes.`
            : ''
        }
        confirmLabel="Supprimer"
        danger
        busy={busy}
      />
    </div>
  );
};
