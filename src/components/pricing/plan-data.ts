export const PLANS = {
  starter: {
    id: 'starter' as const,
    name: 'Starter',
    description: 'Best for solo creators building their online presence',
    onboardingDescription: 'Best for individual content creators',
    price: '€19',
    features: [
      '5 social accounts',
      '1 workspace',
      "50 scheduled posts",
      "200 AI credits/month",
      "AntworkAI",
    ],
    isPopular: false,
  },
  growth: {
    id: 'growth' as const,
    name: 'Growth',
    description: 'Perfect for startups and small brands scaling their reach',
    onboardingDescription: 'Best for startups and small brands',
    price: '€29',
    features: [
      '15 social accounts',
      '5 workspaces',
      '300 scheduled posts',
      '600 AI credits/month',
      'AntworkAI',
    ],
    isPopular: false,
  },
  business: {
    id: 'business' as const,
    name: 'Business',
    description: 'Best for businesses and organizations',
    onboardingDescription: 'Best for businesses and organizations',
    price: '€89',
    features: [
      '100 social accounts',
      '50 workspaces',
      'Unlimited scheduled posts',
      '3,000 AI credits/month',
      'Priority support',

    ],
    isPopular: true,
  },
  agency: {
    id: 'agency' as const,
    name: 'Agency',
    description: 'Best for agencies with multiple clients',
    onboardingDescription: 'Best for agencies with multiple clients',
    price: '€249',
    features: [
      '500 social accounts',
      '100 workspaces',
      'Unlimited scheduled posts',
      '8,000 AI credits/month',
      'Priority support',
    ],
    isPopular: false,
  },
} as const;

