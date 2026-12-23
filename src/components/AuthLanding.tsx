import React from 'react';
import { ShieldCheck, Wallet, WifiOff, FileSpreadsheet } from 'lucide-react';
import { PWAInstallButton } from './ui/Primitives.tsx';

interface Props {
  onSignIn: () => Promise<void>;
  isSigningIn: boolean;
  notice: string | null;
}

export const AuthLanding: React.FC<Props> = ({ onSignIn, isSigningIn, notice }) => {
  return (
    <div className="relative min-h-[100dvh] bg-[#FAF9FB] dark:bg-[#121315] text-[#1B1C1E] dark:text-[#E3E2E4] flex flex-col mc-page-shell overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-28 -right-24 w-72 h-72 rounded-full bg-[#1B7A5E]/10 dark:bg-[#81D7B6]/10 blur-3xl mc-ambient-orb"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-10 -left-28 w-80 h-80 rounded-full bg-[#0F2942]/8 dark:bg-[#B0C9E8]/10 blur-3xl mc-ambient-orb"
        style={{ animationDelay: '-5.5s' }}
      />
      <header className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-6 py-4 sm:py-5 pt-safe flex items-center justify-between gap-3 mc-fade-in">
        <span className="font-display text-xl font-bold tracking-tight text-[#0F2942] dark:text-white whitespace-nowrap shrink-0">
          MyCash
        </span>
        <PWAInstallButton compact />
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-10 md:py-16 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center min-w-0">
        <section className="lg:col-span-7 space-y-5 sm:space-y-6 mc-stagger min-w-0">
          <p className="text-sm font-semibold text-[#1B7A5E] dark:text-[#81D7B6]">
            Gestion financière personnelle · USD &amp; CDF
          </p>
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-bold tracking-tight text-[#0F2942] dark:text-white leading-[1.12]">
            Mes finances, sous contrôle.
          </h1>
          <p className="text-sm sm:text-base md:text-lg text-[#43474D] dark:text-[#C3C6CE] max-w-2xl leading-relaxed">
            Suivez avec rigueur vos portefeuilles Espèces, M-Pesa, Airtel Money, Orange Money et banque.
            Séparez vos soldes en dollars et francs congolais, gérez vos dettes, créances, budgets et
            rapports, même lorsque la connexion Internet est instable.
          </p>

          <div className="pt-1 sm:pt-2 flex flex-col sm:flex-row sm:items-center gap-4">
            <button
              type="button"
              onClick={onSignIn}
              disabled={isSigningIn}
              className="gsi-material-button w-full sm:w-auto"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 48 48"
                width="18"
                height="18"
                aria-hidden="true"
              >
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
              </svg>
              <span>{isSigningIn ? 'Connexion en cours…' : 'Se connecter avec Google'}</span>
            </button>
          </div>

          {notice && (
            <p className="text-sm text-[#BA1A1A] dark:text-[#FFB4AB]" role="alert">
              {notice}
            </p>
          )}

          <p className="text-xs text-[#74777E] dark:text-[#8D9198] max-w-xl">
            En vous connectant, vos données financières restent strictement isolées sous votre identifiant
            Google (Cloud Firestore). Les autorisations optionnelles Gmail, Google Calendar et Google Chat
            ne sont demandées que plus tard, uniquement lorsque vous choisissez de les utiliser.
          </p>
        </section>

        <aside className="lg:col-span-5 mc-view-enter min-w-0">
          <div className="rounded-3xl bg-[#0F2942] dark:bg-[#1B1C1E] border border-[#183C5E] dark:border-[#43474D] p-6 sm:p-7 md:p-8 text-white space-y-5 sm:space-y-6 shadow-md mc-card-interactive mc-hero-shimmer">
            <div>
              <h2 className="text-lg sm:text-xl font-semibold text-white">Principes de rigueur</h2>
              <p className="text-sm text-[#D1E4FF] mt-1">
                Conçu pour les réalités quotidiennes à Goma (fuseau Africa/Lubumbashi, UTC+2).
              </p>
            </div>
            <ul className="space-y-4 mc-list-stagger">
              <li className="flex items-start gap-3">
                <Wallet className="w-5 h-5 text-[#F0BF5C] shrink-0 mt-0.5 mc-float" />
                <div>
                  <div className="text-sm font-semibold">Zéro mélange de devises</div>
                  <p className="text-xs text-[#D1E4FF]/90 mt-0.5">
                    Calculs exacts en entiers : centimes pour l’USD et francs entiers pour le CDF.
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-3">
                <WifiOff className="w-5 h-5 text-[#81D7B6] shrink-0 mt-0.5" />
                <div>
                  <div className="text-sm font-semibold">Mode hors ligne réel</div>
                  <p className="text-xs text-[#D1E4FF]/90 mt-0.5">
                    Cache persistant IndexedDB et distinction claire entre soldes confirmés et en attente.
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-3">
                <FileSpreadsheet className="w-5 h-5 text-[#F0BF5C] shrink-0 mt-0.5" />
                <div>
                  <div className="text-sm font-semibold">Rapports PDF &amp; exports locaux</div>
                  <p className="text-xs text-[#D1E4FF]/90 mt-0.5">
                    Exports PDF A4, CSV UTF-8, et sauvegarde JSON contrôlée avant toute restauration.
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-[#81D7B6] shrink-0 mt-0.5" />
                <div>
                  <div className="text-sm font-semibold">Isolation privée par compte</div>
                  <p className="text-xs text-[#D1E4FF]/90 mt-0.5">
                    Aucune donnée de démonstration fictive ni accès croisé entre utilisateurs.
                  </p>
                </div>
              </li>
            </ul>
          </div>
        </aside>
      </main>

      <footer className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-5 pb-safe border-t border-[#EFEDF0] dark:border-[#292A2C] flex flex-wrap items-center justify-between gap-2 text-xs text-[#74777E] dark:text-[#8D9198]">
        <span>MyCash · Finance personnelle USD &amp; CDF</span>
        <span>Fuseau de référence : Africa/Lubumbashi (UTC+2)</span>
      </footer>
    </div>
  );
};
