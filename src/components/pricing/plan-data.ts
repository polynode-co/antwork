export const PLANS = {
  starter: {
    id: 'starter' as const,
    name: 'Solo',
    description: 'Solo creators',
    onboardingDescription: 'Best for individual content creators',
    price: '$19',
    features: [
      '5 social accounts',
      '100 posts / month',
      'Brand DNA & voice',
      'All MCP tools',
    ],
    isPopular: false,
  },
  pro: {
    id: 'pro' as const,
    name: 'Grow',
    description: 'Growing brands',
    onboardingDescription: 'Best for startups and growing brands',
    price: '$49',
    features: [
      '15 social accounts',
      'Unlimited posts',
    ],
    isPopular: true,
  },
  business: {
    id: 'business' as const,
    name: 'Scale',
    description: 'Agencies & teams',
    onboardingDescription: 'Best for agencies managing multiple brands',
    price: '$99',
    features: [
      '50 social accounts',
      'Unlimited posts',
      'Priority support',
    ],
    isPopular: false,
  },
} as const;
