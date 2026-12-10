// Environment configuration for the app
export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
}

export interface AppConfig {
  environment: 'dev' | 'prd';
  projectId: string;
  location: string;
  /**
   * Whether this deployment admits only an allowlist (the real dev project).
   * The list is server only (#2891): `isEmailAllowedHere` in
   * `access/user-access.ts`, asked through /api/auth/allowed-email and
   * `AccessFlags.allowed`.
   */
  devAllowlist: boolean;
  firebase: FirebaseWebConfig;
  analytics: {
    posthog: {
      apiKey: string | null;
      host: string; // Ingest host. EU-hosted org, so 'https://eu.i.posthog.com'
      // App host, for links the SDK renders rather than requests it makes:
      // toolbar, replay deep-links, the "view in PostHog" affordances. Only
      // diverges from `host` once ingest is proxied through our own domain,
      // which is exactly when getting it wrong sends those links to a host
      // that serves no UI. Not env-driven: the org is EU-hosted, full stop.
      uiHost: string;
    };
  };
}

/**
 * The project `npm run dev:emu` runs the emulators as. It must equal `PROJECT`
 * in scripts/lib/emulators.js (test/unit/firebase-web-config.test.ts holds the
 * two together), or the browser and the Admin SDK read two different emulated
 * databases. A `demo-` id is one Firebase never resolves to a real project, so
 * nothing on the emulators can reach a live one.
 */
export const EMULATOR_PROJECT_ID = 'demo-antwork';

const EMULATOR_FIREBASE: FirebaseWebConfig = {
  apiKey: 'demo-api-key',
  authDomain: `${EMULATOR_PROJECT_ID}.firebaseapp.com`,
  projectId: EMULATOR_PROJECT_ID,
  storageBucket: `${EMULATOR_PROJECT_ID}.appspot.com`,
  messagingSenderId: '000000000000',
  appId: '1:000000000000:web:0000000000000000000000',
};

/**
 * Antwork's own two Firebase projects: the web config their deploys build with
 * when no NEXT_PUBLIC_FIREBASE_* value is set. Firebase web config is public by
 * design (every page load ships it). Used only when the project in use is one
 * of these, so another project never inherits Antwork's API key or app id.
 */
const ANTWORK_FIREBASE: Record<'dev' | 'prd', FirebaseWebConfig> = {
  dev: {
    apiKey: 'AIzaSyDivtzl7axF9euaGp9M-X4ZkCXlhI2diXQ',
    authDomain: 'antwork-app-dev-01.firebaseapp.com',
    projectId: 'antwork-app-dev-01',
    storageBucket: 'antwork-app-dev-01.firebasestorage.app',
    messagingSenderId: '560462232595',
    appId: '1:560462232595:web:a6cfb89cadfe0ac30453e6'
  },
  prd: {
    apiKey: 'AIzaSyAUxKg8Ampl4QWqTbSgWbZ0MhezvL59tKM',
    authDomain: 'antwork-app-prd-01.firebaseapp.com',
    projectId: 'antwork-app-prd-01',
    storageBucket: 'antwork-app-prd-01.firebasestorage.app',
    messagingSenderId: '1001472968321',
    appId: '1:1001472968321:web:b171ea948302941f626f80'
  }
};

/**
 * The host each Antwork deploy is served from, where `next.config.mjs` proxies
 * Firebase's auth handler (`/__/auth/*`, `/__/firebase/init.json`) to the
 * project's firebaseapp.com.
 *
 * A page on one of these hosts uses it as its `authDomain`, so the Google
 * sign-in popup runs Firebase's handler on the same origin as the app. With
 * the handler on firebaseapp.com, a browser that partitions storage (every
 * browser on iOS, Safari elsewhere) can lose the state the handler keeps
 * between opening Google and coming back, and the popup ends on Firebase's
 * "missing initial state" page, still signed out. This is the fix Firebase's
 * guide on redirect sign-in in storage-partitioned browsers prefers.
 *
 * Any other host (localhost, a preview URL) keeps the firebaseapp.com handler:
 * Google redirects only to the handler URLs the OAuth client lists, and these
 * hosts' `https://<host>/__/auth/handler` are the ones added there.
 */
