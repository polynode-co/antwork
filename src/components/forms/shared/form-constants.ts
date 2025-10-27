export const FORM_CONSTANTS = {
  MAX_LENGTHS: {
    WORKSPACE_NAME: 50,
    CAMPAIGN_NAME: 50,
    POST_CONTENT: 3000,
    DESCRIPTION: 200,
    HASHTAGS: 200,
    SUBJECT: 100
  },
  
  PLATFORMS: ['X', 'LinkedIn', 'Facebook', 'Threads'] as const,
  
  POSTING_FREQUENCIES: [
    { value: 'daily', label: 'Daily' },
    { value: 'weekly', label: 'Weekly' },
    { value: 'bi-weekly', label: 'Bi-weekly' },
    { value: 'monthly', label: 'Monthly' },
    { value: 'custom', label: 'Custom Schedule' }
  ] as const,
  
  PRIORITY_LEVELS: [
    { value: 'low', label: 'Low' },
    { value: 'medium', label: 'Medium' },
    { value: 'high', label: 'High' },
    { value: 'urgent', label: 'Urgent' }
  ] as const
} as const

