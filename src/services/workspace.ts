import { FIREBASE_PROJECT_ID, getWorkspaceAccessToken } from '../firebase/firebase.ts';
import { formatPeriodLabel } from '../domain/dates.ts';
import { formatMoney } from '../domain/money.ts';
import { Debt, FinancialReport } from '../domain/types.ts';

export class WorkspaceAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkspaceAuthError';
  }
}

export class ChatAppNotConfiguredError extends Error {
  consoleUrl: string;
  constructor(message: string) {
    super(message);
    this.name = 'ChatAppNotConfiguredError';
    this.consoleUrl = `https://console.cloud.google.com/apis/api/chat.googleapis.com/hangouts-chat?project=${FIREBASE_PROJECT_ID}`;
  }
}

function requireToken(): string {
  const token = getWorkspaceAccessToken();
  if (!token) {
    throw new WorkspaceAuthError(
      'Autorisation Google Workspace expirée ou manquante. Reconnectez-vous avec Google pour utiliser Gmail, Calendar ou Chat.'
    );
  }
  return token;
}

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeMimeHeader(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

export function buildReportEmailText(report: FinancialReport, ownerName: string): {
  subject: string;
  bodyText: string;
} {
  const periodLabel = formatPeriodLabel(report.periodKind, report.periodStart, report.periodEnd);
  const subject = `MyCash — Rapport ${periodLabel}`;
  const lines = [
    `Bonjour ${ownerName},`,
    '',
    `Voici votre rapport financier MyCash (${periodLabel}, fuseau Africa/Lubumbashi).`,
    '',
    '--- SOLDES DE CLÔTURE ---',
    `USD : ${formatMoney(report.closingBalance.USD, 'USD')}`,
    `CDF : ${formatMoney(report.closingBalance.CDF, 'CDF')}`,
    '',
    '--- REVENUS & DÉPENSES ---',
    `Revenus USD : ${formatMoney(report.income.USD, 'USD')}`,
    `Dépenses USD : ${formatMoney(report.expense.USD, 'USD')}`,
    `Flux net USD : ${formatMoney(report.netCashflow.USD, 'USD', { signed: true })}`,
    `Revenus CDF : ${formatMoney(report.income.CDF, 'CDF')}`,
    `Dépenses CDF : ${formatMoney(report.expense.CDF, 'CDF')}`,
    `Flux net CDF : ${formatMoney(report.netCashflow.CDF, 'CDF', { signed: true })}`,
    '',
    '--- DETTES & CRÉANCES OUVERTES ---',
    `Je dois : ${formatMoney(report.openDebtsIOwe.USD, 'USD')} · ${formatMoney(report.openDebtsIOwe.CDF, 'CDF')}`,
    `On me doit : ${formatMoney(report.openReceivables.USD, 'USD')} · ${formatMoney(report.openReceivables.CDF, 'CDF')}`,
    '',
    `Nombre d'opérations validées : ${report.transactionCount}`,
    report.hasPendingSync
      ? 'Attention : certaines opérations étaient en attente de synchronisation.'
      : 'État : synchronisé.',
    '',
    'MyCash — Mes finances, sous contrôle.',
  ];
  return { subject, bodyText: lines.join('\r\n') };
}

/**
 * Send a consented report email using Gmail API (gmail.send scope only).
 */
export async function sendReportViaGmail(params: {
  toEmail: string;
  subject: string;
  bodyText: string;
}): Promise<{ id: string }> {
  const token = requireToken();
  const safeTo = params.toEmail.trim();
  if (!safeTo || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(safeTo)) {
    throw new Error('Adresse e-mail de destination invalide.');
  }

  const rawMessage = [
    `To: ${safeTo}`,
    `Subject: ${encodeMimeHeader(params.subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    params.bodyText,
  ].join('\r\n');

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw: toBase64Url(rawMessage) }),
  });

  if (res.status === 401) {
    throw new WorkspaceAuthError('Session Gmail expirée. Reconnectez-vous avec Google.');
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Échec d'envoi Gmail (${res.status}) : ${errText.slice(0, 200)}`);
  }
  const data = (await res.json()) as { id: string };
  return { id: data.id };
}