export const SAME_ORIGIN_AUTH_HOSTS: Record<'dev' | 'prd', string> = {
  dev: 'dev.antwork.io',
  prd: 'antwork.io',
};

/** This page's host when it serves the auth handler itself, else null. On the server, null. */
function sameOriginAuthHost(environment: 'dev' | 'prd'): string | null {
  if (typeof window === 'undefined' || !window.location) return null;
  const host = window.location.host;
  return host === SAME_ORIGIN_AUTH_HOSTS[environment] ? host : null;
}

/** `npm run dev:emu`; the same test `src/lib/firebase.ts` connects the emulators on. */
function onEmulators(): boolean {
  return process.env.NEXT_PUBLIC_FIREBASE_EMULATORS === '1' && process.env.NODE_ENV !== 'production';
}

/**
 * The Firebase web config, from env. On the emulators it is the fixed demo
 * project, whatever `.env` says, because it has to match the project the
 * emulators were started as. Otherwise the project is NEXT_PUBLIC_PROJECT_ID
 * (the same GCP project Cloud Tasks uses) and each field comes from its
 * NEXT_PUBLIC_FIREBASE_* variable, falling back to Antwork's own value for
 * Antwork's own project, and to Firebase's default domains for any other.
 *
 * Every variable is read as a literal `process.env.NEXT_PUBLIC_...`: that is
 * the only form Next inlines into the browser bundle.
 */
function firebaseWebConfig(environment: 'dev' | 'prd'): FirebaseWebConfig {
  if (onEmulators()) return EMULATOR_FIREBASE;
  const projectId = process.env.NEXT_PUBLIC_PROJECT_ID || ANTWORK_FIREBASE[environment].projectId;
  const antworkEnv = (Object.keys(ANTWORK_FIREBASE) as Array<'dev' | 'prd'>)
    .find((env) => ANTWORK_FIREBASE[env].projectId === projectId);
  const antwork = antworkEnv ? ANTWORK_FIREBASE[antworkEnv] : undefined;
  return {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || antwork?.apiKey || '',
    authDomain:
      process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ||
      (antworkEnv ? sameOriginAuthHost(antworkEnv) : null) ||
      antwork?.authDomain ||
      `${projectId}.firebaseapp.com`,
    projectId,
    storageBucket:
      process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || antwork?.storageBucket || `${projectId}.firebasestorage.app`,
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || antwork?.messagingSenderId || '',
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || antwork?.appId || ''
  };
}

export function getConfig(): AppConfig {
  // Determine environment from NEXT_PUBLIC_ENV or default to 'dev' in local development
  const isLocalDevelopment = process.env.NODE_ENV === 'development';
  const environment = (process.env.NEXT_PUBLIC_ENV || (isLocalDevelopment ? 'dev' : undefined)) as 'dev' | 'prd';
  
  if (!environment || !['dev', 'prd'].includes(environment)) {
    throw new Error(`Invalid NEXT_PUBLIC_ENV: ${environment}. Must be 'dev' or 'prd'`);
  }

  const firebase = firebaseWebConfig(environment);
  const analytics = {
    posthog: {
      apiKey: process.env.NEXT_PUBLIC_POSTHOG_KEY || null,
      // The organization is EU-hosted. The US default was only ever
      // harmless because the env var is always set in deployed
      // environments; unset locally it silently pointed at the wrong region.
      host: process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://eu.i.posthog.com',
      uiHost: 'https://eu.posthog.com'
    }
  };

  return {
    environment,
    projectId: firebase.projectId,
    location: 'europe-west1',
    // The allowlist guards the real dev project. Against the local emulators
    // (`npm run dev:emu`) there is nothing to guard, and being a brand-new
    // signup with any throwaway address is the reason to run them.
    devAllowlist: environment === 'dev' && process.env.NEXT_PUBLIC_FIREBASE_EMULATORS !== '1',
    firebase,
    analytics
  };
}
