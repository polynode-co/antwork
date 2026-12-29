'use client';

import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { reportClientFailure } from '@/lib/client-failure';
import {
  User,
  signInWithCredential,
  GoogleAuthProvider,
  signOut,
  onAuthStateChanged,
  UserCredential,
  sendSignInLinkToEmail,
  isSignInWithEmailLink,
  signInWithEmailLink,
} from 'firebase/auth';
import { auth, googleProvider } from '@/lib/firebase-auth';
import { resolveAuth } from '@/lib/resolve-auth';
import { UserProfile } from '@/types/user';
import { signupAiClientFromUrl, signupSurfaceFromUrl } from '@/lib/auth-method';
import { readAnonymousDistinctId, readLastTouch, readSignupContext, signInLinkCarry } from '@/lib/signup-context';
import { CARRY_PARAM } from '@/lib/acquisition-carry';
import { posthogAnalytics, trackEvent } from '@/lib/analytics';
import { EVENTS } from '@/lib/events';
import { localStore } from '@/lib/browser-storage';
import {
  isTransientFirestoreError,
  readWithRecovery,
  readWithRetry,
  transientFailureCode,
} from '@/lib/profile-read';
import { reportHandledError, unattendedReason } from '@/lib/error-reporting';
import { isPermissionDenied } from '@/lib/firestore-errors';
import { installRevokedSessionSignOut } from '@/lib/session-revoked';
import { isBrandNewAuthUser, isNewlyCreatedAuthUser } from '@/lib/auth-metadata';
import { completeGooglePopupRedirect, signInWithGooglePopupOrRedirect } from '@/lib/google-sign-in';

/**
 * Firestore, loaded on first use. Every route renders inside this provider and
 * an anonymous visitor never reads a profile, so the SDK (~170 KB gzipped, a
 * quarter of a marketing page's JavaScript) stays out of every page's first
 * load (#3332). Someone signing in pays one chunk fetch, on the first profile
 * read. Keep `firebase/firestore` and `@/lib/firebase` out of this file's
 * static imports; `first-load-weight.test.ts` fails if they return.
 *
 * One module that binds `db` itself, never `db` and the SDK merged from two
 * imports here: that merge is what fails (#3370, see the module).
 */
function profileStore() {
  return import('@/lib/profile-store');
}

/**
 * Give Firestore a fresh channel. A Firestore instance that has declared itself
 * offline waits out its own reconnect backoff; cycling the network makes it
 * try again now.
 */
async function cycleFirestoreNetwork(): Promise<void> {
  try {
    await (await profileStore()).cycleNetwork();
  } catch (error) {
    // error-reporting: log-only — best effort; the read that follows still runs
    // and decides the outcome.
    console.warn('[auth] could not cycle the Firestore network', error);
  }
}
import { getConfig } from '@/lib/config';
import { DEFAULT_ACCESS_FLAGS, type AccessFlags } from '@/lib/access/flags';
import { getLocale, localeFromPathname } from '@/i18n/config';
import { AllowlistRejectedError, EMAIL_REQUIRED_CODE } from '@/lib/auth-error';
import { reloadOnceForStaleDeploy } from '@/lib/stale-deploy';

/**
 * Query parameter on the finish URL carrying a sign-in link's id. It is a
 * random label for analytics only: it grants nothing and names no one.
 */
export const SIGN_IN_LINK_ID_PARAM = 'lid';

