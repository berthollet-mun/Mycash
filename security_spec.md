# Spécification de sécurité Firestore — MyCash

## 1. Invariants de données
- Isolation stricte par UID : toute donnée appartient à `/users/{userId}/...` et ne peut être lue ni modifiée que par `request.auth.uid == userId` avec e-mail vérifié pour les écritures.
- Aucune donnée publique : règle catch-all `allow read, write: if false;` en tête de fichier.
- Montants en entiers strictement positifs (`amountMinor`, `principalMinor`, `limitMinor`, `targetMinor`, `rateScaled`), devises limitées à `['USD', 'CDF']`.
- Champs immuables (`id`, `uid`, `createdAt`, `currency` des portefeuilles/transactions/dettes) protégés contre toute mutation après création.
- Journaux d'audit (`audit_logs`) en ajout seul : aucune mise à jour ni suppression autorisée depuis le client.
- Les requêtes `list` vérifient systématiquement `resource.data.uid == request.auth.uid`.

## 2. Les 12 charges malveillantes (« Dirty Dozen ») bloquées par les règles
1. Lecture croisée : `UID_B` tente `GET /users/UID_A/transactions/t1` -> **REFUSÉ** (`isOwner`).
2. Liste sans filtre propriétaire : `UID_B` tente `LIST /users/UID_A/wallets` -> **REFUSÉ** (`resource.data.uid == request.auth.uid`).
3. Écriture sans authentification : requête anonyme sur `/users/UID_A/wallets/w1` -> **REFUSÉ** (`request.auth != null`).
4. Usurpation d'UID : `UID_A` crée une transaction avec `uid: "UID_B"` -> **REFUSÉ** (`data.uid == userId`).
5. Champ fantôme (« Shadow Field ») : ajout de `isAdmin: true` ou `verified: true` dans un portefeuille -> **REFUSÉ** (`keys().hasOnly(...)`).
6. Empoisonnement d'ID : création avec ID de 500 caractères ou caractères invalides -> **REFUSÉ** (`isValidId`).
7. Montant négatif ou nul : transaction avec `amountMinor: -100` ou `0` -> **REFUSÉ** (`amountMinor > 0`).
8. Devise invalide : portefeuille avec `currency: "EUR"` -> **REFUSÉ** (`currency in ['USD', 'CDF']`).
9. Mutation de devise : `UPDATE` changeant `wallet.currency` de `USD` à `CDF` -> **REFUSÉ** (`affectedKeys().hasOnly(...)`).
10. Altération d'une opération annulée : `UPDATE` sur une transaction déjà `status == 'cancelled'` -> **REFUSÉ** (verrouillage d'état terminal).
11. Altération du journal d'audit : `UPDATE` ou `DELETE` sur `/users/UID_A/audit_logs/l1` -> **REFUSÉ** (`allow update, delete: if false`).
12. Chaîne de texte géante (Denial of Wallet) : `note` de 50 000 caractères -> **REFUSÉ** (`size() <= 500`).
