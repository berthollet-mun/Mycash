export type PinLength = 4 | 6;
export type AutoLockMinutes = 0 | 1 | 5 | 15;

export interface AppLockConfig {
  version: 1;
  uid: string;
  enabled: boolean;
  pinLength: PinLength;
  saltHex: string;
  hashHex: string;
  iterations: number;
  biometricEnabled: boolean;
  credentialIdB64: string | null;
  autoLockMinutes: AutoLockMinutes;
  updatedAt: string;
}

export interface LockoutState {
  failedAttempts: number;
  lockoutUntil: number;
}

const STORAGE_PREFIX = 'mycash_applock_v1_';
const LOCKOUT_PREFIX = 'mycash_applock_attempts_v1_';
const BACKGROUND_PREFIX = 'mycash_applock_bg_v1_';
const PBKDF2_ITERATIONS = 100_000;
const MAX_FREE_ATTEMPTS = 5;
const BASE_LOCKOUT_MS = 30_000;
const MAX_LOCKOUT_MS = 5 * 60_000;

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const len = Math.floor(clean.length / 2);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  const binary = atob(padded);
  const buffer = new ArrayBuffer(binary.length);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function storageKey(prefix: string, uid: string): string {
  return `${prefix}${uid}`;
}

export function loadAppLock(uid: string | null | undefined): AppLockConfig | null {
  if (!uid || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(storageKey(STORAGE_PREFIX, uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AppLockConfig>;
    if (
      parsed.version !== 1 ||
      parsed.uid !== uid ||
      typeof parsed.enabled !== 'boolean' ||
      (parsed.pinLength !== 4 && parsed.pinLength !== 6) ||
      typeof parsed.saltHex !== 'string' ||
      typeof parsed.hashHex !== 'string' ||
      typeof parsed.iterations !== 'number'
    ) {
      return null;
    }
    return {
      version: 1,
      uid,
      enabled: parsed.enabled,
      pinLength: parsed.pinLength,
      saltHex: parsed.saltHex,
      hashHex: parsed.hashHex,
      iterations: parsed.iterations,
      biometricEnabled: Boolean(parsed.biometricEnabled && parsed.credentialIdB64),
      credentialIdB64: typeof parsed.credentialIdB64 === 'string' ? parsed.credentialIdB64 : null,
      autoLockMinutes:
        parsed.autoLockMinutes === 0 ||
        parsed.autoLockMinutes === 1 ||
        parsed.autoLockMinutes === 5 ||
        parsed.autoLockMinutes === 15
          ? parsed.autoLockMinutes
          : 1,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveAppLock(uid: string, config: AppLockConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey(STORAGE_PREFIX, uid), JSON.stringify(config));
  } catch {
    throw new Error('Impossible d’enregistrer les paramètres de verrouillage sur cet appareil.');
  }
}

export function clearAppLock(uid: string | null | undefined): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(storageKey(STORAGE_PREFIX, uid));
    window.localStorage.removeItem(storageKey(LOCKOUT_PREFIX, uid));
    window.localStorage.removeItem(storageKey(BACKGROUND_PREFIX, uid));
  } catch {
    // ignore storage errors
  }
}

export function isValidPinFormat(pin: string, length?: PinLength): boolean {
  if (length) {
    return new RegExp(`^\\d{${length}}$`).test(pin);
  }
  return /^\d{4}$|^\d{6}$/.test(pin);
}

/**
 * Derive a salted PBKDF2-SHA-256 digest so the PIN is never stored in plaintext.
 */
export async function hashPin(
  pin: string,
  saltHex?: string,
  iterations = PBKDF2_ITERATIONS
): Promise<{ saltHex: string; hashHex: string; iterations: number }> {
  const saltBytes = saltHex ? hexToBytes(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const saltBuffer = new Uint8Array(saltBytes).buffer;
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(pin),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBuffer,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return {
    saltHex: bytesToHex(saltBytes),
    hashHex: bytesToHex(new Uint8Array(derivedBits)),
    iterations,
  };
}

export async function verifyPin(pin: string, config: AppLockConfig): Promise<boolean> {
  if (!isValidPinFormat(pin, config.pinLength)) return false;
  try {
    const derived = await hashPin(pin, config.saltHex, config.iterations);
    return timingSafeEqualHex(derived.hashHex, config.hashHex);
  } catch {
    return false;
  }
}

export function getLockoutState(uid: string): LockoutState {
  if (typeof window === 'undefined') return { failedAttempts: 0, lockoutUntil: 0 };
  try {
    const raw = window.localStorage.getItem(storageKey(LOCKOUT_PREFIX, uid));
    if (!raw) return { failedAttempts: 0, lockoutUntil: 0 };
    const parsed = JSON.parse(raw) as Partial<LockoutState>;
    const failedAttempts = typeof parsed.failedAttempts === 'number' ? parsed.failedAttempts : 0;
    const lockoutUntil = typeof parsed.lockoutUntil === 'number' ? parsed.lockoutUntil : 0;
    return { failedAttempts, lockoutUntil };
  } catch {
    return { failedAttempts: 0, lockoutUntil: 0 };
  }
}

export function recordFailedAttempt(uid: string): LockoutState {
  const current = getLockoutState(uid);
  const failedAttempts = current.failedAttempts + 1;
  let lockoutUntil = 0;
  if (failedAttempts >= MAX_FREE_ATTEMPTS) {
    const exponent = Math.min(failedAttempts - MAX_FREE_ATTEMPTS, 4);
    const duration = Math.min(BASE_LOCKOUT_MS * Math.pow(2, exponent), MAX_LOCKOUT_MS);
    lockoutUntil = Date.now() + duration;
  }
  const next: LockoutState = { failedAttempts, lockoutUntil };
  try {
    window.localStorage.setItem(storageKey(LOCKOUT_PREFIX, uid), JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function clearFailedAttempts(uid: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(storageKey(LOCKOUT_PREFIX, uid));
  } catch {
    // ignore
  }
}

export function saveLastBackgroundAt(uid: string, timestamp = Date.now()): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey(BACKGROUND_PREFIX, uid), String(timestamp));
  } catch {
    // ignore
  }
}

export function shouldAutoLock(uid: string, autoLockMinutes: AutoLockMinutes): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(storageKey(BACKGROUND_PREFIX, uid));
    if (!raw) return false;
    const lastBg = Number(raw);
    if (!Number.isFinite(lastBg) || lastBg <= 0) return false;
    const elapsedMs = Date.now() - lastBg;
    if (autoLockMinutes === 0) return elapsedMs >= 1500;
    return elapsedMs >= autoLockMinutes * 60_000;
  } catch {
    return false;
  }
}

