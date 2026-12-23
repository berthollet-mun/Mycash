import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Delete, Fingerprint, Lock, LogOut, ShieldCheck, Wallet } from 'lucide-react';
import {
  AppLockConfig,
  clearFailedAttempts,
  getLockoutState,
  recordFailedAttempt,
  verifyBiometric,
  verifyPin,
} from '../services/appLock.ts';
import { ConfirmModal } from './ui/Primitives.tsx';

interface Props {
  config: AppLockConfig;
  ownerName: string;
  onUnlock: () => void;
  onForgotResetSignOut: () => Promise<void>;
}

const KEYPAD_ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
] as const;

export const AppLockScreen: React.FC<Props> = ({
  config,
  ownerName,
  onUnlock,
  onForgotResetSignOut,
}) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [biometricBusy, setBiometricBusy] = useState(false);
  const [unlockedAnim, setUnlockedAnim] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  const [remainingSec, setRemainingSec] = useState(() => {
    const { lockoutUntil } = getLockoutState(config.uid);
    return Math.max(0, Math.ceil((lockoutUntil - Date.now()) / 1000));
  });
  const [forgotOpen, setForgotOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const autoPromptedRef = useRef(false);
  const isLockedOut = remainingSec > 0;

  // Tick cooldown timer while temporarily locked out
  useEffect(() => {
    if (remainingSec <= 0) return;
    const id = window.setInterval(() => {
      const { lockoutUntil } = getLockoutState(config.uid);
      const next = Math.max(0, Math.ceil((lockoutUntil - Date.now()) / 1000));
      setRemainingSec(next);
      if (next === 0) setError(null);
    }, 500);
    return () => window.clearInterval(id);
  }, [remainingSec, config.uid]);

  const finishUnlock = useCallback(() => {
    clearFailedAttempts(config.uid);
    setError(null);
    setUnlockedAnim(true);
    window.setTimeout(() => {
      onUnlock();
    }, 280);
  }, [config.uid, onUnlock]);

  const triggerBiometric = useCallback(async () => {
    if (!config.biometricEnabled || !config.credentialIdB64 || biometricBusy || unlockedAnim) {
      return;
    }
    setBiometricBusy(true);
    setError(null);
    try {
      const ok = await verifyBiometric(config.credentialIdB64);
      if (ok) {
        finishUnlock();
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Biométrie indisponible. Saisissez votre code PIN.'
      );
    } finally {
      setBiometricBusy(false);
    }
  }, [config.biometricEnabled, config.credentialIdB64, biometricBusy, unlockedAnim, finishUnlock]);

  // Automatically invite biometric unlock once on mount if enrolled
  useEffect(() => {
    if (autoPromptedRef.current || !config.biometricEnabled || !config.credentialIdB64) return;
    autoPromptedRef.current = true;
    const timer = window.setTimeout(() => {
      triggerBiometric().catch(() => undefined);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [config.biometricEnabled, config.credentialIdB64, triggerBiometric]);

  const submitPin = useCallback(
    async (candidate: string) => {
      if (verifying || unlockedAnim || isLockedOut) return;
      setVerifying(true);
      try {
        const ok = await verifyPin(candidate, config);
        if (ok) {
          finishUnlock();
          return;
        }
        const nextLock = recordFailedAttempt(config.uid);
        setPin('');
        setShakeKey((k) => k + 1);
        if (nextLock.lockoutUntil > Date.now()) {
          const secs = Math.max(1, Math.ceil((nextLock.lockoutUntil - Date.now()) / 1000));
          setRemainingSec(secs);
          setError(`Trop d’essais incorrects. Réessayez dans ${secs} s.`);
        } else {
          const left = Math.max(1, 5 - nextLock.failedAttempts);
          setError(`Code PIN incorrect (${left} essai${left > 1 ? 's' : ''} restant${left > 1 ? 's' : ''}).`);
        }
      } finally {
        setVerifying(false);
      }
    },
    [config, verifying, unlockedAnim, isLockedOut, finishUnlock]
  );

  const appendDigit = useCallback(
    (digit: string) => {
      if (verifying || unlockedAnim || isLockedOut) return;
      if (pin.length >= config.pinLength) return;
      setError(null);
      const next = pin + digit;
      setPin(next);
      if (next.length === config.pinLength) {
        submitPin(next).catch(() => undefined);
      }
    },
    [pin, config.pinLength, verifying, unlockedAnim, isLockedOut, submitPin]
  );

  const removeDigit = useCallback(() => {
    if (verifying || unlockedAnim) return;
    setError(null);
    setPin((prev) => prev.slice(0, -1));
  }, [verifying, unlockedAnim]);

  // Desktop keyboard support
  useEffect(() => {
    if (forgotOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        appendDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        removeDigit();
      } else if (e.key === 'Enter' && pin.length === config.pinLength) {
        e.preventDefault();
        submitPin(pin).catch(() => undefined);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [appendDigit, removeDigit, pin, config.pinLength, submitPin, forgotOpen]);

  const handleConfirmForgot = async () => {
    setSigningOut(true);
    try {
      await onForgotResetSignOut();
    } finally {
      setSigningOut(false);
      setForgotOpen(false);
    }
  };

  return (
    <div className="min-h-screen w-full max-w-full bg-[#0F2942] text-white flex flex-col items-center justify-center p-5 relative overflow-hidden pt-safe">
      {/* Ambient background glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-28 -right-24 w-80 h-80 rounded-full bg-[#1B7A5E]/30 blur-3xl mc-ambient-orb"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-32 -left-24 w-80 h-80 rounded-full bg-[#2E6EA6]/25 blur-3xl mc-ambient-orb"
      />

      <div className="relative z-10 w-full max-w-sm flex flex-col items-center text-center mc-fade-in">
        {/* Brand emblem */}
        <div
          className={`w-16 h-16 rounded-2xl flex items-center justify-center mb-4 shadow-lg border transition-colors duration-300 ${
            unlockedAnim
              ? 'bg-[#1B7A5E] border-[#81D7B6]/50 scale-105'
              : 'bg-white/10 border-white/20 backdrop-blur-md'
          }`}
        >
          {unlockedAnim ? (
            <ShieldCheck className="w-8 h-8 text-white" />
          ) : (
            <Wallet className="w-7 h-7 text-[#81D7B6] mc-float" />
          )}
        </div>

        <div className="space-y-1 mb-6">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#B0C9E8]">
            <Lock className="w-3 h-3" />
            <span>MyCash verrouillé</span>
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            {unlockedAnim ? 'Accès autorisé' : `Bonjour ${ownerName.split(' ')[0] || ''}`}
          </h1>
          <p className="text-xs text-[#C6DCF7]">
            {unlockedAnim
              ? 'Ouverture de vos finances…'
              : isLockedOut
              ? `Sécurité active · attendez ${remainingSec} s`
              : `Saisissez votre code PIN à ${config.pinLength} chiffres`}
          </p>
        </div>

        {/* Animated PIN dots */}
        <div
          key={shakeKey}
          className={`flex items-center justify-center gap-3.5 mb-3 ${
            shakeKey > 0 ? 'mc-shake' : ''
          }`}
          aria-label={`${pin.length} sur ${config.pinLength} chiffres saisis`}
        >
          {Array.from({ length: config.pinLength }).map((_, idx) => {
            const filled = idx < pin.length;
            return (
              <span
                key={idx}
                className={`w-3.5 h-3.5 rounded-full transition-all duration-150 ${
                  unlockedAnim
                    ? 'bg-[#81D7B6] scale-110 shadow-[0_0_12px_rgba(129,215,182,0.75)]'
                    : filled
                    ? 'bg-white scale-110 shadow-[0_0_10px_rgba(255,255,255,0.45)]'
                    : 'bg-white/20 border border-white/35'
                }`}
              />
            );
          })}
        </div>

        {/* Status / error line */}
        <div className="min-h-[28px] flex items-center justify-center mb-4 px-2">
          {error ? (
            <p className="text-xs font-medium text-[#FFDAD6]">{error}</p>
          ) : verifying ? (
            <p className="text-xs text-[#B0C9E8]">Vérification…</p>
          ) : biometricBusy ? (
            <p className="text-xs text-[#81D7B6]">Vérification biométrique en cours…</p>
          ) : null}
        </div>

        {/* Numeric Keypad */}
        <div className="w-full max-w-[276px] grid grid-cols-3 gap-3 mb-6">
          {KEYPAD_ROWS.flat().map((digit) => (
            <button
              key={digit}
              type="button"
              disabled={verifying || unlockedAnim || isLockedOut}
              onClick={() => appendDigit(digit)}
              className="h-16 rounded-2xl bg-white/10 hover:bg-white/18 active:bg-white/25 border border-white/10 text-2xl font-semibold text-white tabular-nums backdrop-blur-sm cursor-pointer mc-press disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {digit}
            </button>
          ))}

          {/* Bottom left: Biometric button when enrolled */}
          {config.biometricEnabled && config.credentialIdB64 ? (
            <button
              type="button"
              disabled={biometricBusy || unlockedAnim}
              onClick={() => triggerBiometric()}
              aria-label="Déverrouiller par empreinte biométrique"
              title="Déverrouiller par biométrie"
              className="h-16 rounded-2xl bg-[#1B7A5E]/35 hover:bg-[#1B7A5E]/55 border border-[#81D7B6]/35 flex items-center justify-center text-[#81D7B6] cursor-pointer mc-press disabled:opacity-40"
            >
              <Fingerprint className="w-7 h-7" />
            </button>
          ) : (
            <div aria-hidden="true" className="h-16" />
          )}

          <button
            type="button"
            disabled={verifying || unlockedAnim || isLockedOut}
            onClick={() => appendDigit('0')}
            className="h-16 rounded-2xl bg-white/10 hover:bg-white/18 active:bg-white/25 border border-white/10 text-2xl font-semibold text-white tabular-nums backdrop-blur-sm cursor-pointer mc-press disabled:opacity-40 disabled:cursor-not-allowed"
          >
            0
          </button>

          <button
            type="button"
            disabled={verifying || unlockedAnim || pin.length === 0}
            onClick={removeDigit}
            aria-label="Effacer le dernier chiffre"
            className="h-16 rounded-2xl bg-white/5 hover:bg-white/14 border border-white/10 flex items-center justify-center text-[#C6DCF7] cursor-pointer mc-press disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <Delete className="w-6 h-6" />
          </button>
        </div>

        {/* Recovery action */}
        <button
          type="button"
          onClick={() => setForgotOpen(true)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B0C9E8] hover:text-white underline underline-offset-4 cursor-pointer mc-press"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Code PIN oublié ? Se déconnecter</span>
        </button>
      </div>

      <ConfirmModal
        open={forgotOpen}
        onClose={() => setForgotOpen(false)}
        onConfirm={handleConfirmForgot}
        title="Réinitialiser le verrouillage ?"
        description="Pour protéger vos données, vous allez être déconnecté de MyCash et le verrouillage local de cet appareil sera effacé. Vous devrez vous reconnecter avec votre compte Google."
        confirmLabel="Se déconnecter et réinitialiser"
        danger
        busy={signingOut}
      />
    </div>
  );
};
