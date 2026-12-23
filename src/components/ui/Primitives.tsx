import React, { useState } from 'react';
import { Download, Loader2, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus } from '../../hooks/useOnlineStatus.ts';
import { usePWAInstall } from '../../hooks/usePWAInstall.ts';

export type CardVariant = 'default' | 'navy' | 'amber' | 'emerald';

export const Card: React.FC<{
  children: React.ReactNode;
  className?: string;
  variant?: CardVariant;
}> = ({ children, className = '', variant = 'default' }) => {
  const variantStyles: Record<CardVariant, string> = {
    default:
      'bg-white dark:bg-[#1B1C1E] border-[#C3C6CE]/60 dark:border-[#43474D]/80',
    navy:
      'bg-[#0F2942] dark:bg-[#0F2942] border-[#0F2942] dark:border-[#1E456B] text-white shadow-sm',
    amber:
      'bg-[#FFEFD6] dark:bg-[#8A6400]/25 border-[#C89B3C]/60 dark:border-[#C89B3C]/40',
    emerald:
      'bg-[#EAF6F1] dark:bg-[#002E21]/55 border-[#1B7A5E]/35 dark:border-[#81D7B6]/30',
  };

  return (
    <div
      className={`min-w-0 max-w-full rounded-2xl border mc-card-interactive ${variantStyles[variant]} ${className}`}
    >
      {children}
    </div>
  );
};

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'emerald' | 'secondary' | 'danger' | 'ghost';
  size?: 'sm' | 'md';
  loading?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  loading = false,
  className = '',
  type = 'button',
  disabled,
  children,
  ...props
}) => {
  const styles: Record<NonNullable<ButtonProps['variant']>, string> = {
    primary:
      'bg-[#0F2942] text-white hover:bg-[#183C5E] dark:bg-[#B0C9E8] dark:text-[#19324B] dark:hover:bg-[#d1e4ff]',
    emerald:
      'bg-[#1B7A5E] text-white hover:bg-[#00513C] dark:bg-[#81D7B6] dark:text-[#003829] dark:hover:bg-[#9CF4D1]',
    secondary:
      'bg-white text-[#1B1C1E] border border-[#C3C6CE] hover:bg-[#F5F3F5] dark:bg-[#1F2022] dark:text-[#E3E2E4] dark:border-[#43474D] dark:hover:bg-[#292A2C]',
    danger:
      'bg-[#BA1A1A] text-white hover:bg-[#93000A] dark:bg-[#FFB4AB] dark:text-[#690005] dark:hover:bg-[#FFDAD6]',
    ghost:
      'bg-transparent text-[#43474D] hover:bg-[#EFEDF0] dark:text-[#C3C6CE] dark:hover:bg-[#292A2C]',
  };
  const sizes = size === 'sm' ? 'px-3 py-1.5 text-xs min-h-[38px]' : 'px-4 py-2.5 text-sm min-h-[44px]';

  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 rounded-xl font-semibold whitespace-nowrap shrink-0 cursor-pointer mc-press disabled:opacity-55 disabled:cursor-not-allowed ${styles[variant]} ${sizes} ${className}`}
      {...props}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
      {children}
    </button>
  );
};

export const FieldLabel: React.FC<{ htmlFor?: string; children: React.ReactNode }> = ({
  htmlFor,
  children,
}) => (
  <label
    htmlFor={htmlFor}
    className="block text-xs font-semibold text-[#43474D] dark:text-[#C3C6CE] mb-1.5"
  >
    {children}
  </label>
);

export const Input: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({
  className = '',
  ...props
}) => (
  <input
    className={`w-full min-h-[44px] rounded-xl border border-[#C3C6CE] dark:border-[#43474D] bg-white dark:bg-[#121315] px-3.5 py-2 text-sm text-[#1B1C1E] dark:text-[#E3E2E4] placeholder:text-[#74777E] transition-colors duration-150 focus:border-[#1B7A5E] focus:outline-none ${className}`}
    {...props}
  />
);

export const Select: React.FC<React.SelectHTMLAttributes<HTMLSelectElement>> = ({
  className = '',
  children,
  ...props
}) => (
  <select
    className={`w-full min-h-[44px] rounded-xl border border-[#C3C6CE] dark:border-[#43474D] bg-white dark:bg-[#121315] px-3 py-2 text-sm text-[#1B1C1E] dark:text-[#E3E2E4] transition-colors duration-150 focus:border-[#1B7A5E] focus:outline-none ${className}`}
    {...props}
  >
    {children}
  </select>
);

export const Textarea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement>> = ({
  className = '',
  ...props
}) => (
  <textarea
    className={`w-full rounded-xl border border-[#C3C6CE] dark:border-[#43474D] bg-white dark:bg-[#121315] px-3.5 py-2.5 text-sm text-[#1B1C1E] dark:text-[#E3E2E4] placeholder:text-[#74777E] transition-colors duration-150 focus:border-[#1B7A5E] focus:outline-none ${className}`}
    {...props}
  />
);

export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidthClass?: string;
  dismissDisabled?: boolean;
}> = ({ open, onClose, title, subtitle, children, maxWidthClass = 'max-w-lg', dismissDisabled = false }) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] p-0 sm:p-4 mc-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`w-full ${maxWidthClass} max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#1B1C1E] border border-[#C3C6CE]/50 dark:border-[#43474D] overflow-hidden shadow-2xl mc-modal-sheet`}
      >
        <div className="sm:hidden flex justify-center pt-2.5 pb-0.5 shrink-0" aria-hidden="true">
          <span className="w-10 h-1 rounded-full bg-[#C3C6CE] dark:bg-[#43474D]" />
        </div>
        <div className="flex items-start justify-between gap-4 px-5 py-3.5 sm:py-4 border-b border-[#EFEDF0] dark:border-[#292A2C] shrink-0">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-[#0F2942] dark:text-[#E3E2E4] truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-[#43474D] dark:text-[#C3C6CE] mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={dismissDisabled}
            aria-label="Fermer"
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl text-[#43474D] dark:text-[#C3C6CE] hover:bg-[#F5F3F5] dark:hover:bg-[#292A2C] cursor-pointer mc-press disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="overflow-y-auto overscroll-contain px-5 py-4 pb-safe">{children}</div>
      </div>
    </div>
  );
};

