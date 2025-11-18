export const FORM_CONSTANTS = {
  MAX_LENGTHS: {
    WORKSPACE_NAME: 50,
    CAMPAIGN_NAME: 50,
    POST_CONTENT: 3000,
    DESCRIPTION: 200,
    HASHTAGS: 200,
    SUBJECT: 100
  },
  
  PLATFORMS: ['X', 'LinkedIn', 'Facebook', 'Threads', 'YouTube Shorts'] as const,
  
  POSTING_FREQUENCIES: [
    { value: 'daily', label: 'Daily' },
    { value: 'every-2-days', label: 'Every 2 Days' },
    { value: 'every-3-days', label: 'Every 3 Days' },
    { value: 'every-4-days', label: 'Every 4 Days' },
    { value: 'twice-weekly', label: 'Twice Weekly' },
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

