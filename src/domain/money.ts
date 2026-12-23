import { CurrencyCode, ExchangeRate, LIMITS, RATE_SCALE } from './types.ts';

/**
 * Exact integer-based monetary helpers.
 * - USD is stored as integer cents (1 USD = 100 minor units).
 * - CDF is stored as integer Congolese francs (1 CDF = 1 minor unit).
 * - Exchange rates are stored as integer scaled CDF per 1 USD (scale = 10,000).
 * No floating-point arithmetic is used in balance or conversion totals.
 */

export function parseAmountToMinor(rawInput: string, currency: CurrencyCode): number | null {
  const cleaned = rawInput.trim().replace(/\s+/g, '').replace(',', '.');
  if (!cleaned) return null;
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;

  const [intPart, fracPart = ''] = cleaned.split('.');

  if (currency === 'CDF') {
    if (fracPart.length > 0 && !/^0+$/.test(fracPart)) {
      return null; // CDF uses whole francs initially
    }
    const value = Number(intPart);
    if (!Number.isSafeInteger(value) || value <= 0 || value > LIMITS.MAX_CDF_MINOR) {
      return null;
    }
    return value;
  }

  // USD: up to 2 decimal places
  if (fracPart.length > 2) return null;
  const paddedFrac = fracPart.padEnd(2, '0');
  const cents = Number(intPart) * 100 + Number(paddedFrac);
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents > LIMITS.MAX_USD_MINOR) {
    return null;
  }
  return cents;
}

/**
 * Parse an opening balance that allows 0 (non-negative).
 */
export function parseNonNegativeAmountToMinor(
  rawInput: string,
  currency: CurrencyCode
): number | null {
  const trimmed = rawInput.trim();
  if (trimmed === '' || trimmed === '0' || trimmed === '0.00' || trimmed === '0,00') {
    return 0;
  }
  return parseAmountToMinor(trimmed, currency);
}

/**
 * Parse CDF-per-1-USD manual exchange rate to scaled integer (scale = 10,000).
 */
export function parseRateToScaled(rawInput: string): number | null {
  const cleaned = rawInput.trim().replace(/\s+/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,4})?$/.test(cleaned)) return null;
  const [intPart, fracPart = ''] = cleaned.split('.');
  const scaled = Number(intPart) * RATE_SCALE + Number(fracPart.padEnd(4, '0'));
  if (!Number.isSafeInteger(scaled) || scaled <= 0 || scaled > LIMITS.MAX_RATE_SCALED) {
    return null;
  }
  return scaled;
}

export function formatRateScaled(rateScaled: number): string {
  const intPart = Math.floor(rateScaled / RATE_SCALE);
  const fracPart = Math.abs(rateScaled % RATE_SCALE);
  const intStr = intPart.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  if (fracPart === 0) return `${intStr} CDF`;
  const fracStr = fracPart.toString().padStart(4, '0').replace(/0+$/, '');
  return `${intStr},${fracStr} CDF`;
}

export function rateScaledToInput(rateScaled: number): string {
  const intPart = Math.floor(rateScaled / RATE_SCALE);
  const fracPart = Math.abs(rateScaled % RATE_SCALE);
  if (fracPart === 0) return String(intPart);
  return `${intPart}.${fracPart.toString().padStart(4, '0').replace(/0+$/, '')}`;
}

export function minorToInputString(minor: number, currency: CurrencyCode): string {
  if (currency === 'CDF') return String(Math.round(minor));
  const abs = Math.abs(Math.round(minor));
  const dollars = Math.floor(abs / 100);
  const cents = abs % 100;
  const sign = minor < 0 ? '-' : '';
  return `${sign}${dollars}.${cents.toString().padStart(2, '0')}`;
}

export function formatMoney(
  minor: number,
  currency: CurrencyCode,
  options?: { signed?: boolean; compact?: boolean }
): string {
  const safeMinor = Math.trunc(minor);
  const isNeg = safeMinor < 0;
  const abs = Math.abs(safeMinor);

  const prefix = isNeg ? '−' : options?.signed && safeMinor > 0 ? '+' : '';

  if (currency === 'CDF') {
    const formatted = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return `${prefix}${formatted} FC`;
  }

  const dollars = Math.floor(abs / 100);
  const cents = abs % 100;
  const dollarStr = dollars.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  if (options?.compact && cents === 0) {
    return `${prefix}${dollarStr} USD`;
  }
  return `${prefix}${dollarStr},${cents.toString().padStart(2, '0')} USD`;
}

/**
 * Divide BigInt numerator by positive BigInt denominator using HALF_UP rounding.
 */
function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new Error('Invalid denominator for HALF_UP rounding');
  const isNegative = numerator < 0n;
  const absNum = isNegative ? -numerator : numerator;
  const quotient = absNum / denominator;
  const remainder = absNum % denominator;
  const rounded = remainder * 2n >= denominator ? quotient + 1n : quotient;
  return isNegative ? -rounded : rounded;
}

/**
 * Convert USD minor (cents) to CDF minor (whole francs) using exact scaled rate.
 * Formula: cdf = round_half_up(usdCents * rateScaled / (100 * RATE_SCALE))
 */
export function convertUsdToCdfMinor(usdCents: number, rateScaled: number): number {
  if (rateScaled <= 0) throw new Error('Taux de change invalide');
  const num = BigInt(Math.trunc(usdCents)) * BigInt(Math.trunc(rateScaled));
  const den = 100n * BigInt(RATE_SCALE);
  return Number(divRoundHalfUp(num, den));
}

/**
 * Convert CDF minor (whole francs) to USD minor (cents) using exact scaled rate.
 * Formula: usdCents = round_half_up(cdfFrancs * 100 * RATE_SCALE / rateScaled)
 */
export function convertCdfToUsdMinor(cdfFrancs: number, rateScaled: number): number {
  if (rateScaled <= 0) throw new Error('Taux de change invalide');
  const num = BigInt(Math.trunc(cdfFrancs)) * 100n * BigInt(RATE_SCALE);
  const den = BigInt(Math.trunc(rateScaled));
  return Number(divRoundHalfUp(num, den));
}

export function getLatestExchangeRate(rates: ExchangeRate[]): ExchangeRate | null {
  if (rates.length === 0) return null;
  const sorted = [...rates].sort((a, b) => {
    const cmp = b.effectiveAt.localeCompare(a.effectiveAt);
    return cmp !== 0 ? cmp : b.createdAt.localeCompare(a.createdAt);
  });
  return sorted[0];
}