function newSignInLinkId(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// localStorage key holding the email a magic link was sent to, so the
// /auth/finish callback can complete sign-in without re-prompting (Firebase
// requires the original email to redeem the link).
export const EMAIL_FOR_SIGNIN_KEY = 'antwork_email_for_signin';

interface AuthContextType {
  user: User | null;
  userProfile: UserProfile | null;
  /** What the server decided about this user's special access (#2891):
   *  gated platforms, coming-soon exemption, internal. Defaults until read. */
  access: AccessFlags;
  loading: boolean;
  /** Send a passwordless magic sign-in link. `continueParams` are appended to
   *  the /auth/finish callback URL (e.g. returnUrl, website) and survive the
   *  round-trip through the email link. */
  sendSignInLink: (email: string, continueParams?: Record<string, string | undefined>) => Promise<string>;
  /** True if the given URL is a Firebase email sign-in link. */
  isEmailSignInLink: (href: string) => boolean;
  /** Complete sign-in from a magic link. Pass `emailOverride` when the stored
   *  email is unavailable (e.g. link opened on a different device). */
  completeSignInWithEmailLink: (emailOverride?: string) => Promise<UserCredential>;
  /** Google sign-in in a popup. When the browser blocks the popup, it goes on
   *  in this tab by redirect instead, and this promise never settles. */
  signInWithGoogle: () => Promise<UserCredential>;
  /** The outcome of a Google sign-in that left this tab by redirect and came
   *  back to this page load; null when there is none. */
  completeGoogleRedirect: () => Promise<UserCredential | null>;
  /** Complete sign-in from a Google One Tap credential (an ID token JWT). */
  signInWithGoogleOneTap: (idToken: string) => Promise<UserCredential>;
  logout: () => Promise<void>;
  updateUserProfile: (profileData: Partial<UserProfile>) => Promise<void>;
  refreshUserProfile: () => Promise<void>;
  /** Signed in, but the profile could not be read because Firestore was not
   *  reachable. AuthGuard shows a retry screen instead of sending the user to
   *  /login — the account is fine, only the connection is not. */
  profileUnavailable: boolean;
  /** Reconnect Firestore and try loading the profile again. */
  retryProfileLoad: () => Promise<void>;
}

/**
 * Whether an email may sign in to this deployment. Only the real dev project
 * has an allowlist, and it lives on the server (#2891), so this asks it. A
 * failed check on dev refuses, as the empty list used to.
 */
async function isAllowedEmail(email: string | null | undefined): Promise<boolean> {
  if (!getConfig().devAllowlist) return true;
  if (!email) return false;
  try {
    const res = await fetch('/api/auth/allowed-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    if (!res.ok) return false;
    return (await res.json()).allowed === true;
  } catch {
    // error-reporting: log-only — an unreachable server on dev refuses sign-in, the fail-closed default
    return false;
  }
}

/** The signed-in user's access flags (GET /api/user/access); the defaults when unreadable. */
async function fetchAccessFlags(user: User): Promise<AccessFlags> {
  const fallback: AccessFlags = { ...DEFAULT_ACCESS_FLAGS, allowed: !getConfig().devAllowlist };
  try {
    const res = await fetch('/api/user/access', { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
    if (!res.ok) return fallback;
    return { ...DEFAULT_ACCESS_FLAGS, ...(await res.json()) };
  } catch {
    // error-reporting: log-only — no flags means nothing special; on dev it also means not allowed
    return fallback;
  }
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

interface AuthProviderProps {
  children: React.ReactNode;
}

/**
 * Ask the server to record this signup: `sign_up` (which the welcome workflow
 * keys on) and the admin notification. Idempotent server-side, via the
 * `signupEventCapturedAt` latch, so calling it twice sends nothing twice.
 */
async function requestSignupRecord(user: User): Promise<void> {
  const { displayName, email } = user;
  if (!email) return;
  const signupProviderId = user.providerData[0]?.providerId ?? 'unknown';
  const token = await user.getIdToken();
  // Detect locale from URL path (e.g. /es/... or /en/...)
  const pathLocale = typeof window !== 'undefined'
    ? window.location.pathname.split('/')[1]
    : 'en';
  const emailLocale = pathLocale === 'es' ? 'es' : 'en';
  // Where they came FROM, not which runtime made the row. Decided
  // here because it can only be decided here: an MCP-first user still
  // signs in on our own consent page, so the web path claims the
  // signup latch for them too, and `signup_surface` was 'web' for
  // every account ever created. `welcome.ts` branches on it three
  // times and its MCP side had never run, so MCP-first users
  // were handed a row of "connect your AI" links for the thing they
  // had just finished doing.
  const signupSurface = signupSurfaceFromUrl(window.location.href);
  fetch('/api/user/send-welcome-email', {
    method: 'POST',
    // A new user lands on /workspace/new and often navigates away at
    // once. Without `keepalive` the browser cancels this fire-and-forget
    // request as `TypeError: Failed to fetch`, and the welcome email —
    // the first-touch email for the signup — is silently lost.
    keepalive: true,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
    body: JSON.stringify({
      email,
      displayName: displayName || '',
      locale: emailLocale,
      // The admin notification used to hardcode `Method: email`, so
      // every signup looked like a magic link, Google ones included. Send the real provider.
      providerId: signupProviderId,
      surface: signupSurface,
      // The AI the consent screen is for, so an MCP-first `sign_up` names it.
      aiClient: signupAiClientFromUrl(window.location.href),
      // Channel and country for the admin signup email, and the `sign_up`
      // event's own source properties (#2728).
      context: readSignupContext(),
      // The visit the signup happened in: the account's last touch (#3289).
      lastTouch: readLastTouch(),
      // So the server links this visitor to the uid before `sign_up`, which is
      // what puts first touch on the event's snapshot (`linkAnonymousVisitor`).
      anonDistinctId: readAnonymousDistinctId(),
    }),
    // Deliberately not reported, and not merely downgraded.
    //
    // `keepalive` keeps the REQUEST alive across the navigation off
    // /workspace/new; it does not keep the promise alive. The page
    // unloads, this rejects, and the rejection says nothing about
    // whether the route ran. On 2026-08-30 a signup emitted
    // `client_flow_failed / network` here 154ms AFTER the server had
    // already sent both emails and latched `sign_up` — the only event
    // named after signup health, and it was reporting a success as a
    // failure.
    //
    // The browser cannot observe this outcome by construction, so it
    // should not claim to. The server records it instead:
    // `signupEventCapturedAt` on the user document is claimed by the
    // route before it does anything else, so a profile with an email and
    // no stamp is a signup this route never recorded — and unlike a
    // browser event, absence is the signal rather than a report nobody
    // sent.
  }).catch(() => {
    // error-reporting: log-only — the rejection carries no information.
    // It fires on unload whether or not the route ran, so reporting it
    // would be reporting the navigation. `signupEventCapturedAt` is
    // where this outcome is actually recorded.
  });
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [access, setAccess] = useState<AccessFlags>(DEFAULT_ACCESS_FLAGS);
  const [loading, setLoading] = useState(true);
  const [profileUnavailable, setProfileUnavailable] = useState(false);

  // Fetch user profile from Firestore
  const fetchUserProfile = React.useCallback(async (uid: string): Promise<UserProfile | null> => {
    try {
      const userDoc = await (await profileStore()).readUser(uid);
      if (userDoc.exists()) {
        return userDoc.data() as UserProfile;
      }
      return null;
    } catch (error) {
      // The read was for a user who is no longer the signed-in one (signed
      // out, or switched account mid-flow): Firebase drops the token first, so
      // a read already in flight comes back `permission-denied` — the rules
      // working as written (seen on /oauth/consent). Same race as
      // `use-owner-account-count`; nothing of ours to change.
      if (isPermissionDenied(error) && auth.currentUser?.uid !== uid) {
        // error-reporting: log-only — a sign-out or account switch, not a defect.
        console.warn('[auth] profile read denied for a user no longer signed in');
        return null;
      }
      reportClientFailure(error, 'auth.fetch_user_profile');
      return null;
    }
  }, []);

  // Create or update user profile in Firestore
  const createUserProfile = React.useCallback(async (user: User, additionalData?: Partial<UserProfile>) => {
    const store = await profileStore();
    const userRef = store.userRef(user.uid);
    const userSnap = await readWithRetry(() => store.readRef(userRef));

    const docExists = userSnap.exists();

    // "Brand new" comes from Firebase Auth, NOT from whether the document
    // exists. SubscriptionService's throttle stamp and /api/user/activate-free-plan
    // both create users/{uid} with set-merge before this runs; on 2026-08-01 the
    // Stripe stamp won by 449ms, so a real signup looked pre-existing and both
    // the attribution write and the sign_up event were skipped. See
    // src/lib/auth-metadata.ts.
    const isBrandNewProfile = isNewlyCreatedAuthUser(user.metadata);

    // `isNewlyCreatedAuthUser` compares creationTime to lastSignInTime, so it
    // stays TRUE for the whole of a user's first session — it identifies a new
    // account, not a first-and-only run of this function. The old
    // `!userSnap.exists()` check self-disarmed after the first write; this one
    // does not, and `onAuthStateChanged` fires repeatedly during an OAuth
    // signup. Measured in dev on 2026-08-02: one signup produced THREE
    // `sign_up` events and three `$identify` calls inside 300ms.
    //
    // `signupTrackedAt` is the durable latch. It no longer gates a browser
    // event (GA4 was removed; PostHog's `sign_up` is server-side with its own
    // latch), but the write-once rule in firestore.rules still covers it. It is a field nothing else
    // writes, so unlike document existence it cannot be won by
    // SubscriptionService's throttle stamp, and it survives a page reload
    // mid-session in a way an in-memory guard would not.
    const alreadyTrackedSignup = Boolean(userSnap.data()?.signupTrackedAt);
    const shouldTrackSignup = isBrandNewProfile && !alreadyTrackedSignup;

    // Also (re)write when a doc exists but has no email — e.g. a skeleton doc
    // minted by an agent-service (MCP) merge-write before the web app ran.
    const needsProfileWrite = !docExists || !userSnap.data()?.email;

    if (needsProfileWrite) {
      const { displayName, email, photoURL, uid } = user;
      const createdAt = new Date();

      try {
        // Use merge to preserve any fields already written by the Stripe
        // webhook or by an agent-service skeleton write.
        await store.writeRef(userRef, {
          uid,
          displayName,
          email,
          photoURL,
          createdAt,
          updatedAt: createdAt,
          // Seed the free-plan defaults ONLY when we are creating the document.
          // This must key off `docExists`, not `isBrandNewProfile`: the Firestore
          // rules forbid `subscriptionStatus` in an update's affectedKeys (so a
          // client cannot grant itself a paid plan), and writing it against an
          // existing doc is denied outright (#641). Never clobber the plan of a pre-existing
          // (possibly paying) doc we are only backfilling an email into.
          // No `billingModel`: the server resolves it from the document's own
          // `createTime` (`resolveBillingModel`), which no client can forge,
          // and the Firestore rules refuse a client-written value.
          ...(!docExists
            ? { plan: 'free', subscriptionStatus: 'active' }
            : {}),
          // Latch the signup BEFORE emitting, in the same write that creates
          // the profile. A later auth-state pass reads it and skips.
          ...(shouldTrackSignup ? { signupTrackedAt: createdAt } : {}),
          ...additionalData,
        }, { merge: true });

        // Acquisition is not passed here: PostHog stamps
        // `$initial_referring_domain` / `$initial_utm_*` on the anonymous
        // person itself, and the `identify` below carries them onto this user.

        // Send welcome email only for genuinely new users (fire-and-forget).
        // Skip it when backfilling email into a pre-existing skeleton doc so
        // we don't re-welcome users who signed up via MCP earlier.
        if (isBrandNewProfile && email) {
          void requestSignupRecord(user);
        }
      } catch (error) {
        // Losing the create race is normal, not a failure.
        //
        // `onAuthStateChanged` fires several times during an OAuth signup (three
        // times inside 300ms, measured in dev on 2026-08-02) and every open tab
        // runs this too. They all read the document before any of them writes,
        // so they all believe it is absent and all send the create-only fields.
        // One wins. For everyone else the document now exists, so the identical
        // write is an UPDATE carrying `subscriptionStatus` and a second
        // `signupTrackedAt` -- both of which the rules deny on purpose, and both
        // of which this code is right to be forbidden from setting.
        //
        // Rethrowing turned that into a broken login: the profile never
        // resolved, so the app bounced the user back to /login while the account
        // and its document existed and were perfectly healthy. Re-read instead,
        // and if another pass got there first, carry on.
        if (isPermissionDenied(error)) {
          const settled = await store.readRef(userRef);
          if (settled.exists() && settled.data()?.email) {
            // error-reporting: log-only -- another pass won and the profile is
            // complete. Nothing is wrong and there is no line of our code to
            // change, so this must not open an issue.
            console.info('[auth] profile write lost the create race; using the winner');
            return fetchUserProfile(user.uid);
          }
        }
        // The signup-blocking one: a new session can hit "Missing or
        // insufficient permissions" here, seconds before its user is created.
        reportHandledError(error, 'auth.create_user_profile', {
          is_brand_new_profile: isBrandNewProfile,
          provider: user.providerData[0]?.providerId ?? 'unknown',
        });
        throw error;
      }
    }

    return fetchUserProfile(user.uid);
  }, [fetchUserProfile]);

  // Read the signed-in user's profile, creating or backfilling it when needed.
  //
  // Not `fetchUserProfile`: that returns null on ANY failure, which made "could
  // not reach Firestore" indistinguishable from "no profile yet" and sent a
  // healthy account down the create path, where the next read failed outright
  // and the handler signed the user out. This throws instead, after retrying
  // the transient failures, so the caller can tell the two apart.
  const loadProfileFor = React.useCallback(async (firebaseUser: User): Promise<UserProfile | null> => {
    const store = await profileStore();
    const snap = await readWithRecovery(
      () => store.readUser(firebaseUser.uid),
      cycleFirestoreNetwork,
    );
    let profile = snap.exists() ? (snap.data() as UserProfile) : null;
    // Create OR backfill: a skeleton doc (e.g. minted by an agent-service
    // MCP write) returns a truthy-but-emailless profile — still needs the
    // profile write to recover email/displayName/createdAt.
    if (!profile || !profile.email) {
      console.log('✅ Creating/backfilling user profile for', firebaseUser.email);
      profile = await createUserProfile(firebaseUser);
    } else if (isNewlyCreatedAuthUser(firebaseUser.metadata) && !profile.signupEventCapturedAt) {
      // A signup the server never recorded, retried for the rest of the first
      // session. The request in `createUserProfile` is only sent after the
      // profile write commits, and a full-page navigation in that window kills
      // it: /workspace/new reloads into /connections about two seconds after
      // sign-in. After the reload the profile has an email, so that path never
      // runs again, and the signup went unrecorded: no `sign_up`, so no welcome
      // email and no admin notification.
      //
      // Safe to repeat: the route claims `signupEventCapturedAt` in a
      // transaction before sending anything. The surface is read from the
      // current URL, so an MCP-first signup recovered here is labelled 'web';
      // that costs one label, against losing the signup entirely.
      void requestSignupRecord(firebaseUser);
    }
    return profile;
  }, [createUserProfile]);

  // Count a profile load that failed only because Firestore was unreachable.
  //
  // error-reporting: log-only tier as a product event — the network or the
  // backend was briefly unavailable and there is no line of our code to change
  // (see ENVIRONMENT_FIREBASE_CODES in client-failure.ts). Filed as an
  // $exception under `auth.state_handler`, PostHog's default grouping merged
  // it with an unrelated permission error.
  //
  // The reason is the browser's excuse when it has one (`network_hidden`,
  // `offline`, `navigating`), as for every other network failure, so only a
  // visible, online tab that stayed counts as `unavailable`. `code` says which
  // failure it was; before #3302 the event recorded none.
  const markProfileUnavailable = React.useCallback((
    firebaseUser: User,
    error: unknown,
    startedAt: number,
  ) => {
    setUserProfile(null);
    setProfileUnavailable(true);
    trackEvent(EVENTS.CLIENT_FLOW_FAILED, {
      flow: 'auth.load_profile',
      reason: unattendedReason() ?? 'unavailable',
      code: transientFailureCode(error),
      elapsed_ms: Math.round(Date.now() - startedAt),
      // A window, not `isNewlyCreatedAuthUser`: that compares creationTime to
      // lastSignInTime, so it stays true for months for anyone who signed in
      // once and kept the session (one person read as brand new on four days).
      is_brand_new_profile: isBrandNewAuthUser(firebaseUser.metadata),
      online: typeof navigator === 'undefined' ? null : navigator.onLine,
      visibility: typeof document === 'undefined' ? null : document.visibilityState,
    });
  }, []);

  // Send a passwordless magic sign-in link.
  const sendSignInLink = async (
    email: string,
    continueParams?: Record<string, string | undefined>,
  ): Promise<string> => {
    if (!(await isAllowedEmail(email))) {
      throw new AllowlistRejectedError();
    }

    const origin = typeof window !== 'undefined'
      ? window.location.origin
      : `https://${getConfig().firebase.authDomain}`;

    const finishUrl = new URL('/auth/finish', origin);
    if (continueParams) {
      for (const [key, value] of Object.entries(continueParams)) {
        if (value) finishUrl.searchParams.set(key, value);
      }
    }
    // Names this one link, so the request and the opening can be counted as a
    // pair even when they happen in different browsers (#3022).
    const linkId = newSignInLinkId();
    finishUrl.searchParams.set(SIGN_IN_LINK_ID_PARAM, linkId);
    // Where this browser's visitor came from, on the link itself: the browser
    // that opens it has usually never seen us, and no cookie may carry it (#3289).
    const carry = signInLinkCarry();
    if (carry) finishUrl.searchParams.set(CARRY_PARAM, carry);

    // Firebase writes the email in `auth.languageCode`, English when unset, so
    // a reader of the Spanish pages gets the sign-in email in Spanish.
    if (typeof window !== 'undefined') {
      auth.languageCode = localeFromPathname(window.location.pathname);
    }

    await sendSignInLinkToEmail(auth, email, {
      url: finishUrl.toString(),
      handleCodeInApp: true,
    });

    // The email has gone out by now, so a store that is missing or full must
    // not turn it into a failure: it did, as `sign_in_failed` reason
    // `unknown`, on a page iOS Safari left without localStorage (#3625).
    // Without the remembered address /auth/finish asks for it.
    try {
      localStore()?.setItem(EMAIL_FOR_SIGNIN_KEY, email);
    } catch {
      // error-reporting: log-only — storage full or denied; the link still
      // works, the finish page only asks for the address again.
    }
    return linkId;
  };

  const isEmailSignInLink = (href: string): boolean => isSignInWithEmailLink(auth, href);

  // Complete sign-in from a magic link. Throws 'EMAIL_REQUIRED' when the
  // original email isn't available locally so the caller can prompt for it.
  const completeSignInWithEmailLink = async (emailOverride?: string): Promise<UserCredential> => {
    const href = typeof window !== 'undefined' ? window.location.href : '';

    if (!isSignInWithEmailLink(auth, href)) {
      // Coded like Firebase's own expired-link error so `classifyAuthFailure`
      // counts it as the ordinary outcome it is instead of filing it as unknown.
      throw Object.assign(new Error('Invalid or expired sign-in link.'), {
        code: 'auth/invalid-action-code',
      });
    }

    const email = emailOverride
      || localStore()?.getItem(EMAIL_FOR_SIGNIN_KEY)
      || '';

    if (!email) {
      throw Object.assign(new Error('EMAIL_REQUIRED'), { code: EMAIL_REQUIRED_CODE });
    }

    if (!(await isAllowedEmail(email))) {
      throw new AllowlistRejectedError();
    }

    const result = await signInWithEmailLink(auth, email, href);

    localStore()?.removeItem(EMAIL_FOR_SIGNIN_KEY);

    return result;
  };

  // Check if user is allowed (for both new and existing users)
  const assertAllowed = async (result: UserCredential): Promise<UserCredential> => {
    if (result.user?.email) {
      if (!(await isAllowedEmail(result.user.email))) {
        // If user is not allowed, sign them out immediately
        await signOut(auth);
        throw new AllowlistRejectedError();
      }
    }

    return result;
  };

  // Sign in with Google (popup, or redirect when the popup is blocked)
  const signInWithGoogle = async (): Promise<UserCredential> => {
    return assertAllowed(await signInWithGooglePopupOrRedirect(auth, googleProvider));
  };

  // Back from that redirect (`google-sign-in.ts`).
  const completeGoogleRedirect = async (): Promise<UserCredential | null> => {
    const result = await completeGooglePopupRedirect(auth);
    return result ? assertAllowed(result) : null;
  };

  // Complete sign-in from a Google One Tap credential.
  const signInWithGoogleOneTap = async (idToken: string): Promise<UserCredential> => {
    const credential = GoogleAuthProvider.credential(idToken);
    const result = await signInWithCredential(auth, credential);

    if (result.user?.email && !(await isAllowedEmail(result.user.email))) {
      await signOut(auth);
      throw new AllowlistRejectedError();
    }

    return result;
  };

  // Logout
  const logout = async (): Promise<void> => {
    try {
      // Clear user profile first to prevent context issues
      setUserProfile(null);
      setAccess(DEFAULT_ACCESS_FLAGS);
      setUser(null);
      // Reset PostHog identification before signing out. Clearing the latch
      // keeps the `onAuthStateChanged` null that follows from resetting a
      // second time — `reset()` also drops registered super properties, so
      // fewer of them is strictly better.
      hasIdentifiedUser.current = false;
      posthogAnalytics.reset();
      // Then sign out from Firebase
      await signOut(auth);
    } catch (error) {
      reportHandledError(error, 'auth.logout');
      // Even if Firebase logout fails, clear local state
      setUserProfile(null);
      setUser(null);
      // Reset PostHog even on error
      posthogAnalytics.reset();
      throw error;
    }
  };

  // Refresh user profile from Firestore
  const refreshUserProfile = React.useCallback(async (): Promise<void> => {
    if (!user) return;

    const profile = await fetchUserProfile(user.uid);
    setUserProfile(profile);
  }, [user, fetchUserProfile]);

  // Update user profile
  const updateUserProfile = React.useCallback(async (profileData: Partial<UserProfile>): Promise<void> => {
    if (!user) throw new Error('No user logged in');

    try {
      const store = await profileStore();
      await store.writeRef(store.userRef(user.uid), {
        ...profileData,
        updatedAt: new Date(),
      }, { merge: true });

      // Keep PostHog's copy of the language in step, because the lifecycle
      // welcome email branches on it. Written here rather than at the two
      // callers that change the language — the switcher and the settings modal
      // — so a third one cannot forget.
      //
      // Nothing to guard against the internal opt-out: `setPersonProperties` is
      // a no-op on an opted-out client, and this only fires for someone already
      // signed in and therefore already identified or already excluded.
      if (typeof profileData.preferredLocale === 'string') {
        posthogAnalytics.setPersonProperties({
          locale: getLocale(profileData.preferredLocale),
        });
      }

      // Refresh the profile state
      await refreshUserProfile();
    } catch (error) {
      reportHandledError(error, 'auth.update_user_profile');
      throw error;
    }
  }, [user, refreshUserProfile]);

  // Whether this page has ever seen a signed-in user, so the handler below can
  // tell a real sign-OUT from "was never signed in".
  //
  // `posthogAnalytics.reset()` regenerates PostHog's anonymous distinct_id. This
  // provider is mounted in the root locale layout, so it wraps the marketing
  // site as well as the app, and `onAuthStateChanged` resolves to "no user" on
  // every page load by every logged-out visitor. Resetting unconditionally there
  // minted a brand-new anonymous person on every single page view:
  //
  //   - Anonymous persons tracked sessions rather than people, while a
  //     signed-in user consolidated every event into a single person.
  //   - It also defeats `person_profiles: 'always'`, which exists so PostHog can
  //     stamp `$initial_referring_domain` / `$initial_utm_*` on the anonymous
  //     person and carry them onto the identified one at signup. A distinct_id
  //     that dies each page view makes "initial" mean "this page view", so an
  //     identified user can carry an impossible first touch, such as our own
  //     domain or the Stripe checkout.
  //
  // Sign-outs that never call `logout()` — token expiry, a revoked session, the
  // allowlist `signOut` above — still need the reset, so the latch is the guard
  // rather than deleting the call.
  const hasIdentifiedUser = useRef(false);

  // Monitor authentication state. All sign-in methods now produce trusted,
  // verified identities (magic link, Google, GitHub), so there's no
  // email-verification gate — any signed-in user gets a profile.
  useEffect(() => {
    // `resolveAuth`: the `auth` binding can read undefined after a client-side
    // navigation (#3426); null means no Firebase app, so the page is signed out.
    const instance = resolveAuth(auth);
    if (!instance) {
      setLoading(false);
      return;
    }
    // A sensitive route answered that this session was ended ("Sign out
    // everywhere" in another browser). Signing out here is what turns that
    // into the signed-out experience: the null below reaches the auth guard,
    // which sends the person to /login, instead of the page showing an error.
    installRevokedSessionSignOut(() => {
      void signOut(instance).catch((error) => reportHandledError(error, 'auth.revoked_session_sign_out'));
    });
    let latestRun = 0;
    const unsubscribe = onAuthStateChanged(instance, async (firebaseUser) => {
      const startedAt = Date.now();
      let reloading = false;
      // True once the person signed out or switched account while this run was
      // still loading ("Switch account" on /oauth/consent, tapped before the
      // profile arrived). Firebase drops the token first, so the read in flight
      // is refused with `permission-denied`: the rules working as written. The
      // run for the new state owns everything from here, and this one must not
      // touch it: it would clear the next user, or bring the last one's profile
      // and analytics identity back after the sign-out. The counter covers the
      // same account signing out and in again, which the uid alone cannot see.
      const run = ++latestRun;
      const superseded = () =>
        run !== latestRun || instance.currentUser?.uid !== firebaseUser?.uid;
      try {
        // The server's decisions for this user (#2891). On dev it is also
        // the allowlist, enforced here too: onAuthStateChanged can fire
        // before a sign-in wrapper's own check.
        const accessFlags = firebaseUser ? fetchAccessFlags(firebaseUser) : null;
        if (accessFlags && getConfig().devAllowlist && !(await accessFlags).allowed) {
          if (!superseded()) await signOut(instance);
          return;
        }
        if (superseded()) return;

        setUser(firebaseUser);

        if (firebaseUser) {
          const profile = await loadProfileFor(firebaseUser);
          if (superseded()) return;

          setProfileUnavailable(false);
          setUserProfile(profile);

          // Helper to safely convert Firestore Timestamp or Date to ISO string
          const getCreatedAtISO = () => {
            if (!profile?.createdAt) return undefined;
            if (typeof profile.createdAt === 'object' && 'toDate' in profile.createdAt && typeof profile.createdAt.toDate === 'function') {
              return profile.createdAt.toDate().toISOString();
            }
            if (profile.createdAt instanceof Date) {
              return profile.createdAt.toISOString();
            }
            return undefined;
          };

          // The saved preference first, then whichever locale they are reading
          // the app in. Carried on identify so accounts that predate the signup
          // write pick it up on their next sign-in, rather than only the ones
          // who happen to touch the language switcher.
          const personLocale = getLocale(
            profile?.preferredLocale ??
              (typeof window !== 'undefined'
                ? window.location.pathname.split('/')[1]
                : undefined),
          );

          const flags = accessFlags ? await accessFlags : DEFAULT_ACCESS_FLAGS;
          if (superseded()) return;
          setAccess(flags);

          hasIdentifiedUser.current = true;
          posthogAnalytics.identify(firebaseUser.uid, {
            email: firebaseUser.email,
            displayName: firebaseUser.displayName,
            emailVerified: firebaseUser.emailVerified,
            locale: personLocale,
            ...(profile && { createdAt: getCreatedAtISO() }),
          }, { internal: flags.internal });
        } else {
          // User is signed out
          setUserProfile(null);
          setAccess(DEFAULT_ACCESS_FLAGS);
          // Only on a real signed-in -> signed-out transition. A logged-out
          // visitor reaches this branch on every page load; see the latch above.
          if (hasIdentifiedUser.current) {
            hasIdentifiedUser.current = false;
            posthogAnalytics.reset();
          }
        }
      } catch (error) {
        if (superseded()) {
          // error-reporting: log-only — a sign-out or account switch, not a defect.
          console.warn('[auth] profile load dropped: the signed-in user changed', error);
        } else if (firebaseUser && isTransientFirestoreError(error)) {
          // Keep the user signed in. Clearing `user` here is what bounced a
          // brand-new Google signup to /login twice on 2026-09-25 while their
          // account was healthy — Firestore simply had not connected yet.
          hasIdentifiedUser.current = true;
          posthogAnalytics.identify(firebaseUser.uid, { email: firebaseUser.email });
          markProfileUnavailable(firebaseUser, error, startedAt);
        } else if (firebaseUser && reloadOnceForStaleDeploy(error)) {
          // This tab's module graph is broken (#3370: `doc()` refused `db`),
          // and it stays broken until a full load: signing out in the UI sent a
          // healthy account to /login three times in a row. Reload once instead,
          // still loading, so nothing redirects first. A second failure inside
          // the guard's window falls through to the report below.
          reloading = true;
        } else {
          reportHandledError(error, 'auth.state_handler');
          // Ensure we don't leave the app in a loading state
          setUser(null);
          setUserProfile(null);
        }
      } finally {
        if (!reloading && !superseded()) setLoading(false);
      }
    });

    return unsubscribe;
  }, [loadProfileFor, markProfileUnavailable]);

  const retryProfileLoad = React.useCallback(async (): Promise<void> => {
    const current = auth.currentUser;
    if (!current) return;
    setProfileUnavailable(false);
    setLoading(true);
    const startedAt = Date.now();
    await cycleFirestoreNetwork();
    try {
      const profile = await loadProfileFor(current);
      if (auth.currentUser?.uid === current.uid) setUserProfile(profile);
    } catch (error) {
      if (auth.currentUser?.uid !== current.uid) {
        // error-reporting: log-only — signed out while retrying, as in the state handler.
        console.warn('[auth] profile retry dropped: the signed-in user changed', error);
      } else if (isTransientFirestoreError(error)) {
        markProfileUnavailable(current, error, startedAt);
      } else {
        reportHandledError(error, 'auth.retry_profile_load');
        setProfileUnavailable(true);
      }
    } finally {
      setLoading(false);
    }
  }, [loadProfileFor, markProfileUnavailable]);

  const value: AuthContextType = {
    user,
    userProfile,
    access,
    loading,
    sendSignInLink,
    isEmailSignInLink,
    completeSignInWithEmailLink,
    signInWithGoogle,
    completeGoogleRedirect,
    signInWithGoogleOneTap,
    logout,
    updateUserProfile,
    refreshUserProfile,
    profileUnavailable,
    retryProfileLoad,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
