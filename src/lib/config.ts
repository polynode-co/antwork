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
    // In local development, allow fallbacks; in production/staging, fail fast
    if (isLocalDevelopment && fallback !== undefined) {
      console.warn(`⚠️  Missing ${name}, using fallback value for local development`);
      return fallback;
    }
    // In production builds, throw a clear error that will be caught by error boundary
    const error = new Error(`Missing required environment variable: ${name}. This variable must be set at build time.`) as Error & {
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
        publishableKey: requireEnv('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY', 'pk_test_your_test_key_here')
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
      projectId: requireEnv('NEXT_PUBLIC_PROJECT_ID'),
      location: requireEnv('NEXT_PUBLIC_LOCATION'),
      stripe: {
        publishableKey: requireEnv('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY')
      },
      firebase: {
        apiKey: requireEnv('NEXT_PUBLIC_FIREBASE_API_KEY'),
        authDomain: requireEnv('NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN'),
        projectId: requireEnv('NEXT_PUBLIC_FIREBASE_PROJECT_ID'),
        storageBucket: requireEnv('NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET'),
        messagingSenderId: requireEnv('NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID'),
        appId: requireEnv('NEXT_PUBLIC_FIREBASE_APP_ID')
      },
      analytics: {
        ga4MeasurementId: null // No GA4 tracking in staging environment
      }
    };
  }
  
  // Production environment configuration
  return {
    environment: 'prd',
    projectId: requireEnv('NEXT_PUBLIC_PROJECT_ID'),
    location: requireEnv('NEXT_PUBLIC_LOCATION'),
    stripe: {
      publishableKey: requireEnv('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY')
    },
    firebase: {
      apiKey: requireEnv('NEXT_PUBLIC_FIREBASE_API_KEY'),
      authDomain: requireEnv('NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN'),
      projectId: requireEnv('NEXT_PUBLIC_FIREBASE_PROJECT_ID'),
      storageBucket: requireEnv('NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET'),
      messagingSenderId: requireEnv('NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID'),
      appId: requireEnv('NEXT_PUBLIC_FIREBASE_APP_ID')
    },
    analytics: {
      ga4MeasurementId: requireEnvOrNull('NEXT_PUBLIC_GA4_MEASUREMENT_ID')
    }
  };
} 