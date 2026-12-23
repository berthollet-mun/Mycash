import { RecurringTemplate } from './types.ts';
import { addDays } from './dates.ts';

export type BillDueStatus = 'overdue' | 'today' | 'soon' | 'upcoming';
export type ReminderLeadDays = 1 | 3 | 7;

export interface BillNotificationPrefs {
  enabled: boolean;
  leadDays: ReminderLeadDays;
}

const NOTIF_PREFS_PREFIX = 'mycash_bill_notif_prefs_v1_';
const NOTIF_SENT_PREFIX = 'mycash_bill_notif_sent_v1_';

export function getFrequencyLabel(freq: RecurringTemplate['frequency']): string {
  switch (freq) {
    case 'daily':
      return 'Quotidienne';
    case 'weekly':
      return 'Hebdomadaire';
    case 'monthly':
      return 'Mensuelle';
  }
}

/**
 * Advances a YYYY-MM-DD due date to the next cycle anchored safely to UTC noon
 * so month-end dates like Jan 31 clamp cleanly to Feb 28/29.
 */
export function computeNextDueDate(
  dateKey: string,
  frequency: RecurringTemplate['frequency']
): string {
  if (frequency === 'daily') return addDays(dateKey, 1);
  if (frequency === 'weekly') return addDays(dateKey, 7);

  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const nextMonth = new Date(Date.UTC(y, m, 1, 12, 0, 0));
  const ny = nextMonth.getUTCFullYear();
  const nm = nextMonth.getUTCMonth() + 1;
  const lastDay = new Date(Date.UTC(ny, nm, 0, 12, 0, 0)).getUTCDate();
  const clampedDay = Math.min(d, lastDay);
  return `${ny}-${String(nm).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

/**
 * Signed difference in calendar days: targetDateKey - todayKey.
 * Negative = overdue, 0 = due today, positive = days remaining.
 */
export function daysUntilDate(targetDateKey: string, todayKey: string): number {
  const [ty, tm, td] = targetDateKey.split('-').map(Number);
  const [cy, cm, cd] = todayKey.split('-').map(Number);
  if (!ty || !tm || !td || !cy || !cm || !cd) return 0;
  const target = Date.UTC(ty, tm - 1, td);
  const current = Date.UTC(cy, cm - 1, cd);
  return Math.round((target - current) / 86_400_000);
}

export interface DueStatusInfo {
  status: BillDueStatus;
  daysDelta: number;
  label: string;
  isUrgent: boolean;
}

export function getDueStatus(
  nextDate: string,
  todayKey: string,
  leadDays: number = 7
): DueStatusInfo {
  const delta = daysUntilDate(nextDate, todayKey);
  if (delta < 0) {
    const abs = Math.abs(delta);
    return {
      status: 'overdue',
      daysDelta: delta,
      label: `En retard de ${abs} j`,
      isUrgent: true,
    };
  }
  if (delta === 0) {
    return {
      status: 'today',
      daysDelta: 0,
      label: 'Échéance aujourd’hui',
      isUrgent: true,
    };
  }
  if (delta <= leadDays) {
    return {
      status: 'soon',
      daysDelta: delta,
      label: `Dans ${delta} jour${delta > 1 ? 's' : ''}`,
      isUrgent: true,
    };
  }
  return {
    status: 'upcoming',
    daysDelta: delta,
    label: `Dans ${delta} j`,
    isUrgent: false,
  };
}

export interface UpcomingBillItem {
  template: RecurringTemplate;
  due: DueStatusInfo;
}

export function getUpcomingRecurringBills(
  templates: RecurringTemplate[],
  todayKey: string,
  leadDays: number = 7
): UpcomingBillItem[] {
  return templates
    .filter((t) => !t.archived)
    .map((template) => ({
      template,
      due: getDueStatus(template.nextDate, todayKey, leadDays),
    }))
    .filter((item) => item.due.isUrgent)
    .sort((a, b) => a.due.daysDelta - b.due.daysDelta);
}

/**
 * Separated monthly equivalent commitments by currency (never mixes USD & CDF).
 */
export function computeMonthlyRecurringLoad(templates: RecurringTemplate[]): {
  expenseUSD: number;
  expenseCDF: number;
  incomeUSD: number;
  incomeCDF: number;
} {
  let expenseUSD = 0;
  let expenseCDF = 0;
  let incomeUSD = 0;
  let incomeCDF = 0;

  for (const t of templates) {
    if (t.archived) continue;
    const multiplier = t.frequency === 'daily' ? 30 : t.frequency === 'weekly' ? 4 : 1;
    const monthlyMinor = t.amountMinor * multiplier;
    if (t.kind === 'expense') {
      if (t.currency === 'USD') expenseUSD += monthlyMinor;
      else expenseCDF += monthlyMinor;
    } else {
      if (t.currency === 'USD') incomeUSD += monthlyMinor;
      else incomeCDF += monthlyMinor;
    }
  }

  return { expenseUSD, expenseCDF, incomeUSD, incomeCDF };
}

export function loadBillNotificationPrefs(uid: string | null | undefined): BillNotificationPrefs {
  if (!uid || typeof window === 'undefined') {
    return { enabled: false, leadDays: 7 };
  }
  try {
    const raw = window.localStorage.getItem(`${NOTIF_PREFS_PREFIX}${uid}`);
    if (!raw) return { enabled: false, leadDays: 7 };
    const parsed = JSON.parse(raw) as Partial<BillNotificationPrefs>;
    const leadDays: ReminderLeadDays =
      parsed.leadDays === 1 || parsed.leadDays === 3 || parsed.leadDays === 7
        ? parsed.leadDays
        : 7;
    return {
      enabled: Boolean(parsed.enabled),
      leadDays,
    };
  } catch {
    return { enabled: false, leadDays: 7 };
  }
}

export function saveBillNotificationPrefs(uid: string, prefs: BillNotificationPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${NOTIF_PREFS_PREFIX}${uid}`, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

export function isBrowserNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isBrowserNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

/**
 * Triggers at most one browser notification per bill/day when permission is granted.
 */
export function maybeSendUpcomingBillNotifications(
  uid: string,
  upcoming: UpcomingBillItem[],
  todayKey: string
): void {
  if (
    !isBrowserNotificationSupported() ||
    Notification.permission !== 'granted' ||
    upcoming.length === 0
  ) {
    return;
  }

  const key = `${NOTIF_SENT_PREFIX}${uid}_${todayKey}`;
  try {
    const raw = window.localStorage.getItem(key);
    const alreadySent = new Set<string>(raw ? (JSON.parse(raw) as string[]) : []);
    const fresh = upcoming.filter((item) => !alreadySent.has(item.template.id));
    if (fresh.length === 0) return;

    const title =
      fresh.length === 1
        ? `Échéance MyCash : ${fresh[0].template.title}`
        : `${fresh.length} échéances MyCash à venir`;
    const body =
      fresh.length === 1
        ? `${fresh[0].due.label} · pensez à enregistrer cette opération.`
        : fresh
            .slice(0, 3)
            .map((i) => `${i.template.title} (${i.due.label})`)
            .join(' · ');

    new Notification(title, {
      body,
      icon: '/icons/icon-192.png',
      tag: `mycash-bills-${todayKey}`,
    });

    for (const item of fresh) alreadySent.add(item.template.id);
    window.localStorage.setItem(key, JSON.stringify([...alreadySent]));
  } catch {
    // Silent fallback if browser restricts direct Notification constructor (e.g. mobile SW-only contexts)
  }
}
