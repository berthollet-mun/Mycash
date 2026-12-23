import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  User,
  getAuth,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  clearIndexedDbPersistence,
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
} from 'firebase/firestore';
import firebaseConfigJson from '../../firebase-applet-config.json';

interface ExtendedFirebaseConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId?: string;
  storageBucket: string;
  messagingSenderId: string;
  measurementId?: string;
  oAuthClientId?: string;
}

const firebaseConfig = firebaseConfigJson as ExtendedFirebaseConfig;

// Ensure provisioned databaseId is always targeted explicitly
export const FIRESTORE_DATABASE_ID =
  firebaseConfig.firestoreDatabaseId || 'ai-studio-5d66a890-4949-4b4b-8289-c570371c8688';

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/chat.spaces.readonly',
  'https://www.googleapis.com/auth/chat.messages.create',
] as const;

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

// Initialize Firestore with multi-tab IndexedDB persistent cache for offline resilience
let dbInstance: ReturnType<typeof getFirestore>;
try {
  dbInstance = initializeFirestore(
    app,
    {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    },
    FIRESTORE_DATABASE_ID
  );
} catch {
  dbInstance = getFirestore(app, FIRESTORE_DATABASE_ID);
}
export const db = dbInstance;

// Basic sign-in provider WITHOUT sensitive Workspace scopes so launch sign-in avoids the unverified-app warning.
const basicGoogleProvider = new GoogleAuthProvider();
basicGoogleProvider.setCustomParameters({ prompt: 'select_account' });

// Incremental provider requested ONLY when the user explicitly triggers Gmail, Calendar, or Chat.
function buildWorkspaceGoogleProvider(loginHint?: string | null): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of WORKSPACE_SCOPES) {
    provider.addScope(scope);
  }
  const params: Record<string, string> = { prompt: 'consent' };
  if (loginHint) params.login_hint = loginHint;
  provider.setCustomParameters(params);
  return provider;
}

// Keep OAuth access token strictly in memory (never in localStorage or sessionStorage)
let cachedAccessToken: string | null = null;
let isSigningIn = false;

export const getWorkspaceAccessToken = (): string | null => cachedAccessToken;
export const hasWorkspaceAccessToken = (): boolean => Boolean(cachedAccessToken);
export const clearWorkspaceAccessToken = (): void => {
  cachedAccessToken = null;
};

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      return false;
    }
    // Permission denied simply means rules are active & server responded
    return true;
  }
}

export function initAuth(
  onUserChange: (user: User | null, hasWorkspaceToken: boolean) => void
): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedAccessToken = null;
      onUserChange(null, false);
    } else if (!isSigningIn) {
      onUserChange(user, Boolean(cachedAccessToken));
    }
  });
}

/**
 * Standard Firebase Google Sign-In using only basic profile/email scopes.
 * Does NOT request sensitive Workspace scopes at launch.
 */
export async function signInWithGoogle(): Promise<{
  user: User;
  accessToken: string | null;
}> {
  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, basicGoogleProvider);
    // Do not treat basic login as a Workspace-scoped token.
    cachedAccessToken = null;
    return { user: result.user, accessToken: null };
  } finally {
    isSigningIn = false;
  }
}

/**
 * Incremental OAuth authorization for Gmail, Google Calendar, and Google Chat.
 * Triggered only when the user explicitly opts in from inside the app.
 */
export async function reauthorizeWorkspace(): Promise<string | null> {
  isSigningIn = true;
  try {
    const currentUser = auth.currentUser;
    const provider = buildWorkspaceGoogleProvider(currentUser?.email);
    const result = currentUser
      ? await reauthenticateWithPopup(currentUser, provider)
      : await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    cachedAccessToken = credential?.accessToken ?? null;
    return cachedAccessToken;
  } finally {
    isSigningIn = false;
  }
}

export async function signOutSafely(purgeLocalCache = false): Promise<void> {
  cachedAccessToken = null;
  await signOut(auth);
  if (purgeLocalCache) {
    try {
      await terminate(db);
      await clearIndexedDbPersistence(db);
    } catch {
      // Safe fallback if browser holds locks across tabs
    }
  }
}
