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
      '5 AI images / month',
      'Brand DNA & voice',
      'All MCP tools',
    ],
    isPopular: false,
  },
  solo: {
    id: 'solo' as const,
    name: 'Solo',
    description: 'Solo creators',
    onboardingDescription: 'Best for individual content creators',
    monthlyPrice: 19,
    yearlyPrice: 182, // ~$15/mo — save 20%
    features: [
      '5 social accounts',
      '100 posts / month',
      '50 AI images / month',
      'Brand DNA & voice',
      'All MCP tools',
    ],
    isPopular: false,
  },
  grow: {
    id: 'grow' as const,
    name: 'Grow',
    description: 'Growing brands',
    onboardingDescription: 'Best for startups and growing brands',
    monthlyPrice: 49,
    yearlyPrice: 470, // ~$39/mo — save 20%
    features: [
      '15 social accounts',
      'Unlimited posts',
      '200 AI images / month',
      'Brand DNA & voice',
      'All MCP tools',
    ],
    isPopular: true,
  },
  scale: {
    id: 'scale' as const,
    name: 'Scale',
    description: 'Agencies & teams',
    onboardingDescription: 'Best for agencies managing multiple brands',
    monthlyPrice: 99,
    yearlyPrice: 950, // ~$79/mo — save 20%
    features: [
      '50 social accounts',
      'Unlimited posts',
      '500 AI images / month',
      'Brand DNA & voice',
      'All MCP tools',
      'Priority support',
    ],
    isPopular: false,
  },
} as const;
