import { ScheduledPost, SocialAccount } from '@/types/database'
import { constructPlatformUrl } from '@/lib/platforms/common/url-constructor'

// Helper function to detect if a media URL is a video
export const isVideoUrl = (url: string): boolean => {
  // Extract path from Firebase Storage URL if needed
  const pathMatch = url.match(/\/o\/(.+?)(\?|$)/)
  const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
  
  // Check for video extensions
  const videoExtensions = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i
  return videoExtensions.test(path) || videoExtensions.test(url)
}

// Helper function to get platform status
export const getPlatformStatus = (post: ScheduledPost, platform: string): 'success' | 'failed' | 'scheduled' | 'draft' => {
  const status = post.platformStatus?.[platform as keyof typeof post.platformStatus]
  
  // If post is draft, all platforms are draft
  if (post.status === 'draft') return 'draft'
  
  // If post is scheduled and not yet published, check if platform has status
  if (post.status === 'scheduled' && post.scheduledFor > new Date()) {
    if (!status) return 'scheduled'
  }
  
  // Handle string status
  if (status === 'success') return 'success'
  if (status === 'failed') return 'failed'
  
  // Handle object status
  if (typeof status === 'object' && status !== null && 'status' in status) {
    if (status.status === 'success') return 'success'
    if (status.status === 'failed') return 'failed'
  }
  
  // If post is published but platform status is not set, assume success
  if (post.status === 'published' || (post.status === 'scheduled' && post.scheduledFor <= new Date())) {
    return 'success'
  }
  
  return 'scheduled'
}

// Get platform logo path
export const getPlatformLogo = (platform: string): string | null => {
  switch (platform) {
    case 'linkedin':
      return '/linkedin-logo.svg'
    case 'x':
      return '/x-logo.svg'
    case 'facebook':
      return '/facebook-logo.svg'
    case 'threads':
      return '/threads-logo.webp'
    case 'youtube':
      return '/youtube-logo.svg'
    case 'instagram':
      return '/instagram-logo.png'
    case 'reddit':
      return '/reddit-logo.svg'
    case 'tiktok':
      return '/tiktok-logo.svg'
    case 'pinterest':
      return '/pinterest-logo.svg'
    default:
      return null
  }
}

// Get platform display name
export const getPlatformDisplayName = (platform: string): string => {
  switch (platform) {
    case 'x':
      return 'X (Twitter)'
    case 'linkedin':
      return 'LinkedIn'
    case 'facebook':
      return 'Facebook'
    case 'threads':
      return 'Threads'
    case 'youtube':
      return 'YouTube'
    case 'instagram':
      return 'Instagram'
    case 'reddit':
      return 'Reddit'
    case 'tiktok':
      return 'TikTok'
    case 'pinterest':
      return 'Pinterest'
    default:
      return platform
  }
}

// Helper function to extract platforms and accounts from a post
export const getPostPlatformAccounts = (
  post: ScheduledPost, 
  socialAccounts: SocialAccount[]
): Array<{ platform: string; account: SocialAccount | null }> => {
  const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'reddit', 'tiktok', 'pinterest']
  const result: Array<{ platform: string; account: SocialAccount | null }> = []
  const seen = new Set<string>()
  
  for (const platformOrId of post.platforms) {
    // Check if it's already a platform name
    if (supportedPlatforms.includes(platformOrId)) {
      const key = `platform-${platformOrId}`
      if (!seen.has(key)) {
        seen.add(key)
        result.push({ platform: platformOrId, account: null })
      }
    } else {
      // Otherwise, treat it as an account ID and look it up
      const account = socialAccounts.find(acc => acc.id === platformOrId)
      if (account && account.platform) {
        const key = `account-${account.id}`
        if (!seen.has(key)) {
          seen.add(key)
          result.push({ platform: account.platform, account })
        }
      }
    }
  }
  
  return result
}

// Get published URL for a platform
export const getPublishedUrl = (
  post: ScheduledPost,
  platform: string,
  account: SocialAccount | null
): string | null => {
  const platformStatus = post.platformStatus?.[platform as keyof typeof post.platformStatus]
  
  // Handle object status with publishedUrl or postId
  if (typeof platformStatus === 'object' && platformStatus !== null && 'status' in platformStatus && platformStatus.status === 'success') {
    const successStatus = platformStatus as { publishedUrl?: string; postId?: string }
    
    // If we have a publishedUrl, use it
    if (successStatus.publishedUrl) {
      return successStatus.publishedUrl
    }
    
    // If we have a postId and account info, try to construct the URL
    if (successStatus.postId && account) {
      const constructedUrl = constructPlatformUrl(platform, successStatus.postId, account)
      return constructedUrl || null
    }
  }
  
  // Handle string status 'success' - check if post is published
  if (platformStatus === 'success' || (post.status === 'published' || (post.status === 'scheduled' && post.scheduledFor <= new Date()))) {
    // If platformStatus is just 'success' string, we might not have URL/postId info
    // But we can check if there's a postId in the object form elsewhere
    // For now, return null if we don't have the necessary info
    return null
  }
  
  return null
}

// Get date display for a post
export const getDateDisplay = (post: ScheduledPost): string => {
  if (post.status === 'draft') {
    return `Last edited ${post.updatedAt.toLocaleDateString('en-US', { 
      month: 'short', 
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    })}`
  }
  
  return `${post.scheduledFor.toLocaleDateString('en-US', { 
    month: 'short', 
    day: 'numeric',
    year: 'numeric'
  })} at ${post.scheduledFor.toLocaleTimeString('en-US', { 
    hour: '2-digit', 
    minute: '2-digit' 
  })}`
}

// Helper function to get overall post status (for content pieces view)
export const getPostOverallStatus = (post: ScheduledPost): 'success' | 'failed' | 'scheduled' | 'draft' => {
  if (post.status === 'draft') return 'draft'
  if (post.status === 'failed') return 'failed'
  if (post.status === 'published') return 'success'
  
  // For scheduled posts, check if any platform has failed
  if (post.platformStatus) {
    const hasFailure = Object.values(post.platformStatus).some(status => {
      if (typeof status === 'object' && status !== null && 'status' in status) {
        return status.status === 'failed'
      }
      return status === 'failed'
    })
    if (hasFailure) return 'failed'
    
    // Check if all platforms are published
    const allPublished = Object.values(post.platformStatus).every(status => {
      if (typeof status === 'object' && status !== null && 'status' in status) {
        return status.status === 'success'
      }
      return status === 'success'
    })
    if (allPublished) return 'success'
  }
  
  // Check if scheduled time has passed
  if (post.scheduledFor <= new Date()) {
    return 'success' // Assume published if past scheduled time
  }
  
  return 'scheduled'
}

// Type for expanded post rows
export interface PostPlatformRow {
  post: ScheduledPost
  platform: string
  account: SocialAccount | null
  platformStatus: 'success' | 'failed' | 'scheduled' | 'draft'
}