/**
 * Create a debt/receivable due-date reminder in Google Calendar.
 */
export async function createDebtCalendarReminder(debt: Debt): Promise<{ eventId: string; htmlLink: string }> {
  const token = requireToken();
  if (!debt.dueAt) {
    throw new Error('Aucune date d’échéance définie pour ce dossier.');
  }

  const directionLabel = debt.direction === 'i_owe' ? 'Dette à régler' : 'Créance à encaisser';
  const amountLabel = formatMoney(debt.principalMinor, debt.currency);

  const eventPayload = {
    summary: `MyCash — ${directionLabel} : ${debt.contactName} (${amountLabel})`,
    description: [
      `Suivi MyCash`,
      `Direction : ${directionLabel}`,
      `Contact : ${debt.contactName}`,
      `Principal : ${amountLabel}`,
      debt.reason ? `Motif : ${debt.reason}` : '',
      debt.note ? `Note : ${debt.note}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    start: { dateTime: `${debt.dueAt}T09:00:00+02:00`, timeZone: 'Africa/Lubumbashi' },
    end: { dateTime: `${debt.dueAt}T09:30:00+02:00`, timeZone: 'Africa/Lubumbashi' },
    reminders: {
      useDefault: false,
      overrides: [
        { method: 'popup', minutes: 1440 },
        { method: 'popup', minutes: 60 },
      ],
    },
  };

  const res = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(eventPayload),
  });

  if (res.status === 401) {
    throw new WorkspaceAuthError('Session Google Calendar expirée. Reconnectez-vous avec Google.');
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Erreur Google Calendar (${res.status}) : ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as { id: string; htmlLink?: string };
  return { eventId: data.id, htmlLink: data.htmlLink || '' };
}

export interface ChatSpace {
  name: string;
  displayName?: string;
  spaceType?: string;
}

/**
 * List available Google Chat spaces (requires Workspace Business/Enterprise + Chat app configured).
 */
export async function listGoogleChatSpaces(): Promise<ChatSpace[]> {
  const token = requireToken();
  const res = await fetch('https://chat.googleapis.com/v1/spaces?pageSize=25', {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (res.status === 401) {
    throw new WorkspaceAuthError('Session Google Chat expirée. Reconnectez-vous avec Google.');
  }
  if (res.status === 404) {
    const msg = await res.text();
    throw new ChatAppNotConfiguredError(
      msg.includes('Chat app not found')
        ? 'Application Google Chat non configurée dans Google Cloud Console (requis avec un compte Workspace Business/Enterprise).'
        : `Google Chat indisponible (404) : ${msg.slice(0, 200)}`
    );
  }
  if (!res.ok) {
    const msg = await res.text();
    throw new Error(`Erreur Google Chat (${res.status}) : ${msg.slice(0, 200)}`);
  }
  const data = (await res.json()) as { spaces?: ChatSpace[] };
  return data.spaces ?? [];
}

export async function postMessageToGoogleChat(spaceName: string, text: string): Promise<{ name: string }> {
  const token = requireToken();
  const res = await fetch(`https://chat.googleapis.com/v1/${spaceName}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ text }),
  });

  if (res.status === 401) {
    throw new WorkspaceAuthError('Session Google Chat expirée. Reconnectez-vous avec Google.');
  }
  if (res.status === 404) {
    throw new ChatAppNotConfiguredError(
      'Application Google Chat non configurée dans Google Cloud Console.'
    );
  }
  if (!res.ok) {
    const msg = await res.text();
    throw new Error(`Échec d'envoi Google Chat (${res.status}) : ${msg.slice(0, 200)}`);
  }
  return (await res.json()) as { name: string };
}
