# MyCash — Mes finances, sous contrôle.

Application web progressive (PWA) en français dédiée à la gestion financière personnelle multi-devises (**USD** et **CDF**), conçue initialement pour Goma en RDC (fuseau `Africa/Lubumbashi`, UTC+2).

## Fonctionnalités principales

- **Multi-devises exact (entiers)** : USD stockés en centimes entiers, CDF stockés en francs entiers. Les deux devises ne sont jamais additionnées sans taux manuel explicite (`RATE_SCALE = 10000`, arrondi `HALF_UP` en `BigInt`).
- **Portefeuilles** : Espèces, M-Pesa, Airtel Money, Orange Money, Banque, Épargne et Autre. Chaque portefeuille est mono-devise avec solde d’ouverture séparé des revenus.
- **Opérations & traçabilité** : dépenses, revenus, transferts internes atomiques, opérations de change USD/CDF, frais séparés, annulations traçables (motif + journal d’audit).
- **Dettes & créances** : emprunts (« Je dois »), prêts (« On me doit »), achats à crédit comptabilisés une seule fois en dépense, remboursements partiels validés, rappels **Google Calendar**.
- **Budgets & objectifs d’épargne** : plafonds par période (jour, semaine lun–dim, mois, année jan–déc), alertes configurables (80 % / 100 %), contributions d’épargne exclues des dépenses.
- **Rapports & exports** : PDF A4 (`jsPDF` + `jspdf-autotable`), CSV UTF-8 (BOM, séparateur `;`), sauvegarde/restauration JSON contrôlée avec aperçu sans doublon.
- **Hors ligne & PWA** : cache persistant IndexedDB multi-onglets, distinction entre soldes confirmés et opérations en attente de synchronisation, manifeste installable.
- **Intégrations Google Workspace** : envoi de résumé par **Gmail**, rappels **Google Calendar**, partage sur **Google Chat** (jetons OAuth conservés uniquement en mémoire).
- **MyCash Assistant (optionnel)** : analyse de texte libre, lecture de reçu et synthèse chiffrée via le serveur Express et le modèle gratuit `gemini-helium` (aucune écriture automatique).

## Démarrage local

```bash
npm install
npm test        # Exécute les tests unitaires du moteur financier
npm run dev     # Démarre le serveur Express + Vite sur le port 3000
npm run build   # Construit l'application et le service worker PWA
```

## Variables d’environnement

Définissez les variables côté serveur (voir `.env.example`) :

- `GEMINI_API_KEY` *(optionnel)* : active les endpoints serveur `/api/ai/*` (`gemini-helium`). Ne placez jamais cette clé côté client.
- `APP_URL` : URL publique HTTPS de l’application déployée.

## Configuration Firebase

- **Projet Firebase** : `halogen-waters-7lsxp`
- **Base Firestore** : `ai-studio-5d66a890-4949-4b4b-8289-c570371c8688`
- **Isolation** : toutes les données sont isolées sous `users/{uid}/...` avec des règles `firestore.rules` validées par ESLint et déployées.
- **Recommandation** : relisez attentivement `firestore.rules` et `security_spec.md` avant tout partage à grande échelle.

## Prérequis Google Auth & Workspace

La connexion initiale à MyCash utilise uniquement l’authentification Google de base (profil / e-mail), afin d’éviter l’écran d’avertissement « Google n’a pas validé cette appli » au lancement.

Les autorisations OAuth optionnelles ci-dessous ne sont demandées **qu’au moment où vous utilisez explicitement** Gmail, Google Calendar ou Google Chat :
- `https://www.googleapis.com/auth/gmail.send`
- `https://www.googleapis.com/auth/calendar.events`
- `https://www.googleapis.com/auth/chat.spaces.readonly`
- `https://www.googleapis.com/auth/chat.messages.create`

**Mode test Google OAuth** : tant que le projet Google Cloud (`halogen-waters-7lsxp`) n’est pas publié et vérifié par Google, l’écran « Google n’a pas validé cette appli » peut encore apparaître uniquement lors de l’activation de Gmail, Calendar ou Chat (cliquez sur **Continuer** si vous faites confiance à l’application). Pour le faire disparaître définitivement pour tous les utilisateurs, publiez l’écran de consentement OAuth et soumettez la vérification dans Google Cloud Console.

**Important pour Google Chat** : l’API Google Chat nécessite un compte **Google Workspace Business/Enterprise** (les comptes personnels `@gmail.com` ne sont pas pris en charge par l’API) ainsi qu’une activation ponctuelle de l’application Chat dans Google Cloud Console :
`https://console.cloud.google.com/apis/api/chat.googleapis.com/hangouts-chat?project=halogen-waters-7lsxp`

## Déploiement HTTPS & PWA

1. Exécutez `npm run build` pour générer le dossier `dist/` avec le service worker Workbox (`vite-plugin-pwa`).
2. Déployez derrière HTTPS (`npm start` lance `node server.ts` sur le port 3000).
3. Vérifiez que le domaine HTTPS est autorisé dans **Firebase Authentication → Authorized domains**.
4. Sur Android/Desktop Chrome/Edge, le bouton **Installer MyCash** apparaît automatiquement ; sur iOS Safari, utilisez **Partager → Sur l’écran d’accueil**.

## Limites connues

- Les appels Google Workspace (Gmail, Calendar, Chat) et MyCash Assistant nécessitent une connexion Internet active.
- Les jetons d’accès Google Workspace sont conservés uniquement en mémoire ; après rechargement de la page, une reconnexion rapide peut être demandée avant l’envoi d’un e-mail, rappel ou message Chat.
- Les suppressions définitives sur les collections financières sensibles sont désactivées côté client et côté règles Firestore afin de préserver la traçabilité d’audit.
