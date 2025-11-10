import { Campaign, ScheduledPost } from '@/types/database'

/**
 * Calculate campaign status based on workflow: planning -> in review -> scheduled -> running -> published
 * 
 * Status sequence:
 * 1. Planning: Campaign exists but no plan OR plan exists but no posts generated
 * 2. In Review: Plan approved, posts generated (draft), but review not completed
 * 3. Scheduled: Review completed, but campaign hasn't started yet
 * 4. Running: Campaign is active (between start and end dates)
 * 5. Published: Campaign has ended
 */
export function getCampaignStatus(
  campaign: Campaign,
  campaignPosts: ScheduledPost[],
  hasPlan: boolean = false
): { status: string; label: string; color: string } {
  const now = new Date()
  
  // If campaign is manually paused, show paused
  if (campaign.status === 'paused') {
    return { status: 'paused', label: 'Paused', color: 'bg-gray-100 text-gray-700' }
  }
  
  // Check if there are draft posts (in review)
  const hasDraftPosts = campaignPosts.some(post => post.status === 'draft')
  
  // Check if review is completed
  const reviewCompleted = !!campaign.reviewCompletedAt
  
  // Status sequence: planning -> in review -> scheduled -> running -> published
  
  // 1. Planning: Campaign exists but no plan OR plan exists but no posts generated
  if (!hasPlan || (!reviewCompleted && campaignPosts.length === 0)) {
    return { status: 'planning', label: 'Planning', color: 'bg-yellow-100 text-yellow-700' }
  }
  
  // 2. In Review: Plan approved, posts generated (draft), but review not completed
  if (hasDraftPosts && !reviewCompleted) {
    return { status: 'in review', label: 'In Review', color: 'bg-orange-100 text-orange-700' }
  }
  
  // 3. Scheduled: Review completed, but campaign hasn't started yet
  if (reviewCompleted && campaign.startDate) {
    const startDate = new Date(campaign.startDate)
    if (now < startDate) {
      return { status: 'scheduled', label: 'Scheduled', color: 'bg-blue-100 text-blue-700' }
    }
  }
  
  // 4. Running: Campaign is active (between start and end dates)
  if (campaign.startDate && campaign.endDate) {
    const startDate = new Date(campaign.startDate)
    const endDate = new Date(campaign.endDate)
    
    if (now >= startDate && now <= endDate) {
      return { status: 'running', label: 'Running', color: 'bg-green-100 text-green-700' }
    }
  }
  
  // 5. Published: Campaign has ended
  if (campaign.endDate) {
    const endDate = new Date(campaign.endDate)
    if (now > endDate) {
      return { status: 'published', label: 'Published', color: 'bg-purple-100 text-purple-700' }
    }
  }
  
  // Fallback
  return { status: 'planning', label: 'Planning', color: 'bg-yellow-100 text-yellow-700' }
}

