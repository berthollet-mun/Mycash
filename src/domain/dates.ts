import { GOMA_TIMEZONE, PeriodKind } from './types.ts';

/**
 * Date utilities anchored to Goma timezone (Africa/Lubumbashi, UTC+2, no DST).
 * Weeks run Monday to Sunday; years run January to December.
 */

export function toGomaDateKey(isoOrDate: string | Date): string {
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: GOMA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(date); // YYYY-MM-DD
}

export function todayGomaDateKey(): string {
  return toGomaDateKey(new Date());
}

export function gomaDateTimeToIso(dateKey: string, timeHHMM = '12:00'): string {
  // Africa/Lubumbashi is fixed UTC+02:00 year-round (no daylight saving time)
  const safeTime = /^\d{2}:\d{2}$/.test(timeHHMM) ? timeHHMM : '12:00';
  return new Date(`${dateKey}T${safeTime}:00+02:00`).toISOString();
}

export function formatGomaTime(isoString: string): string {
  const d = new Date(isoString);
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: GOMA_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

export function formatDateFr(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export function formatShortDateFr(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  }).format(date);
}

export function addDays(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

export function daysBetweenInclusive(startKey: string, endKey: string): number {
  const [sy, sm, sd] = startKey.split('-').map(Number);
  const [ey, em, ed] = endKey.split('-').map(Number);
  const s = Date.UTC(sy, sm - 1, sd);
  const e = Date.UTC(ey, em - 1, ed);
  return Math.max(1, Math.round((e - s) / 86_400_000) + 1);
}

export function getPeriodRange(
  kind: Exclude<PeriodKind, 'custom'>,
  anchorDateKey: string
): { start: string; end: string } {
  const [y, m, d] = anchorDateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));

  if (kind === 'day') {
    return { start: anchorDateKey, end: anchorDateKey };
  }

  if (kind === 'week') {
    // Monday = 1 ... Sunday = 7
    const utcDay = dt.getUTCDay(); // 0 = Sun, 1 = Mon
    const offsetToMonday = utcDay === 0 ? -6 : 1 - utcDay;
    const start = addDays(anchorDateKey, offsetToMonday);
    const end = addDays(start, 6);
    return { start, end };
  }

  if (kind === 'month') {
    const start = `${y}-${String(m).padStart(2, '0')}-01`;
    const lastDay = new Date(Date.UTC(y, m, 0, 12, 0, 0)).getUTCDate();
    const end = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    return { start, end };
  }

  // year: January to December
  return { start: `${y}-01-01`, end: `${y}-12-31` };
}

export function getPreviousPeriodRange(
  kind: PeriodKind,
  startKey: string,
  endKey: string
): { start: string; end: string } {
  if (kind === 'day') {
    const prev = addDays(startKey, -1);
    return { start: prev, end: prev };
  }
  if (kind === 'week') {
    return { start: addDays(startKey, -7), end: addDays(endKey, -7) };
  }
  if (kind === 'month') {
    const [y, m] = startKey.split('-').map(Number);
    const prevMonthDate = new Date(Date.UTC(y, m - 2, 15, 12, 0, 0));
    const py = prevMonthDate.getUTCFullYear();
    const pm = prevMonthDate.getUTCMonth() + 1;
    const lastDay = new Date(Date.UTC(py, pm, 0, 12, 0, 0)).getUTCDate();
    return {
      start: `${py}-${String(pm).padStart(2, '0')}-01`,
      end: `${py}-${String(pm).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
    };
  }
  if (kind === 'year') {
    const y = Number(startKey.slice(0, 4)) - 1;
    return { start: `${y}-01-01`, end: `${y}-12-31` };
  }
  const span = daysBetweenInclusive(startKey, endKey);
  return { start: addDays(startKey, -span), end: addDays(startKey, -1) };
}

export function shiftPeriodAnchor(
  kind: Exclude<PeriodKind, 'custom'>,
  anchorDateKey: string,
  direction: -1 | 1
): string {
  const [y, m, d] = anchorDateKey.split('-').map(Number);
  if (kind === 'day') return addDays(anchorDateKey, direction);
  if (kind === 'week') return addDays(anchorDateKey, direction * 7);
  if (kind === 'month') {
    const next = new Date(Date.UTC(y, m - 1 + direction, 1, 12, 0, 0));
    const ny = next.getUTCFullYear();
    const nm = next.getUTCMonth() + 1;
    const lastDay = new Date(Date.UTC(ny, nm, 0, 12, 0, 0)).getUTCDate();
    return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, lastDay)).padStart(2, '0')}`;
  }
  return `${y + direction}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function formatPeriodLabel(
  kind: PeriodKind,
  startKey: string,
  endKey: string
): string {
  if (kind === 'day') return formatDateFr(startKey);
  if (kind === 'month') {
    const [y, m] = startKey.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, 15, 12, 0, 0));
    return new Intl.DateTimeFormat('fr-FR', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(dt);
  }
  if (kind === 'year') {
    return `Année ${startKey.slice(0, 4)}`;
  }
  return `${formatShortDateFr(startKey)} – ${formatDateFr(endKey)}`;
}
