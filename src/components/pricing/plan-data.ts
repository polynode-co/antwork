export const PLANS = {
  free: {
    id: 'free' as const,
    name: 'Free',
    description: 'For builders exploring the api',
    onboardingDescription: 'Explore the API with basic limits',
    monthlyPrice: 0,
    yearlyPrice: 0,
    features: [
      '2 social accounts',
      '20 posts / month',
      'Brand DNA & voice',
      'All MCP tools',
    ],
    isPopular: false,
  },
  starter: {
    id: 'starter' as const,
    name: 'Solo',
    description: 'Solo creators',
    onboardingDescription: 'Best for individual content creators',
    monthlyPrice: 19,
    yearlyPrice: 190, // ~$15.83/mo — save 20%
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
    monthlyPrice: 49,
    yearlyPrice: 470, // ~$39.17/mo — save 20%
    features: [
      '15 social accounts',
      'Unlimited posts',
      'Brand DNA & voice',
      'All MCP tools',
    ],
    isPopular: true,
  },
  business: {
    id: 'business' as const,
    name: 'Scale',
    description: 'Agencies & teams',
    onboardingDescription: 'Best for agencies managing multiple brands',
    monthlyPrice: 99,
    yearlyPrice: 950, // ~$79.17/mo — save 20%
    features: [
      '50 social accounts',
      'Unlimited posts',
      'Brand DNA & voice',
      'All MCP tools',
      'Priority support',
    ],
    isPopular: false,
  },
} as const;
