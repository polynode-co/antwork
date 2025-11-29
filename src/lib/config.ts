// Environment configuration for the app
export interface AppConfig {
  environment: 'dev' | 'stg' | 'prd';
  projectId: string;
  location: string;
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
  };
}

// Check if we're in local development (not in production build)
// OR if we are in the 'dev' environment (even if built for production)
// This allows using fallbacks in the dev deployment on Cloud Run
const isLocalDevelopment = process.env.NODE_ENV === 'development' || process.env.NEXT_PUBLIC_ENV === 'dev';

function requireEnv(name: string, fallback?: string): string {
  const value = process.env[name];
  // Check for empty string, null, or undefined
  if (!value || value.trim() === '') {
    // Use fallback if provided (for all environments)
    if (fallback !== undefined) {
      if (isLocalDevelopment) {
        console.warn(`⚠️  Missing ${name}, using fallback value for local development`);
      } else {
        console.warn(`⚠️  Missing ${name}, using fallback value. This should be set at build time.`);
      }
      return fallback;
    }
    // If no fallback provided, throw a clear error that will be caught by error boundary
    const error = new Error(`Missing required environment variable: ${name}. This variable must be set at build time.. Please check that Firebase configuration is properly set in src/lib/config.ts.`) as Error & {
      code: string;
      envVarName: string;
    };
    // Add helpful context for debugging
    error.code = 'MISSING_ENV_VAR';
    error.envVarName = name;
    throw error;
  }
  return value;
}

function requireEnvOrNull(name: string): string | null {
  return process.env[name] || null;
}

export function getConfig(): AppConfig {
  // In local development, default to 'dev' if not set
  const environment = (process.env.NEXT_PUBLIC_ENV || (isLocalDevelopment ? 'dev' : undefined)) as 'dev' | 'stg' | 'prd';
  
  if (!environment || !['dev', 'stg', 'prd'].includes(environment)) {
    throw new Error(`Invalid NEXT_PUBLIC_ENV: ${environment}. Must be 'dev', 'stg', or 'prd'`);
  }
  
  // Development environment configuration
  if (environment === 'dev') {
    return {
      environment: 'dev',
      projectId: requireEnv('NEXT_PUBLIC_PROJECT_ID', 'antwork-app-dev-01'),
      location: requireEnv('NEXT_PUBLIC_LOCATION', 'europe-west1'),
      stripe: {
        publishableKey: requireEnv('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY', 'pk_test_51SFFXAAwJiqMayH6mbMxQyA5kso0BAD6a25BeyCm2ykt1cxGakQOfnyqoldBNgOqG0uP7tXtsTGOMXucLka0jqb800KyldegY0')
      },
      firebase: {
        apiKey: requireEnv('NEXT_PUBLIC_FIREBASE_API_KEY', 'AIzaSyDivtzl7axF9euaGp9M-X4ZkCXlhI2diXQ'),
        authDomain: requireEnv('NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN', 'antwork-app-dev-01.firebaseapp.com'),
        projectId: requireEnv('NEXT_PUBLIC_FIREBASE_PROJECT_ID', 'antwork-app-dev-01'),
        storageBucket: requireEnv('NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET', 'antwork-app-dev-01.firebasestorage.app'),
        messagingSenderId: requireEnv('NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID', '560462232595'),
        appId: requireEnv('NEXT_PUBLIC_FIREBASE_APP_ID', '1:560462232595:web:a6cfb89cadfe0ac30453e6')
      },
      analytics: {
        ga4MeasurementId: null // No GA4 tracking in dev environment
      }
    };
  }
  
  // Staging environment configuration
  if (environment === 'stg') {
    return {
      environment: 'stg',
      projectId: requireEnv('NEXT_PUBLIC_PROJECT_ID', 'antwork-app-stg-01'),
      location: requireEnv('NEXT_PUBLIC_LOCATION', 'europe-west1'),
      stripe: {
        publishableKey: requireEnv('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY', 'pk_test_51SFFXAAwJiqMayH6mbMxQyA5kso0BAD6a25BeyCm2ykt1cxGakQOfnyqoldBNgOqG0uP7tXtsTGOMXucLka0jqb800KyldegY0')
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
        ga4MeasurementId: null // No GA4 tracking in staging environment
      }
    };
  }
  
  // Production environment configuration
  return {
    environment: 'prd',
    projectId: requireEnv('NEXT_PUBLIC_PROJECT_ID', 'antwork-app-prd-01'),
    location: requireEnv('NEXT_PUBLIC_LOCATION', 'europe-west1'),
    stripe: {
      publishableKey: requireEnv('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY', 'pk_test_51SFFXAAwJiqMayH6mbMxQyA5kso0BAD6a25BeyCm2ykt1cxGakQOfnyqoldBNgOqG0uP7tXtsTGOMXucLka0jqb800KyldegY0')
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
      ga4MeasurementId: requireEnvOrNull('NEXT_PUBLIC_GA4_MEASUREMENT_ID')
    }
  };
} 