export const ConfirmModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
  children?: React.ReactNode;
}> = ({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirmer',
  danger = false,
  busy = false,
  children,
}) => (
  <Modal open={open} onClose={onClose} title={title} maxWidthClass="max-w-md" dismissDisabled={busy}>
    <div className="space-y-4">
      <p className="text-sm text-[#43474D] dark:text-[#C3C6CE] leading-relaxed">{description}</p>
      {children}
      <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
        <Button variant="secondary" onClick={onClose} disabled={busy}>
          Annuler
        </Button>
        <Button variant={danger ? 'danger' : 'emerald'} onClick={onConfirm} loading={busy}>
          {busy ? 'Traitement…' : confirmLabel}
        </Button>
      </div>
    </div>
  </Modal>
);

export const EmptyState: React.FC<{
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: React.ReactNode;
}> = ({ title, description, actionLabel, onAction, icon }) => (
  <div className="w-full min-w-0 py-8 sm:py-10 px-3 sm:px-4 text-center flex flex-col items-center gap-3 mc-fade-in">
    {icon && (
      <div className="w-11 h-11 rounded-xl bg-[#F5F3F5] dark:bg-[#292A2C] flex items-center justify-center text-[#43474D] dark:text-[#C3C6CE] shrink-0">
        {icon}
      </div>
    )}
    <div className="space-y-1 w-full max-w-sm min-w-0">
      <h3 className="text-base font-semibold text-[#0F2942] dark:text-[#E3E2E4] break-words">{title}</h3>
      <p className="text-sm text-[#43474D] dark:text-[#C3C6CE] break-words">{description}</p>
    </div>
    {actionLabel && onAction && (
      <Button variant="emerald" size="sm" onClick={onAction} className="mt-1 max-w-full whitespace-normal text-center">
        {actionLabel}
      </Button>
    )}
  </div>
);

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <Button
        variant="secondary"
        size={compact ? 'sm' : 'md'}
        onClick={install}
        className="w-full sm:w-auto"
      >
        <Download className="w-4 h-4" />
        Installer MyCash
      </Button>
    );
  }

  if (isIOS) {
    return (
      <>
        <Button
          variant="secondary"
          size={compact ? 'sm' : 'md'}
          onClick={() => setShowIOSGuide(true)}
          className="w-full sm:w-auto"
        >
          <Smartphone className="w-4 h-4" />
          Installer sur iOS
        </Button>
        <Modal
          open={showIOSGuide}
          onClose={() => setShowIOSGuide(false)}
          title="Installer sur iPhone / iPad"
          maxWidthClass="max-w-sm"
        >
          <ol className="space-y-2 text-sm text-[#43474D] dark:text-[#C3C6CE] list-decimal list-inside">
            <li>Ouvrez cette page dans Safari.</li>
            <li>
              Appuyez sur le bouton <strong className="text-[#1B1C1E] dark:text-white">Partager</strong>.
            </li>
            <li>
              Choisissez <strong className="text-[#1B1C1E] dark:text-white">Sur l’écran d’accueil</strong>.
            </li>
          </ol>
          <div className="mt-4 flex justify-end">
            <Button variant="primary" size="sm" onClick={() => setShowIOSGuide(false)}>
              Fermer
            </Button>
          </div>
        </Modal>
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC<{ pendingCount: number }> = ({ pendingCount }) => {
  const isOnline = useOnlineStatus();
  if (isOnline && pendingCount === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium min-w-0 max-w-full ${
        !isOnline
          ? 'bg-[#FFEFD6] dark:bg-[#8A6400]/30 text-[#7B5900] dark:text-[#FFE9C6]'
          : 'bg-[#EAF6F1] dark:bg-[#002E21]/70 text-[#1B7A5E] dark:text-[#81D7B6]'
      }`}
    >
      {!isOnline ? (
        <WifiOff className="w-3.5 h-3.5 shrink-0" />
      ) : (
        <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
      )}
      <span className="truncate">
        {!isOnline
          ? `Mode hors ligne${pendingCount > 0 ? ` · ${pendingCount} en attente de synchro` : ' · enregistrement local actif'}`
          : `Synchronisation de ${pendingCount} opération(s)…`}
      </span>
    </div>
  );
};
