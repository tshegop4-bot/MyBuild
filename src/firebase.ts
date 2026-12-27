import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  ConfirmationResult,
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  linkWithPhoneNumber,
  linkWithPopup,
  onAuthStateChanged,
  reauthenticateWithPopup,
  RecaptchaVerifier,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  doc,
  Firestore,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);

function initFirestore(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
        ignoreUndefinedProperties: true,
      },
      firebaseConfig.firestoreDatabaseId,
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = initFirestore();
export const googleProvider = new GoogleAuthProvider();

// Google Workspace scopes for creating editable Google Docs and exporting TXT / Word / PDF
export const GOOGLE_WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/drive.file',
] as const;

const workspaceGoogleProvider = new GoogleAuthProvider();
for (const scope of GOOGLE_WORKSPACE_SCOPES) {
  workspaceGoogleProvider.addScope(scope);
}
workspaceGoogleProvider.setCustomParameters({ prompt: 'select_account' });

// Strictly in-memory cache for the Google Workspace OAuth access token (never localStorage/sessionStorage).
let cachedWorkspaceAccessToken: string | null = null;
let isConnectingWorkspace = false;

onAuthStateChanged(auth, (user) => {
  if (!user && !isConnectingWorkspace) {
    cachedWorkspaceAccessToken = null;
  }
});

export function getWorkspaceAccessToken(): string | null {
  return cachedWorkspaceAccessToken;
}

export function clearWorkspaceAccessToken(): void {
  cachedWorkspaceAccessToken = null;
}

export async function connectGoogleWorkspace(): Promise<{ user: User; accessToken: string }> {
  isConnectingWorkspace = true;
  try {
    const currentUser = auth.currentUser;
    let result;
    if (currentUser) {
      const hasGoogle = currentUser.providerData.some((p) => p.providerId === 'google.com');
      if (hasGoogle) {
        result = await reauthenticateWithPopup(currentUser, workspaceGoogleProvider);
      } else {
        try {
          result = await linkWithPopup(currentUser, workspaceGoogleProvider);
        } catch (linkErr) {
          const code =
            typeof linkErr === 'object' && linkErr !== null && 'code' in linkErr
              ? String((linkErr as { code: unknown }).code)
              : '';
          if (code === 'auth/provider-already-linked') {
            result = await reauthenticateWithPopup(currentUser, workspaceGoogleProvider);
          } else if (code === 'auth/credential-already-in-use') {
            throw new Error(
              'This Google account is already linked to another login. Sign out and sign in with Google to connect Google Docs.',
            );
          } else {
            throw linkErr;
          }
        }
      }
    } else {
      result = await signInWithPopup(auth, workspaceGoogleProvider);
    }

    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain Google Docs permission. Please try connecting again.');
    }
    cachedWorkspaceAccessToken = credential.accessToken;
    return { user: result.user, accessToken: credential.accessToken };
  } finally {
    isConnectingWorkspace = false;
  }
}

export const signInWithGoogle = () => signInWithPopup(auth, googleProvider);
export const linkGoogleAccount = (user: User) => linkWithPopup(user, googleProvider);
export const logOut = () => {
  cachedWorkspaceAccessToken = null;
  return signOut(auth);
};

