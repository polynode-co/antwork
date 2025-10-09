export const FORM_CONSTANTS = {
  MAX_LENGTHS: {
    TEAM_NAME: 50,
    PROJECT_NAME: 50,
    CAMPAIGN_NAME: 50,
    POST_CONTENT: 500,
    DESCRIPTION: 200,
    HASHTAGS: 200,
    FEATURE_TITLE: 100,
    BUG_TITLE: 100,
    SUBJECT: 100,
    USE_CASE: 300,
    STEPS: 500
  },
  
  PLATFORMS: ['X', 'LinkedIn', 'Instagram', 'Facebook', 'TikTok'] as const,
  
  POSTING_FREQUENCIES: [
    { value: 'daily', label: 'Daily' },
    { value: 'weekly', label: 'Weekly' },
    { value: 'custom', label: 'Custom Schedule' }
  ] as const,
  
  PRIORITY_LEVELS: [
    { value: 'low', label: 'Low' },
    { value: 'medium', label: 'Medium' },
    { value: 'high', label: 'High' },
    { value: 'urgent', label: 'Urgent' }
  ] as const,
  
  SEVERITY_LEVELS: [
    { value: 'minor', label: 'Minor' },
    { value: 'moderate', label: 'Moderate' },
    { value: 'major', label: 'Major' },
    { value: 'critical', label: 'Critical' }
  ] as const
} as const

