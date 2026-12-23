import React, { useEffect, useState } from 'react';
import { Fingerprint, KeyRound, Lock, ShieldCheck, ShieldOff } from 'lucide-react';
import {
  AppLockConfig,
  AutoLockMinutes,
  PinLength,
  clearAppLock,
  enrollBiometric,
  hashPin,
  isBiometricAvailable,
  isValidPinFormat,
  saveAppLock,
  verifyPin,
} from '../../services/appLock.ts';
import { Button, Card, FieldLabel, Input, Modal, Select } from '../ui/Primitives.tsx';

interface Props {
  uid: string;
  ownerName: string;
  config: AppLockConfig | null;
  onConfigChange: (next: AppLockConfig | null) => void;
  onLockNow: () => void;
  onToast: (msg: string) => void;
}

type ModalMode = null | 'setup' | 'change' | 'disable';

export const SecurityLockCard: React.FC<Props> = ({
  uid,
  ownerName,
  config,
  onConfigChange,
  onLockNow,
  onToast,
}) => {
  const [bioAvailable, setBioAvailable] = useState<boolean | null>(null);
  const [modalMode, setModalMode] = useState<ModalMode>(null);

  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinLength, setPinLength] = useState<PinLength>(config?.pinLength ?? 4);
  const [enableBioOnSetup, setEnableBioOnSetup] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const isEnabled = Boolean(config?.enabled);

  useEffect(() => {
    let active = true;
    isBiometricAvailable()
      .then((available) => {
        if (active) setBioAvailable(available);
      })
      .catch(() => {
        if (active) setBioAvailable(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const resetModal = () => {
    setModalMode(null);
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
    setFormError(null);
    setEnableBioOnSetup(false);
    setPinLength(config?.pinLength ?? 4);
  };

  const openSetup = () => {
    setPinLength(4);
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
    setFormError(null);
    setEnableBioOnSetup(Boolean(bioAvailable));
    setModalMode('setup');
  };

  const openChange = () => {
    setPinLength(config?.pinLength ?? 4);
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
    setFormError(null);
    setModalMode('change');
  };

  const openDisable = () => {
    setCurrentPin('');
    setFormError(null);
    setModalMode('disable');
  };

  const handleSavePinModal = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (modalMode === 'disable') {
      if (!config) return;
      setBusy(true);
      try {
        const ok = await verifyPin(currentPin, config);
        if (!ok) {
          setFormError('Code PIN actuel incorrect.');
          return;
        }
        clearAppLock(uid);
        onConfigChange(null);
        resetModal();
        onToast('Verrouillage de l’application désactivé.');
      } finally {
        setBusy(false);
      }
      return;
    }

    if (modalMode === 'change' && config) {
      setBusy(true);
      try {
        const ok = await verifyPin(currentPin, config);
        if (!ok) {
          setFormError('Code PIN actuel incorrect.');
          setBusy(false);
          return;
        }
      } catch {
        setFormError('Impossible de vérifier le code PIN actuel.');
        setBusy(false);
        return;
      }
    }

    if (!isValidPinFormat(newPin, pinLength)) {
      setFormError(`Le code PIN doit contenir exactement ${pinLength} chiffres.`);
      setBusy(false);
      return;
    }

    if (newPin !== confirmPin) {
      setFormError('Les deux codes PIN ne correspondent pas.');
      setBusy(false);
      return;
    }

    setBusy(true);
    try {
      const hashed = await hashPin(newPin);
      let credentialIdB64 = config?.credentialIdB64 ?? null;
      let biometricEnabled = config?.biometricEnabled ?? false;

      if (modalMode === 'setup' && enableBioOnSetup && bioAvailable) {
        try {
          credentialIdB64 = await enrollBiometric(uid, ownerName);
          biometricEnabled = true;
        } catch (bioErr) {
          // Still activate PIN even if biometric prompt was cancelled
          biometricEnabled = false;
          credentialIdB64 = null;
          onToast(
            bioErr instanceof Error
              ? `${bioErr.message} Code PIN activé sans biométrie.`
              : 'Code PIN activé sans biométrie.'
          );
        }
      }

      const next: AppLockConfig = {
        version: 1,
        uid,
        enabled: true,
        pinLength,
        saltHex: hashed.saltHex,
        hashHex: hashed.hashHex,
        iterations: hashed.iterations,
        biometricEnabled,
        credentialIdB64,
        autoLockMinutes: config?.autoLockMinutes ?? 1,
        updatedAt: new Date().toISOString(),
      };
      saveAppLock(uid, next);
      onConfigChange(next);
      resetModal();
      onToast(
        modalMode === 'change'
          ? 'Code PIN mis à jour.'
          : biometricEnabled
          ? 'Verrouillage par PIN et biométrie activé.'
          : 'Verrouillage par code PIN activé.'
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erreur lors de la configuration.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleBiometric = async () => {
    if (!config || !config.enabled || busy) return;
    setBusy(true);
    try {
      if (config.biometricEnabled) {
        const next: AppLockConfig = {
          ...config,
          biometricEnabled: false,
          credentialIdB64: null,
          updatedAt: new Date().toISOString(),
        };
        saveAppLock(uid, next);
        onConfigChange(next);
        onToast('Déverrouillage biométrique désactivé.');
      } else {
        const credentialIdB64 = await enrollBiometric(uid, ownerName);
        const next: AppLockConfig = {
          ...config,
          biometricEnabled: true,
          credentialIdB64,
          updatedAt: new Date().toISOString(),
        };
        saveAppLock(uid, next);
        onConfigChange(next);
        onToast('Empreinte / biométrie activée pour MyCash.');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Biométrie indisponible.');
    } finally {
      setBusy(false);
    }
  };

  const handleAutoLockChange = (minutes: AutoLockMinutes) => {
    if (!config) return;
    const next: AppLockConfig = {
      ...config,
      autoLockMinutes: minutes,
      updatedAt: new Date().toISOString(),
    };
    saveAppLock(uid, next);
    onConfigChange(next);
    onToast('Délai de verrouillage automatique mis à jour.');
  };

  return (
    <Card className="p-4 sm:p-5 mc-card-pad space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              isEnabled
                ? 'bg-[#EAF6F1] dark:bg-[#002E21] text-[#1B7A5E] dark:text-[#81D7B6]'
                : 'bg-[#F5F3F5] dark:bg-[#292A2C] text-[#43474D] dark:text-[#C3C6CE]'
            }`}
          >
            {isEnabled ? <ShieldCheck className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[#0F2942] dark:text-white">
              Sécurité &amp; verrouillage (PIN / Biométrie)
            </h2>
            <p className="text-xs text-[#43474D] dark:text-[#C3C6CE] mt-0.5">
              {isEnabled
                ? `Actif sur cet appareil · Code PIN ${config?.pinLength} chiffres${
                    config?.biometricEnabled ? ' + biométrie' : ''
                  }.`
                : 'Protégez l’ouverture de MyCash par un code PIN local ou votre empreinte digitale / Face ID.'}
            </p>
          </div>
        </div>

        <span
          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0 ${
            isEnabled
              ? 'bg-[#EAF6F1] dark:bg-[#002E21] text-[#1B7A5E] dark:text-[#81D7B6]'
              : 'bg-[#EFEDF0] dark:bg-[#292A2C] text-[#43474D] dark:text-[#C3C6CE]'
          }`}
        >
          {isEnabled ? 'Activé' : 'Inactif'}
        </span>
      </div>

      {!isEnabled ? (
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <Button variant="emerald" size="sm" onClick={openSetup}>
            <KeyRound className="w-4 h-4" />
            Activer le verrouillage PIN
          </Button>
          {bioAvailable === false && (
            <span className="text-[11px] text-[#74777E] dark:text-[#8D9198]">
              Biométrie non détectée sur ce navigateur (le code PIN fonctionne partout).
            </span>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <FieldLabel>Verrouillage automatique</FieldLabel>
              <Select
                value={String(config?.autoLockMinutes ?? 1)}
                onChange={(e) => handleAutoLockChange(Number(e.target.value) as AutoLockMinutes)}
              >
                <option value="0">Immédiatement (en arrière-plan)</option>
                <option value="1">Après 1 minute</option>
                <option value="5">Après 5 minutes</option>
                <option value="15">Après 15 minutes</option>
              </Select>
            </div>

            <div className="flex flex-col justify-end">
              <Button
                variant={config?.biometricEnabled ? 'secondary' : 'emerald'}
                size="sm"
                disabled={busy || (!bioAvailable && !config?.biometricEnabled)}
                onClick={handleToggleBiometric}
                className="w-full"
              >
                <Fingerprint className="w-4 h-4" />
                {config?.biometricEnabled
                  ? 'Désactiver la biométrie'
                  : bioAvailable
                  ? 'Activer empreinte / Face ID'
                  : 'Biométrie non disponible'}
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <Button variant="primary" size="sm" onClick={onLockNow}>
              <Lock className="w-4 h-4" />
              Verrouiller maintenant
            </Button>
            <Button variant="secondary" size="sm" onClick={openChange}>
              <KeyRound className="w-4 h-4" />
              Modifier le PIN
            </Button>
            <Button variant="danger" size="sm" onClick={openDisable}>
              <ShieldOff className="w-4 h-4" />
              Désactiver
            </Button>
          </div>
        </div>
      )}

      <p className="text-[11px] text-[#74777E] dark:text-[#8D9198] leading-relaxed">
        Votre code PIN n’est jamais stocké en clair (empreinte chiffrée PBKDF2-SHA-256 uniquement sur
        cet appareil) et fonctionne hors ligne.
      </p>

      {/* Setup / Change / Disable modal */}
      <Modal
        open={modalMode !== null}
        onClose={resetModal}
        title={
          modalMode === 'setup'
            ? 'Configurer le verrouillage'
            : modalMode === 'change'
            ? 'Modifier le code PIN'
            : 'Désactiver le verrouillage'
        }
        maxWidthClass="max-w-sm"
      >
        <form onSubmit={handleSavePinModal} className="space-y-4">
          {modalMode === 'setup' && (
            <div>
              <FieldLabel>Longueur du code PIN</FieldLabel>
              <div className="grid grid-cols-2 gap-2">
                {([4, 6] as PinLength[]).map((len) => (
                  <button
                    key={len}
                    type="button"
                    onClick={() => {
                      setPinLength(len);
                      setNewPin('');
                      setConfirmPin('');
                      setFormError(null);
                    }}
                    className={`min-h-[42px] rounded-xl text-sm font-semibold border cursor-pointer mc-press ${
                      pinLength === len
                        ? 'bg-[#0F2942] text-white border-[#0F2942] dark:bg-[#B0C9E8] dark:text-[#19324B]'
                        : 'bg-white dark:bg-[#292A2C] text-[#43474D] dark:text-[#C3C6CE] border-[#C3C6CE] dark:border-[#43474D]'
                    }`}
                  >
                    {len} chiffres
                  </button>
                ))}
              </div>
            </div>
          )}

          {(modalMode === 'change' || modalMode === 'disable') && (
            <div>
              <FieldLabel>Code PIN actuel ({config?.pinLength} chiffres)</FieldLabel>
              <Input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={config?.pinLength ?? 6}
                placeholder={'•'.repeat(config?.pinLength ?? 4)}
                value={currentPin}
                onChange={(e) => {
                  setCurrentPin(e.target.value.replace(/\D/g, ''));
                  setFormError(null);
                }}
                required
              />
            </div>
          )}

          {(modalMode === 'setup' || modalMode === 'change') && (
            <>
              <div>
                <FieldLabel>Nouveau code PIN ({pinLength} chiffres)</FieldLabel>
                <Input
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={pinLength}
                  placeholder={'•'.repeat(pinLength)}
                  value={newPin}
                  onChange={(e) => {
                    setNewPin(e.target.value.replace(/\D/g, ''));
                    setFormError(null);
                  }}
                  required
                />
              </div>

              <div>
                <FieldLabel>Confirmer le code PIN</FieldLabel>
                <Input
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={pinLength}
                  placeholder={'•'.repeat(pinLength)}
                  value={confirmPin}
                  onChange={(e) => {
                    setConfirmPin(e.target.value.replace(/\D/g, ''));
                    setFormError(null);
                  }}
                  required
                />
              </div>

              {modalMode === 'setup' && bioAvailable && (
                <label className="flex items-center gap-2.5 text-xs text-[#43474D] dark:text-[#C3C6CE] cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={enableBioOnSetup}
                    onChange={(e) => setEnableBioOnSetup(e.target.checked)}
                    className="h-4 w-4 accent-[#1B7A5E]"
                  />
                  <span>Activer aussi le déverrouillage biométrique (empreinte / Face ID)</span>
                </label>
              )}
            </>
          )}

          {formError && (
            <p className="text-xs font-medium text-[#BA1A1A] dark:text-[#FFB4AB]">{formError}</p>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" size="sm" onClick={resetModal} disabled={busy}>
              Annuler
            </Button>
            <Button
              type="submit"
              variant={modalMode === 'disable' ? 'danger' : 'emerald'}
              size="sm"
              disabled={busy}
            >
              {busy
                ? 'Vérification…'
                : modalMode === 'disable'
                ? 'Désactiver'
                : 'Enregistrer'}
            </Button>
          </div>
        </form>
      </Modal>
    </Card>
  );
};
