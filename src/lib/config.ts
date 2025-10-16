// Environment configuration for the app
export interface AppConfig {
  environment: 'dev' | 'prd';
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

export function getConfig(): AppConfig {
  const environment = (process.env.NEXT_PUBLIC_ENV || 'dev') as 'dev' | 'prd';
  
  // Development environment configuration
  if (environment === 'dev') {
    return {
      environment: 'dev',
      projectId: process.env.NEXT_PUBLIC_PROJECT_ID || 'antwork-app-dev-01',
      location: process.env.NEXT_PUBLIC_LOCATION || 'europe-west1',
      stripe: {
        publishableKey: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || 'pk_test_your_test_key_here'
      },
      firebase: {
        apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "AIzaSyDivtzl7axF9euaGp9M-X4ZkCXlhI2diXQ",
        authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || "antwork-app-dev-01.firebaseapp.com",
        projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "antwork-app-dev-01",
        storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || "antwork-app-dev-01.firebasestorage.app",
        messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || "560462232595",
        appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || "1:560462232595:web:a6cfb89cadfe0ac30453e6"
      },
      analytics: {
        ga4MeasurementId: null // No GA4 tracking in dev environment
      }
    };
  }
  
  // Production environment configuration
  return {
    environment: 'prd',
    projectId: process.env.NEXT_PUBLIC_PROJECT_ID || 'antwork-app-prd-01',
    location: process.env.NEXT_PUBLIC_LOCATION || 'europe-west1', 
    stripe: {
      publishableKey: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || 'pk_live_your_live_key_here'
    },
    firebase: {
      apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "AIzaSyAUxKg8Ampl4QWqTbSgWbZ0MhezvL59tKM",
      authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || "antwork-app-prd-01.firebaseapp.com",
      projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "antwork-app-prd-01",
      storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || "antwork-app-prd-01.firebasestorage.app",
      messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || "1001472968321",
      appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || "1:1001472968321:web:b171ea948302941f626f80"
    },
    analytics: {
      ga4MeasurementId: process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID || null
    }
  };
} 