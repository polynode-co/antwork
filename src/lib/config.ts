import { ACCESS_LISTS } from '@/lib/access-lists'

/**
 * Who may sign in to the real dev project, from env (access-lists.ts). An empty
 * list means everyone (that is what prd uses), so a missing variable on dev
 * must lock it instead: nobody gets in until the list is set.
 */
function devAllowedUsers(): string[] {
  return ACCESS_LISTS.devAllowedUsers.length > 0 ? [...ACCESS_LISTS.devAllowedUsers] : ['nobody@invalid']
}
// Environment configuration for the app
export interface AppConfig {
  environment: 'dev' | 'prd';
  projectId: string;
  location: string;
  allowedUsers: string[]; // Empty array means all users allowed (production)
  stripe: {
    publishableKey: string;
  };
  firebase: {
    apiKey: string;
    authDomain: string;
    projectId: string;
    storageBucket: string;
    messagingSenderId: string;
    appId: string;
  };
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

export function getConfig(): AppConfig {
  // Determine environment from NEXT_PUBLIC_ENV or default to 'dev' in local development
  const isLocalDevelopment = process.env.NODE_ENV === 'development';
  const environment = (process.env.NEXT_PUBLIC_ENV || (isLocalDevelopment ? 'dev' : undefined)) as 'dev' | 'prd';
  
  if (!environment || !['dev', 'prd'].includes(environment)) {
    throw new Error(`Invalid NEXT_PUBLIC_ENV: ${environment}. Must be 'dev' or 'prd'`);
  }
  
  // Development environment configuration
  if (environment === 'dev') {
    // Use environment variable if available, otherwise fallback to hardcoded value
    const stripePublishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || 'pk_test_51ScLjyAwwjzkYRxRWPHhRnOW8PzGvnRW8eq0gcf8wrVSTKg3AFcGeINWn7wj8TEWohZBxcmQLEUuBEEYFBc5lint00KPKFp5XN';
    
    if (!process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY) {
      console.warn('[Config] NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY not set, using hardcoded dev key');
    }
    
    return {
      environment: 'dev',
      projectId: 'antwork-app-dev-01',
      location: 'europe-west1',
      // The allowlist guards the real dev project. Against the local emulators
      // (`npm run dev:emu`) there is nothing to guard, and being a brand-new
      // signup with any throwaway address is the reason to run them.
      allowedUsers:
        process.env.NEXT_PUBLIC_FIREBASE_EMULATORS === '1'
          ? []
          : devAllowedUsers(),
      stripe: {
        publishableKey: stripePublishableKey
      },
      firebase: {
        apiKey: 'AIzaSyDivtzl7axF9euaGp9M-X4ZkCXlhI2diXQ',
        authDomain: 'antwork-app-dev-01.firebaseapp.com',
        projectId: 'antwork-app-dev-01',
        storageBucket: 'antwork-app-dev-01.firebasestorage.app',
        messagingSenderId: '560462232595',
        appId: '1:560462232595:web:a6cfb89cadfe0ac30453e6'
      },
      analytics: {
        posthog: {
          apiKey: process.env.NEXT_PUBLIC_POSTHOG_KEY || null,
          // The organization is EU-hosted. The US default was only ever
          // harmless because the env var is always set in deployed
          // environments; unset locally it silently pointed at the wrong region.
          host: process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://eu.i.posthog.com',
          uiHost: 'https://eu.posthog.com'
        }
      }
    };
  }
  
  // Production environment configuration
  // Use environment variable if available, otherwise fallback to hardcoded value
  const stripePublishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || 'pk_test_51SFFXAAwJiqMayH6mbMxQyA5kso0BAD6a25BeyCm2ykt1cxGakQOfnyqoldBNgOqG0uP7tXtsTGOMXucLka0jqb800KyldegY0';
  
  if (!process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY) {
    console.warn('[Config] NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY not set, using hardcoded prd key');
  }
  
  return {
    environment: 'prd',
    projectId: 'antwork-app-prd-01',
    location: 'europe-west1',
    allowedUsers: [], // Empty = all users allowed in production
    stripe: {
      publishableKey: stripePublishableKey
    },
    firebase: {
      apiKey: 'AIzaSyAUxKg8Ampl4QWqTbSgWbZ0MhezvL59tKM',
      authDomain: 'antwork-app-prd-01.firebaseapp.com',
      projectId: 'antwork-app-prd-01',
      storageBucket: 'antwork-app-prd-01.firebasestorage.app',
      messagingSenderId: '1001472968321',
      appId: '1:1001472968321:web:b171ea948302941f626f80'
    },
    analytics: {
      posthog: {
        apiKey: process.env.NEXT_PUBLIC_POSTHOG_KEY || null,
        host: process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://eu.i.posthog.com',
        uiHost: 'https://eu.posthog.com'
      }
    }
  };
}