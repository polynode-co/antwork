export const PLANS = {
  free: {
    id: 'free' as const,
    name: 'Free',
    description: 'For creators exploring the api',
    onboardingDescription: 'Explore the API with basic limits',
    monthlyPrice: 0,
    yearlyPrice: 0,
    features: [
      '2 social accounts',
      '20 posts / month',
      '1 workspace',
    ],
    isPopular: false,
  },
  pro: {
    id: 'pro' as const,
    name: 'Pro',
    description: 'Everything, no limits',
    onboardingDescription: 'Unlimited social accounts, posts and workspaces',
    monthlyPrice: 19,
    yearlyPrice: 182, // ~$15/mo — save 20%
    features: [
      'Unlimited social accounts',
      'Unlimited posts',
      'Unlimited workspaces',
    ],
    isPopular: false,
  },
} as const;
