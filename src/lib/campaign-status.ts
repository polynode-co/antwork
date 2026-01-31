import { Campaign } from '@/types/database'

/**
 * Get campaign status display information from Firestore status field
 * The status field in Firestore is the single source of truth
 *
 * Status values:
 * - planning: Campaign exists but plan not approved yet
 * - in_review: Plan approved, posts generated (draft), but review not completed
 * - scheduled: Review completed, but campaign hasn't started yet
 * - running: Campaign is active (between start and end dates)
 * - completed: Campaign has ended (all posts published or campaign cancelled)
 */
export function getCampaignStatus(
  campaign: Campaign
): { status: string; label: string; color: string } {
  // Use the status field from Firestore as the single source of truth
  // Cast to string to handle legacy 'published' status that may exist in database
  let status: string = campaign.status || 'planning'

  // Map legacy 'published' status to 'completed'
  if (status === 'published') {
    status = 'completed'
  }

  const statusMap: Record<string, { label: string; color: string }> = {
    planning: { label: 'Planning', color: 'bg-yellow-100 dark:bg-blue-900/30 text-yellow-700 dark:text-blue-300' },
    in_review: { label: 'In Review', color: 'bg-purple-100 text-purple-700' },
    scheduled: { label: 'Scheduled', color: 'bg-blue-100 text-blue-700' },
    running: { label: 'Running', color: 'bg-green-100 text-green-700' },
    completed: { label: 'Completed', color: 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400' }
  }

  const statusInfo = statusMap[status] || statusMap.planning

  return {
    status,
    label: statusInfo.label,
    color: statusInfo.color
  }
}