export async function signUpWithEmail(params: {
  email: string;
  password: string;
  displayName: string;
}): Promise<User> {
  const cred = await createUserWithEmailAndPassword(
    auth,
    params.email.trim(),
    params.password,
  );
  if (params.displayName.trim()) {
    await updateProfile(cred.user, {
      displayName: params.displayName.trim().slice(0, 100),
    });
  }
  await sendEmailVerification(cred.user);
  return cred.user;
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

export async function resendVerificationEmail(user: User): Promise<void> {
  await sendEmailVerification(user);
}

export async function requestPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function refreshAuthUser(user: User): Promise<User> {
  await user.reload();
  await user.getIdToken(true);
  return auth.currentUser ?? user;
}

let activeRecaptcha: RecaptchaVerifier | null = null;

export function clearRecaptchaVerifier(): void {
  if (activeRecaptcha) {
    try {
      activeRecaptcha.clear();
    } catch {
      // Ignore clear errors if DOM container was unmounted
    }
    activeRecaptcha = null;
  }
}

function createRecaptchaVerifier(containerId: string): RecaptchaVerifier {
  clearRecaptchaVerifier();
  const verifier = new RecaptchaVerifier(auth, containerId, {
    size: 'normal',
  });
  activeRecaptcha = verifier;
  return verifier;
}

export async function sendPhoneSignInCode(
  phoneE164: string,
  recaptchaContainerId: string,
): Promise<ConfirmationResult> {
  const verifier = createRecaptchaVerifier(recaptchaContainerId);
  return signInWithPhoneNumber(auth, phoneE164.trim(), verifier);
}

export async function sendPhoneLinkCode(
  user: User,
  phoneE164: string,
  recaptchaContainerId: string,
): Promise<ConfirmationResult> {
  const verifier = createRecaptchaVerifier(recaptchaContainerId);
  return linkWithPhoneNumber(user, phoneE164.trim(), verifier);
}

export function formatFirebaseAuthError(err: unknown): {
  message: string;
  needsConsoleSetup?: 'email' | 'phone';
} {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';
  const rawMessage = err instanceof Error ? err.message : String(err);

  switch (code) {
    case 'auth/popup-closed-by-user':
      return { message: '' };
    case 'auth/popup-blocked':
      return {
        message: 'Sign-in popup was blocked by your browser. Allow popups for this site and try again.',
      };
    case 'auth/unauthorized-domain':
      return {
        message:
          'This domain is not authorized in Firebase Authentication yet. Add it under Authentication → Settings → Authorized domains.',
      };
    case 'auth/network-request-failed':
      return {
        message: 'Network error while reaching authentication services. Check your connection and retry.',
      };
    case 'auth/email-already-in-use':
      return {
        message: 'An account with this email already exists. Switch to Sign In instead.',
      };
    case 'auth/invalid-email':
      return { message: 'Please enter a valid email address.' };
    case 'auth/weak-password':
      return { message: 'Password must be at least 6 characters (use 8+ with numbers or symbols).' };
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return { message: 'Invalid email or password. Check your details or reset your password.' };
    case 'auth/too-many-requests':
      return { message: 'Too many attempts. Wait a minute before trying again.' };
    case 'auth/invalid-phone-number':
      return { message: 'Enter a valid mobile number with country code (e.g. +27 82 555 0194).' };
    case 'auth/invalid-verification-code':
      return { message: 'The 6-digit verification code is incorrect. Please check and try again.' };
    case 'auth/code-expired':
      return { message: 'This verification code has expired. Request a new SMS code.' };
    case 'auth/credential-already-in-use':
      return { message: 'This phone number or Google account is already linked to another user.' };
    case 'auth/provider-already-linked':
      return { message: 'This verification method is already linked to your account.' };
    case 'auth/captcha-check-failed':
      return { message: 'Security verification failed. Complete the captcha check and try again.' };
    case 'auth/billing-not-enabled':
      return {
        message:
          'Phone SMS verification requires the Blaze plan in Firebase Console. Use Email or Google verification, or upgrade billing in Firebase.',
        needsConsoleSetup: 'phone',
      };
    case 'auth/operation-not-allowed':
      if (rawMessage.toLowerCase().includes('phone')) {
        return {
          message:
            'Phone SMS sign-in is not enabled yet. Enable Phone under Firebase Console → Authentication → Sign-in method.',
          needsConsoleSetup: 'phone',
        };
      }
      return {
        message:
          'Email/Password sign-up is not enabled yet. Enable Email/Password under Firebase Console → Authentication → Sign-in method.',
        needsConsoleSetup: 'email',
      };
    default:
      if (rawMessage.includes('operation-not-allowed')) {
        return {
          message:
            'This sign-in method is not enabled yet in Firebase Console → Authentication → Sign-in method.',
          needsConsoleSetup: 'email',
        };
      }
      return { message: rawMessage || 'Authentication failed. Please try again.' };
  }
}

async function testConnection(retried = false): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : '';
    // A permission-denied response confirms the Firestore backend and security rules are reachable.
    if (code === 'permission-denied') {
      return;
    }
    const isOfflineErr =
      code === 'unavailable' ||
      (error instanceof Error &&
        (error.message.includes('the client is offline') ||
          error.message.toLowerCase().includes('unavailable')));
    if (isOfflineErr && !retried) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      return testConnection(true);
    }
    if (isOfflineErr) {
      console.warn(
        'Firestore backend is temporarily unreachable; retrying in the background.',
      );
    }
  }
}
void testConnection();

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required before performing this operation.');
  }
  const sendWithToken = async (forceRefresh: boolean): Promise<Response> => {
    const token = await user.getIdToken(forceRefresh);
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);
    if (typeof init.body === 'string' && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(input, { ...init, headers });
  };

  const resp = await sendWithToken(false);
  if (resp.status === 401 && !init.signal?.aborted) {
    return sendWithToken(true);
  }
  return resp;
}
