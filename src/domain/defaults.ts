import { CategoryType, WalletType } from './types.ts';

export interface DefaultCategorySeed {
  id: string;
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
}

export const DEFAULT_CATEGORIES: DefaultCategorySeed[] = [
  // Dépenses
  { id: 'cat_alimentation', name: 'Alimentation', type: 'expense', icon: 'Utensils', color: '#1B7A5E' },
  { id: 'cat_transport', name: 'Transport', type: 'expense', icon: 'Car', color: '#0F2942' },
  { id: 'cat_telecom', name: 'Internet & Téléphone', type: 'expense', icon: 'Wifi', color: '#2563EB' },
  { id: 'cat_loyer', name: 'Loyer & Logement', type: 'expense', icon: 'Home', color: '#7B5900' },
  { id: 'cat_sante', name: 'Santé', type: 'expense', icon: 'HeartPulse', color: '#BA1A1A' },
  { id: 'cat_formation', name: 'Formation', type: 'expense', icon: 'GraduationCap', color: '#0D9488' },
  { id: 'cat_informatique', name: 'Informatique', type: 'expense', icon: 'Laptop', color: '#334155' },
  { id: 'cat_famille', name: 'Famille', type: 'expense', icon: 'Users', color: '#9333EA' },
  { id: 'cat_offrandes', name: 'Offrandes & Dons', type: 'expense', icon: 'HandHeart', color: '#C89B3C' },
  { id: 'cat_loisirs', name: 'Loisirs', type: 'expense', icon: 'Coffee', color: '#D97706' },
  { id: 'cat_pro', name: 'Activité professionnelle', type: 'expense', icon: 'Briefcase', color: '#1E3A5F' },
  { id: 'cat_abonnements', name: 'Abonnements', type: 'expense', icon: 'Repeat', color: '#475569' },
  { id: 'cat_frais', name: 'Frais bancaires & Mobile Money', type: 'expense', icon: 'Percent', color: '#9F1239' },
  { id: 'cat_autres_dep', name: 'Autres dépenses', type: 'expense', icon: 'MoreHorizontal', color: '#64748B' },
  // Revenus
  { id: 'cat_salaire', name: 'Salaire', type: 'income', icon: 'Wallet', color: '#1B7A5E' },
  { id: 'cat_prestations', name: 'Prestations & Design/Dev', type: 'income', icon: 'Code2', color: '#0F2942' },
  { id: 'cat_client', name: 'Paiement client', type: 'income', icon: 'Receipt', color: '#00513C' },
  { id: 'cat_don_recu', name: 'Don reçu', type: 'income', icon: 'Gift', color: '#C89B3C' },
  { id: 'cat_autres_rev', name: 'Autres revenus', type: 'income', icon: 'PlusCircle', color: '#475569' },
];

export const WALLET_TYPE_LABELS: Record<WalletType, string> = {
  cash: 'Espèces',
  airtel_money: 'Airtel Money',
  orange_money: 'Orange Money',
  mpesa: 'M-Pesa',
  bank: 'Banque',
  savings: 'Épargne',
  other: 'Autre portefeuille',
};

export const WALLET_TYPES: WalletType[] = [
  'cash',
  'mpesa',
  'airtel_money',
  'orange_money',
  'bank',
  'savings',
  'other',
];
