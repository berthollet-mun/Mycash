import React, { useState } from 'react';
import { Download, LogOut, Plus, Trash2, Upload, Shield, HelpCircle } from 'lucide-react';
import { formatDateFr, todayGomaDateKey } from '../../domain/dates.ts';
import { formatMoney, formatRateScaled, parseAmountToMinor, parseRateToScaled } from '../../domain/money.ts';
import {
  Category,
  CategoryType,
  CurrencyCode,
  DisplayCurrencyMode,
  ExchangeRate,
  OverdraftPolicy,
  RecurringTemplate,
  ThemePreference,
  UserProfile,
  UserSettings,
  Wallet,
} from '../../domain/types.ts';
import { safeBackupSchema } from '../../domain/validation.ts';
import {
  addExchangeRate,
  createCategory,
  createRecurringTemplate,
  deleteRecurringTemplate,
  exportFullBackupJson,
  previewAndRestoreBackup,
  updateProfile,
  updateSettings,
} from '../../services/db.ts';
import { AppLockConfig } from '../../services/appLock.ts';
import { useActionLoading } from '../ActionLoadingProvider.tsx';
import { SecurityLockCard } from '../settings/SecurityLockCard.tsx';
import {
  Button,
  Card,
  ConfirmModal,
  FieldLabel,
  Input,
  PWAInstallButton,
  Select,
} from '../ui/Primitives.tsx';

interface Props {
  uid: string;
  userEmail: string;
  profile: UserProfile | null;
  settings: UserSettings | null;
  wallets: Wallet[];
  categories: Category[];
  exchangeRates: ExchangeRate[];
  recurringTemplates: RecurringTemplate[];
  theme: ThemePreference;
  pendingCount: number;
  appLockConfig: AppLockConfig | null;
  onAppLockChange: (next: AppLockConfig | null) => void;
  onLockNow: () => void;
  onThemeChange: (t: ThemePreference) => void;
  onSignOut: (purgeCache: boolean) => Promise<void>;
  onToast: (msg: string) => void;
}

