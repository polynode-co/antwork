// Environment configuration for the frontend
export interface AppConfig {
  environment: 'dev' | 'prd';
  projectId: string;
  location: string;
  stripe: {
    publishableKey: string;
  };
}

export function getConfig(): AppConfig {
  const environment = (process.env.NEXT_PUBLIC_ENV || 'dev') as 'dev' | 'prd';
  
  // Development environment configuration
  if (environment === 'dev') {
    return {
      environment: 'dev',
      projectId: process.env.NEXT_PUBLIC_PROJECT_ID || 'other-project-dev-01',
      location: process.env.NEXT_PUBLIC_LOCATION || 'europe-west1',
      stripe: {
        publishableKey: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || 'pk_test_your_test_key_here'
      }
    };
  }
  
  // Production environment configuration
  return {
    environment: 'prd',
    projectId: process.env.NEXT_PUBLIC_PROJECT_ID || '000000000000',
    location: process.env.NEXT_PUBLIC_LOCATION || 'europe-west1', 
    stripe: {
      publishableKey: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || 'pk_live_your_live_key_here'
    }
  };
} 