export function clearLastBackgroundAt(uid: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(storageKey(BACKGROUND_PREFIX, uid));
  } catch {
    // ignore
  }
}

/**
 * Checks whether the current browser/device supports built-in biometric verification
 * (Touch ID, Face ID, Android Fingerprint, Windows Hello) via WebAuthn.
 */
export async function isBiometricAvailable(): Promise<boolean> {
  if (
    typeof window === 'undefined' ||
    !window.isSecureContext ||
    !window.PublicKeyCredential ||
    typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function'
  ) {
    return false;
  }
  try {
    return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

function mapWebAuthnError(err: unknown): string {
  const name = err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError') {
    return 'Vérification biométrique annulée ou non autorisée par l’appareil.';
  }
  if (name === 'SecurityError') {
    return 'La biométrie nécessite une fenêtre dédiée sécurisée (HTTPS). Utilisez le code PIN.';
  }
  if (name === 'NotSupportedError') {
    return 'La biométrie n’est pas disponible sur ce navigateur.';
  }
  return 'Échec de la vérification biométrique. Utilisez votre code PIN.';
}

/**
 * Enrolls a platform biometric authenticator bound to this device and origin.
 */
export async function enrollBiometric(uid: string, displayName: string): Promise<string> {
  const available = await isBiometricAvailable();
  if (!available) {
    throw new Error('Aucun capteur biométrique compatible n’a été détecté sur cet appareil.');
  }
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const userIdBytes = new TextEncoder().encode(uid.slice(0, 64));

  try {
    const credential = (await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: {
          name: 'MyCash',
        },
        user: {
          id: userIdBytes,
          name: displayName.slice(0, 64) || 'Utilisateur MyCash',
          displayName: displayName.slice(0, 64) || 'Utilisateur MyCash',
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 }, // ES256
          { type: 'public-key', alg: -257 }, // RS256
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred',
        },
        timeout: 60_000,
        attestation: 'none',
      },
    })) as PublicKeyCredential | null;

    if (!credential) {
      throw new Error('Enregistrement biométrique annulé.');
    }
    return bytesToBase64Url(new Uint8Array(credential.rawId));
  } catch (err) {
    throw new Error(mapWebAuthnError(err));
  }
}

/**
 * Requests device biometric verification against the enrolled platform credential.
 */
export async function verifyBiometric(credentialIdB64: string): Promise<boolean> {
  if (!credentialIdB64) return false;
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  try {
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        allowCredentials: [
          {
            id: base64UrlToBytes(credentialIdB64),
            type: 'public-key',
          },
        ],
        userVerification: 'required',
        timeout: 60_000,
      },
    });
    return Boolean(assertion);
  } catch (err) {
    throw new Error(mapWebAuthnError(err));
  }
}

export function getAutoLockLabel(minutes: AutoLockMinutes): string {
  switch (minutes) {
    case 0:
      return 'Immédiatement';
    case 1:
      return 'Après 1 minute';
    case 5:
      return 'Après 5 minutes';
    case 15:
      return 'Après 15 minutes';
  }
}