export const SettingsView: React.FC<Props> = ({
  uid,
  userEmail,
  profile,
  settings,
  wallets,
  categories,
  exchangeRates,
  recurringTemplates,
  theme,
  pendingCount,
  appLockConfig,
  onAppLockChange,
  onLockNow,
  onThemeChange,
  onSignOut,
  onToast,
}) => {
  const { runWithLoading } = useActionLoading();
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [rateInput, setRateInput] = useState('');
  const [rateSource, setRateSource] = useState('Marché Goma');
  const [rateDate, setRateDate] = useState(todayGomaDateKey());

  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<CategoryType>('expense');

  const [recTitle, setRecTitle] = useState('');
  const [recAmount, setRecAmount] = useState('');
  const [recCur, setRecCur] = useState<CurrencyCode>('USD');
  const [recWalletId, setRecWalletId] = useState(wallets[0]?.id || '');

  const [restorePreview, setRestorePreview] = useState<{
    raw: Record<string, unknown>;
    toImportCount: number;
    skippedExistingCount: number;
  } | null>(null);

  const [signOutOpen, setSignOutOpen] = useState(false);
  const [purgeOnSignOut, setPurgeOnSignOut] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleSaveName = async () => {
    if (!displayName.trim()) return;
    await runWithLoading('Mise à jour du profil…', () =>
      updateProfile(uid, { displayName: displayName.trim().slice(0, 80) })
    );
    onToast('Profil mis à jour.');
  };

  const handleAddRate = async (e: React.FormEvent) => {
    e.preventDefault();
    const scaled = parseRateToScaled(rateInput);
    if (!scaled) {
      onToast('Taux invalide (ex. 2850 ou 2850,5).');
      return;
    }
    await runWithLoading('Enregistrement du taux de change…', () =>
      addExchangeRate(uid, {
        rateScaled: scaled,
        source: rateSource.trim() || 'Manuel',
        effectiveDate: rateDate,
      })
    );
    setRateInput('');
    onToast('Nouveau taux historisé.');
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    await runWithLoading('Création de la catégorie…', () =>
      createCategory(uid, {
        name: catName.trim(),
        type: catType,
        icon: 'Tag',
        color: catType === 'income' ? '#1B7A5E' : '#0F2942',
      })
    );
    setCatName('');
    onToast('Catégorie ajoutée.');
  };

  const handleAddRecurring = async (e: React.FormEvent) => {
    e.preventDefault();
    const w = wallets.find((x) => x.id === recWalletId) || wallets[0];
    if (!w || !recTitle.trim()) return;
    const minor = parseAmountToMinor(recAmount, w.currency);
    if (!minor) {
      onToast(`Montant invalide (${w.currency}).`);
      return;
    }
    await runWithLoading('Création du modèle récurrent…', () =>
      createRecurringTemplate(uid, {
        title: recTitle.trim(),
        kind: 'expense',
        amountMinor: minor,
        currency: w.currency,
        walletId: w.id,
        categoryId: categories.find((c) => c.type === 'expense')?.id || '',
        frequency: 'monthly',
        nextDate: todayGomaDateKey(),
        scope: 'personal',
        note: '',
      })
    );
    setRecTitle('');
    setRecAmount('');
    onToast('Modèle récurrent créé.');
  };

  const handleDeleteRecurring = async (id: string) => {
    await runWithLoading('Suppression du modèle…', () => deleteRecurringTemplate(uid, id));
    onToast('Modèle récurrent supprimé.');
  };

  const handleExportBackup = async () => {
    const json = await runWithLoading('Préparation de la sauvegarde JSON…', () =>
      exportFullBackupJson(uid)
    );
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mycash-sauvegarde-${todayGomaDateKey()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onToast('Sauvegarde JSON exportée.');
  };

  const handleRestoreFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const { parsed, preview } = await runWithLoading('Analyse de la sauvegarde…', async () => {
        const text = await file.text();
        const data = JSON.parse(text);
        const checked = safeBackupSchema.safeParse(data);
        if (!checked.success) {
          throw new Error('Fichier de sauvegarde MyCash invalide.');
        }
        const prev = await previewAndRestoreBackup(uid, data, true);
        return { parsed: data, preview: prev };
      });
      setRestorePreview({ raw: parsed, ...preview });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Impossible de lire ce fichier JSON.');
    }
  };

  const confirmRestore = async () => {
    if (!restorePreview) return;
    setBusy(true);
    try {
      await runWithLoading('Restauration des données en cours…', () =>
        previewAndRestoreBackup(uid, restorePreview.raw, false)
      );
      onToast(`${restorePreview.toImportCount} élément(s) restauré(s) sans doublon.`);
      setRestorePreview(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur restauration.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6 w-full max-w-4xl min-w-0">
      {/* Profile & Preferences */}
      <Card className="p-4 sm:p-5 mc-card-pad space-y-4">
        <h2 className="text-base font-bold text-[#0F2942] dark:text-white">
          Profil et préférences
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 min-w-0">
          <div className="min-w-0">
            <FieldLabel>Prénom / pseudonyme</FieldLabel>
            <div className="flex flex-col sm:flex-row gap-2">
              <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={80} className="min-w-0" />
              <Button variant="primary" size="sm" onClick={handleSaveName} className="w-full sm:w-auto">
                Sauver
              </Button>
            </div>
            <p className="text-xs text-[#74777E] mt-1 break-all">Compte : {userEmail}</p>
          </div>
          <div>
            <FieldLabel>Thème d’affichage</FieldLabel>
            <Select
              value={theme}
              onChange={(e) => {
                const next = e.target.value as ThemePreference;
                onThemeChange(next);
                updateSettings(uid, { theme: next }).catch(() => undefined);
              }}
            >
              <option value="system">Système</option>
              <option value="light">Clair</option>
              <option value="dark">Sombre</option>
            </Select>
          </div>
          <div>
            <FieldLabel>Affichage des devises</FieldLabel>
            <Select
              value={settings?.displayCurrencyMode || 'separate'}
              onChange={(e) => {
                const next = e.target.value as DisplayCurrencyMode;
                runWithLoading('Mise à jour des préférences…', () =>
                  updateSettings(uid, { displayCurrencyMode: next })
                )
                  .then(() => onToast('Préférence enregistrée.'))
                  .catch((err) => onToast(err instanceof Error ? err.message : 'Erreur.'));
              }}
            >
              <option value="separate">Séparé USD &amp; CDF (recommandé)</option>
              <option value="convert_usd">Équivalent indicatif en USD</option>
              <option value="convert_cdf">Équivalent indicatif en CDF</option>
            </Select>
          </div>
          <div>
            <FieldLabel>Politique solde négatif</FieldLabel>
            <Select
              value={settings?.overdraftPolicy || 'warn'}
              onChange={(e) => {
                const next = e.target.value as OverdraftPolicy;
                runWithLoading('Mise à jour de la politique…', () =>
                  updateSettings(uid, { overdraftPolicy: next })
                )
                  .then(() => onToast('Politique mise à jour.'))
                  .catch((err) => onToast(err instanceof Error ? err.message : 'Erreur.'));
              }}
            >
              <option value="warn">Avertir avant validation</option>
              <option value="block">Bloquer la dépense</option>
              <option value="allow">Autoriser librement</option>
            </Select>
          </div>
        </div>

        <label className="flex items-center gap-2.5 text-sm cursor-pointer pt-1">
          <input
            type="checkbox"
            checked={settings?.assistantEnabled ?? true}
            onChange={(e) => {
              const checked = e.target.checked;
              runWithLoading('Mise à jour du paramètre assistant…', () =>
                updateSettings(uid, { assistantEnabled: checked })
              )
                .then(() => onToast('Paramètre assistant mis à jour.'))
                .catch((err) => onToast(err instanceof Error ? err.message : 'Erreur.'));
            }}
            className="h-4 w-4 accent-[#1B7A5E]"
          />
          <span>Activer MyCash Assistant (facultatif, jamais d’écriture automatique)</span>
        </label>
      </Card>

      {/* Manual Exchange Rate History */}
      <Card className="p-5 space-y-4">
        <div>
          <h2 className="text-base font-bold text-[#0F2942] dark:text-white">
            Taux de change manuel (CDF pour 1 USD)
          </h2>
          <p className="text-xs text-[#43474D] dark:text-[#C3C6CE]">
            Historisé et utilisé uniquement pour vos conversions explicites ou estimations indicatives.
          </p>
        </div>
        <form onSubmit={handleAddRate} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
          <div>
            <FieldLabel>Taux (CDF)</FieldLabel>
            <Input inputMode="decimal" className="tabular-nums" placeholder="Ex. 2850" value={rateInput} onChange={(e) => setRateInput(e.target.value)} required />
          </div>
          <div>
            <FieldLabel>Source</FieldLabel>
            <Input value={rateSource} onChange={(e) => setRateSource(e.target.value)} maxLength={120} />
          </div>
          <div>
            <FieldLabel>Date effective</FieldLabel>
            <Input type="date" value={rateDate} onChange={(e) => setRateDate(e.target.value)} />
          </div>
          <Button type="submit" variant="emerald">Enregistrer</Button>
        </form>
        {exchangeRates.length > 0 && (
          <ul className="divide-y divide-[#EFEDF0] dark:divide-[#292A2C] text-xs tabular-nums">
            {exchangeRates.slice(0, 6).map((r) => (
              <li key={r.id} className="py-2 flex justify-between gap-2">
                <span>1 USD = <strong className="font-mono">{formatRateScaled(r.rateScaled)}</strong> · {r.source}</span>
                <span className="text-[#74777E]">{formatDateFr(r.effectiveAt.slice(0, 10))}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Categories & Recurring templates */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 min-w-0">
        <Card className="p-4 sm:p-5 mc-card-pad space-y-3 min-w-0">
          <h2 className="text-base font-bold text-[#0F2942] dark:text-white">Catégories personnalisées</h2>
          <form onSubmit={handleAddCategory} className="flex flex-wrap sm:flex-nowrap gap-2">
            <Input value={catName} onChange={(e) => setCatName(e.target.value)} placeholder="Nouvelle catégorie" maxLength={80} className="flex-1 min-w-[140px]" />
            <Select value={catType} onChange={(e) => setCatType(e.target.value as CategoryType)} className="w-28 shrink-0">
              <option value="expense">Dép.</option>
              <option value="income">Rev.</option>
            </Select>
            <Button type="submit" variant="primary" size="sm" aria-label="Ajouter">
              <Plus className="w-4 h-4" />
            </Button>
          </form>
          <p className="text-xs text-[#74777E]">{categories.filter((c) => !c.archived).length} catégories actives.</p>
        </Card>

        <Card className="p-4 sm:p-5 mc-card-pad space-y-3 min-w-0">
          <h2 className="text-base font-bold text-[#0F2942] dark:text-white">Modèles récurrents</h2>
          <form onSubmit={handleAddRecurring} className="space-y-2">
            <div className="flex flex-col sm:flex-row gap-2">
              <Input value={recTitle} onChange={(e) => setRecTitle(e.target.value)} placeholder="Ex. Loyer, Internet" maxLength={80} className="min-w-0" />
              <Input inputMode="decimal" className="w-full sm:w-28 tabular-nums shrink-0" value={recAmount} onChange={(e) => setRecAmount(e.target.value)} placeholder="Montant" />
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <Select
                value={recWalletId || wallets[0]?.id || ''}
                onChange={(e) => {
                  setRecWalletId(e.target.value);
                  const w = wallets.find((x) => x.id === e.target.value);
                  if (w) setRecCur(w.currency);
                }}
                className="min-w-0"
              >
                {wallets.filter((w) => !w.archived).map((w) => (
                  <option key={w.id} value={w.id}>{w.name} ({w.currency})</option>
                ))}
              </Select>
              <Button type="submit" variant="secondary" size="sm" className="w-full sm:w-auto">
                <Plus className="w-4 h-4" /> Ajouter ({recCur})
              </Button>
            </div>
          </form>
          <ul className="divide-y divide-[#EFEDF0] dark:divide-[#292A2C] text-xs">
            {recurringTemplates.map((t) => (
              <li key={t.id} className="py-1.5 flex items-center justify-between gap-2 tabular-nums min-w-0">
                <span className="truncate">{t.title} · {formatMoney(t.amountMinor, t.currency)}</span>
                <button
                  type="button"
                  onClick={() => handleDeleteRecurring(t.id)}
                  className="text-[#BA1A1A] cursor-pointer"
                  aria-label="Supprimer le modèle"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {/* App Lock (PIN / Biometrics) */}
      <SecurityLockCard
        uid={uid}
        ownerName={profile?.displayName || userEmail}
        config={appLockConfig}
        onConfigChange={onAppLockChange}
        onLockNow={onLockNow}
        onToast={onToast}
      />

      {/* Backup & Restore */}
      <Card className="p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#1B7A5E]" />
          <h2 className="text-base font-bold text-[#0F2942] dark:text-white">
            Sauvegarde &amp; restauration contrôlée
          </h2>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={handleExportBackup}>
            <Download className="w-4 h-4" />
            Exporter sauvegarde JSON
          </Button>
          <label className="inline-flex items-center gap-2 rounded-lg border border-[#C3C6CE] dark:border-[#43474D] px-3 py-1.5 text-xs font-semibold min-h-[38px] cursor-pointer hover:bg-[#F5F3F5] dark:hover:bg-[#292A2C]">
            <Upload className="w-4 h-4" />
            <span>Prévisualiser une restauration</span>
            <input
              type="file"
              accept="application/json"
              className="sr-only"
              onChange={(e) => handleRestoreFile(e.target.files?.[0])}
            />
          </label>
        </div>
      </Card>

      {/* PWA & Help */}
      <Card className="p-5 space-y-3">
        <div className="flex items-center gap-2">
          <HelpCircle className="w-4 h-4 text-[#0F2942] dark:text-[#B0C9E8]" />
          <h2 className="text-base font-bold text-[#0F2942] dark:text-white">
            PWA, hors ligne et règles de calcul
          </h2>
        </div>
        <ul className="text-xs text-[#43474D] dark:text-[#C3C6CE] space-y-1.5 list-disc list-inside leading-relaxed">
          <li>USD stockés en centimes entiers, CDF en francs entiers — aucun calcul en virgule flottante.</li>
          <li>Les transferts internes, soldes d’ouverture, emprunts et remboursements ne faussent jamais vos revenus ou dépenses.</li>
          <li>Hors connexion, les opérations simples sont enregistrées dans le cache IndexedDB et synchronisées dès le retour du réseau.</li>
          <li>Semaines du lundi au dimanche, années de janvier à décembre, fuseau Africa/Lubumbashi (UTC+2).</li>
        </ul>
        <div className="pt-2 flex flex-wrap items-center gap-3">
          <PWAInstallButton compact />
          <Button variant="danger" size="sm" onClick={() => setSignOutOpen(true)}>
            <LogOut className="w-4 h-4" />
            Déconnexion
          </Button>
        </div>
      </Card>

      <ConfirmModal
        open={Boolean(restorePreview)}
        onClose={() => setRestorePreview(null)}
        onConfirm={confirmRestore}
        title="Confirmer la restauration ?"
        description={
          restorePreview
            ? `${restorePreview.toImportCount} nouveau(x) portefeuille(s)/opération(s) seront ajoutés. ${restorePreview.skippedExistingCount} doublon(s) existant(s) seront ignorés.`
            : ''
        }
        confirmLabel="Importer maintenant"
        busy={busy}
      />

      <ConfirmModal
        open={signOutOpen}
        onClose={() => setSignOutOpen(false)}
        onConfirm={() => onSignOut(purgeOnSignOut)}
        title="Se déconnecter de MyCash ?"
        description={
          pendingCount > 0
            ? `Attention : ${pendingCount} opération(s) sont encore en attente de synchronisation. Purger le cache local risque de les perdre.`
            : 'Votre session Google et votre jeton en mémoire seront immédiatement effacés.'
        }
        confirmLabel="Se déconnecter"
        danger={pendingCount > 0}
      >
        <label className="flex items-start gap-2 text-xs text-[#43474D] dark:text-[#C3C6CE] cursor-pointer">
          <input
            type="checkbox"
            checked={purgeOnSignOut}
            onChange={(e) => setPurgeOnSignOut(e.target.checked)}
            className="mt-0.5 accent-[#BA1A1A]"
          />
          <span>Purger aussi le cache local IndexedDB sur cet appareil (recommandé sur appareil partagé).</span>
        </label>
      </ConfirmModal>
    </div>
  );
};
