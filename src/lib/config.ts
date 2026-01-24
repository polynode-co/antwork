// Environment configuration for the app
export interface AppConfig {
  environment: 'dev' | 'stg' | 'prd';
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
    ga4MeasurementId: string | null;
    posthog: {
      apiKey: string | null;
      host: string; // Default: 'https://us.i.posthog.com' or 'https://eu.i.posthog.com'
    };
  };
}

export function getConfig(): AppConfig {
  // Determine environment from NEXT_PUBLIC_ENV or default to 'dev' in local development
  const isLocalDevelopment = process.env.NODE_ENV === 'development';
  const environment = (process.env.NEXT_PUBLIC_ENV || (isLocalDevelopment ? 'dev' : undefined)) as 'dev' | 'stg' | 'prd';
  
  if (!environment || !['dev', 'stg', 'prd'].includes(environment)) {
    throw new Error(`Invalid NEXT_PUBLIC_ENV: ${environment}. Must be 'dev', 'stg', or 'prd'`);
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
      allowedUsers: [
        'tester-1@example.com',
        'tester-2@example.com',
        'iker.gonzalez@antwork.io',
        'internal-3@example.com',
        'internal-2@example.com',
      ],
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
        ga4MeasurementId: null, // No GA4 tracking in dev environment
        posthog: {
          apiKey: process.env.NEXT_PUBLIC_POSTHOG_KEY || null,
          host: process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com'
        }
      }
    };
  }
  
  // Staging environment configuration
  if (environment === 'stg') {
    // Use environment variable if available, otherwise fallback to hardcoded value
    const stripePublishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || 'pk_test_51ScLtvBJGuWC8iDLOfizj0hODv7hGb8FooxeHV9ngg1WGNUjg4JuKrHIWzMrE8mPqOopy0nchZ0Oyx2Yjfanvk7Z00qKxyKhPN';
    
    if (!process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY) {
      console.warn('[Config] NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY not set, using hardcoded stg key');
    }
    
    return {
      environment: 'stg',
      projectId: 'antwork-app-stg-01',
      location: 'europe-west1',
      allowedUsers: [
        'tester-1@example.com',
        'tester-2@example.com',
        'iker.gonzalez@antwork.io',
        'internal-3@example.com',
        'internal-2@example.com',
      ],
      stripe: {
        publishableKey: stripePublishableKey
      },
      firebase: {
        apiKey: 'AIzaSy-example-staging-key-00000000000',
        authDomain: 'antwork-app-stg-01.firebaseapp.com',
        projectId: 'antwork-app-stg-01',
        storageBucket: 'antwork-app-stg-01.firebasestorage.app',
        messagingSenderId: '000000000000',
        appId: '1:000000000000:web:0000000000000000000000'
      },
      analytics: {
        ga4MeasurementId: null, // No GA4 tracking in staging environment
        posthog: {
          apiKey: process.env.NEXT_PUBLIC_POSTHOG_KEY || null,
          host: process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com'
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
      ga4MeasurementId: 'G-B2213CVP3E', // GA4 tracking for production
      posthog: {
        apiKey: process.env.NEXT_PUBLIC_POSTHOG_KEY || null,
        host: process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com'
      }
    }
  };
} 