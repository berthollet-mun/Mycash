import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { WALLET_TYPES, WALLET_TYPE_LABELS } from '../domain/defaults.ts';
import { parseNonNegativeAmountToMinor } from '../domain/money.ts';
import { CurrencyCode, DisplayCurrencyMode, WalletType } from '../domain/types.ts';
import { completeOnboarding } from '../services/db.ts';
import { useActionLoading } from './ActionLoadingProvider.tsx';
import { Button, Card, FieldLabel, Input, Select } from './ui/Primitives.tsx';

interface DraftWallet {
  name: string;
  type: WalletType;
  currency: CurrencyCode;
  openingInput: string;
}

interface Props {
  uid: string;
  initialName: string;
  onComplete: () => void;
}

export const OnboardingFlow: React.FC<Props> = ({ uid, initialName, onComplete }) => {
  const [displayName, setDisplayName] = useState(initialName || '');
  const [displayCurrencyMode, setDisplayCurrencyMode] =
    useState<DisplayCurrencyMode>('separate');
  const [offlineConsent, setOfflineConsent] = useState(true);
  const [wallets, setWallets] = useState<DraftWallet[]>([
    { name: 'Espèces USD', type: 'cash', currency: 'USD', openingInput: '0' },
    { name: 'Espèces CDF', type: 'cash', currency: 'CDF', openingInput: '0' },
  ]);
  const { runWithLoading } = useActionLoading();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const addRow = () => {
    setWallets((prev) => [
      ...prev,
      { name: 'M-Pesa', type: 'mpesa', currency: 'USD', openingInput: '0' },
    ]);
  };

  const removeRow = (index: number) => {
    setWallets((prev) => prev.filter((_, i) => i !== index));
  };

  const updateRow = (index: number, patch: Partial<DraftWallet>) => {
    setWallets((prev) => prev.map((w, i) => (i === index ? { ...w, ...patch } : w)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!displayName.trim()) {
      setError('Veuillez indiquer votre prénom ou pseudonyme.');
      return;
    }
    if (wallets.length === 0) {
      setError('Créez au moins un portefeuille pour démarrer.');
      return;
    }

    const parsedWallets: Array<{
      name: string;
      type: WalletType;
      currency: CurrencyCode;
      openingAmountMinor: number;
    }> = [];

    for (const w of wallets) {
      if (!w.name.trim()) {
        setError('Chaque portefeuille doit avoir un nom.');
        return;
      }
      const minor = parseNonNegativeAmountToMinor(w.openingInput, w.currency);
      if (minor === null) {
        setError(
          `Solde initial invalide pour « ${w.name} » (${
            w.currency === 'CDF' ? 'francs entiers' : 'USD avec 2 décimales max'
          }).`
        );
        return;
      }
      parsedWallets.push({
        name: w.name.trim(),
        type: w.type,
        currency: w.currency,
        openingAmountMinor: minor,
      });
    }

    setBusy(true);
    try {
      await runWithLoading('Configuration de vos portefeuilles…', () =>
        completeOnboarding({
          uid,
          displayName,
          displayCurrencyMode,
          offlineCacheConsent: offlineConsent,
          initialWallets: parsedWallets,
        })
      );
      onComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la configuration initiale.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#FAF9FB] dark:bg-[#121315] py-6 sm:py-8 pb-safe pt-safe px-3 sm:px-4 flex items-start justify-center mc-page-shell">
      <Card className="w-full max-w-2xl p-4 sm:p-6 md:p-8 space-y-6">
        <div>
          <p className="text-xs font-semibold text-[#1B7A5E] dark:text-[#81D7B6]">
            Première configuration
          </p>
          <h1 className="text-2xl md:text-3xl font-bold text-[#0F2942] dark:text-white mt-1">
            Bienvenue sur MyCash
          </h1>
          <p className="text-sm text-[#43474D] dark:text-[#C3C6CE] mt-1">
            Définissez vos préférences et vos soldes d’ouverture réels séparément pour chaque devise.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel htmlFor="onb-name">Prénom ou pseudonyme</FieldLabel>
              <Input
                id="onb-name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Ex. Berthollet"
                maxLength={80}
                required
              />
            </div>
            <div>
              <FieldLabel htmlFor="onb-currency">Affichage des devises</FieldLabel>
              <Select
                id="onb-currency"
                value={displayCurrencyMode}
                onChange={(e) => setDisplayCurrencyMode(e.target.value as DisplayCurrencyMode)}
              >
                <option value="separate">Séparé USD &amp; CDF (recommandé)</option>
                <option value="convert_usd">Équivalent indicatif en USD</option>
                <option value="convert_cdf">Équivalent indicatif en CDF</option>
              </Select>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#0F2942] dark:text-[#E3E2E4]">
                Portefeuilles initiaux
              </h2>
              <Button variant="secondary" size="sm" onClick={addRow}>
                <Plus className="w-4 h-4" />
                Ajouter
              </Button>
            </div>

            <div className="space-y-3">
              {wallets.map((w, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 p-3 rounded-xl bg-[#F5F3F5] dark:bg-[#121315]"
                >
                  <div className="sm:col-span-4">
                    <FieldLabel>Nom</FieldLabel>
                    <Input
                      value={w.name}
                      onChange={(e) => updateRow(idx, { name: e.target.value })}
                      placeholder="Nom du portefeuille"
                      maxLength={80}
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <FieldLabel>Type</FieldLabel>
                    <Select
                      value={w.type}
                      onChange={(e) => updateRow(idx, { type: e.target.value as WalletType })}
                    >
                      {WALLET_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {WALLET_TYPE_LABELS[t]}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="sm:col-span-2">
                    <FieldLabel>Devise</FieldLabel>
                    <Select
                      value={w.currency}
                      onChange={(e) => updateRow(idx, { currency: e.target.value as CurrencyCode })}
                    >
                      <option value="USD">USD</option>
                      <option value="CDF">CDF</option>
                    </Select>
                  </div>
                  <div className="sm:col-span-3 flex items-end gap-1.5">
                    <div className="flex-1 min-w-0">
                      <FieldLabel>Solde initial</FieldLabel>
                      <Input
                        inputMode="decimal"
                        className="tabular-nums"
                        value={w.openingInput}
                        onChange={(e) => updateRow(idx, { openingInput: e.target.value })}
                        placeholder="0"
                      />
                    </div>
                    {wallets.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeRow(idx)}
                        aria-label="Retirer ce portefeuille"
                        className="min-h-[44px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-[#BA1A1A] hover:bg-[#FFDAD6]/50 dark:text-[#FFB4AB] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <p className="text-xs text-[#74777E] dark:text-[#8D9198]">
              Le solde d’ouverture n’est jamais comptabilisé comme un revenu ordinaire.
            </p>
          </div>

          <label className="flex items-start gap-3 p-3.5 rounded-xl bg-[#EAF6F1] dark:bg-[#002E21]/50 cursor-pointer">
            <input
              type="checkbox"
              checked={offlineConsent}
              onChange={(e) => setOfflineConsent(e.target.checked)}
              className="mt-1 h-4 w-4 accent-[#1B7A5E]"
            />
            <span className="text-xs text-[#1B1C1E] dark:text-[#E3E2E4] leading-relaxed">
              <strong>Appareil de confiance :</strong> j’autorise la mise en cache locale chiffrée par le
              navigateur (IndexedDB) pour consulter et saisir mes opérations hors connexion.
            </span>
          </label>

          {error && (
            <p className="text-sm text-[#BA1A1A] dark:text-[#FFB4AB]" role="alert">
              {error}
            </p>
          )}

          <div className="flex justify-end">
            <Button type="submit" variant="emerald" loading={busy}>
              {busy ? 'Initialisation…' : 'Démarrer MyCash'}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
};
