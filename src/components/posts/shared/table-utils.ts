import { ScheduledPost, SocialAccount, PostMetrics } from '@/types/database'
import { constructPlatformUrl } from '@/lib/platforms/common/url-constructor'

// Extract the underlying file path from a URL, unwrapping Firebase Storage
// object paths and internal image proxy URLs so extension checks work even
// when query strings like `?alt=media&token=...` are present.
const extractMediaPath = (url: string): string => {
  const pathMatch = url.match(/\/o\/(.+?)(\?|$)/)
  if (pathMatch && pathMatch[1]) {
    return decodeURIComponent(pathMatch[1])
  }
  const proxyMatch = url.match(/proxy\?url=(.+?)(&|$)/)
  if (proxyMatch && proxyMatch[1]) {
    const decoded = decodeURIComponent(proxyMatch[1])
    const nestedPathMatch = decoded.match(/\/o\/(.+?)(\?|$)/)
    if (nestedPathMatch && nestedPathMatch[1]) {
      return decodeURIComponent(nestedPathMatch[1])
    }
    return decoded
  }
  return url
}

// Helper function to detect if a media URL is a video
export const isVideoUrl = (url: string): boolean => {
  const path = extractMediaPath(url)
  const videoExtensions = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i
  return videoExtensions.test(path) || videoExtensions.test(url)
}

// Helper function to detect if a media URL is an image
export const isImageUrl = (url: string): boolean => {
  const path = extractMediaPath(url)
  return /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(path)
}

// Helper function to detect if a media URL is a PDF
export const isPdfUrl = (url: string): boolean => {
  const path = extractMediaPath(url)
  return /\.pdf$/i.test(path)
}

// Helper function to get platform status
export const getPlatformStatus = (post: ScheduledPost, platform: string): 'success' | 'failed' | 'scheduled' | 'draft' => {
  const status = post.platformStatus?.[platform as keyof typeof post.platformStatus]
  
  // If post is draft, all platforms are draft
  if (post.status === 'draft') return 'draft'
  
  // Check if scheduled time has passed
  const isPastScheduledTime = post.scheduledFor <= new Date()
  
  // If post is scheduled and not yet published, check if platform has status
  if (post.status === 'scheduled' && !isPastScheduledTime) {
    if (!status) return 'scheduled'
  }
  
  // Handle explicit string status
  if (status === 'success') return 'success'
  if (status === 'failed') return 'failed'
  
  // Handle explicit object status
  if (typeof status === 'object' && status !== null && 'status' in status) {
    if (status.status === 'success') return 'success'
    if (status.status === 'failed') return 'failed'
  }
  
  // If there's no explicit status recorded:
  // - Keep as 'scheduled' even if time has passed, since platforms publish asynchronously
  // - Only mark as 'failed' if we have explicit failure status or if publishing has definitely completed
  // - Platforms publish via Cloud Tasks independently, so we need to wait for all to complete
  // - Don't mark as failed prematurely - wait for explicit status from the platform
  
  // Still scheduled, no status yet (publishing may still be in progress)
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
  const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'tiktok', 'pinterest']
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
    const successStatus = platformStatus as { 
      publishedUrl?: string | null; 
      postId?: string;
      accountResults?: { [accountId: string]: { postId?: string; publishedUrl?: string } };
    }
    
    // FIRST PRIORITY: If we have account-specific results, use those (most accurate)
    if (account && successStatus.accountResults && successStatus.accountResults[account.id]) {
      const accountResult = successStatus.accountResults[account.id]
      
      // Use account-specific publishedUrl if available
      if (accountResult.publishedUrl !== undefined) {
        if (platform === 'tiktok' && accountResult.publishedUrl === null) {
          return null
        }
        return accountResult.publishedUrl || null
      }
      
      // Otherwise, construct URL using account-specific postId
      if (accountResult.postId) {
        if (platform === 'tiktok' && accountResult.postId.startsWith('v_pub_file~v2-1.')) {
          return null
        }
        const constructedUrl = constructPlatformUrl(platform, accountResult.postId, account)
        if (constructedUrl) {
          return constructedUrl
        }
      }
    }
    
    // SECOND PRIORITY: If we have account info and a postId, construct URL using account-specific data
    // This ensures the URL structure is correct for the account (e.g., Facebook pageId)
    if (account && successStatus.postId) {
      // Check if this is a TikTok private post (publishId format, not actual video ID)
      if (platform === 'tiktok' && successStatus.postId.startsWith('v_pub_file~v2-1.')) {
        return null
      }
      // Construct URL using account-specific information (pageId, accountHandle, etc.)
      // Note: This might use a postId from another account, but the URL structure will be correct
      const constructedUrl = constructPlatformUrl(platform, successStatus.postId, account)
      if (constructedUrl) {
        return constructedUrl
      }
    }
    
    // THIRD PRIORITY: Use stored publishedUrl (fallback for backward compatibility)
    if (successStatus.publishedUrl !== undefined) {
      if (platform === 'tiktok' && successStatus.publishedUrl === null) {
        return null
      }
      // Only use stored publishedUrl if we don't have account info to construct a better one
      if (!account || !successStatus.postId) {
        return successStatus.publishedUrl || null
      }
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
    return '—'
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

export const getCreatedDateDisplay = (post: ScheduledPost): string => {
  if (!post.createdAt) {
    return '—'
  }
  
  return `${post.createdAt.toLocaleDateString('en-US', { 
    month: 'short', 
    day: 'numeric',
    year: 'numeric'
  })} at ${post.createdAt.toLocaleTimeString('en-US', { 
    hour: '2-digit', 
    minute: '2-digit' 
  })}`
}

// Helper function to get overall post status (for content pieces view)
export const getPostOverallStatus = (
  post: ScheduledPost, 
  socialAccounts?: SocialAccount[],
  platformAccounts?: Array<{ platform: string; account: SocialAccount | null }>
): 'success' | 'failed' | 'scheduled' | 'draft' => {
  if (post.status === 'draft') return 'draft'
  
  // Get all platforms that this post should be published to
  const platformsToPublish = post.platforms || []
  
  // If no platforms, return scheduled
  if (platformsToPublish.length === 0) {
    return 'scheduled'
  }
  
  // Extract platform names from ALL target accounts
  // platformStatus is keyed by platform name, so we need to determine which platform names to check
  // We need to check ALL platforms that have accounts, including multiple accounts of the same platform
  const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'tiktok', 'pinterest']
  const platformNamesToCheck = new Set<string>()
  
  // If platformAccounts are provided directly, use them (most accurate - includes all accounts)
  if (platformAccounts && platformAccounts.length > 0) {
    // Extract unique platform names from all accounts
    platformAccounts.forEach(({ platform }) => {
      if (platform && supportedPlatforms.includes(platform)) {
        platformNamesToCheck.add(platform)
      }
    })
  } else {
    // Otherwise, extract from platformsToPublish
    // First, collect platform names directly from platforms array
    for (const platformOrId of platformsToPublish) {
      if (supportedPlatforms.includes(platformOrId)) {
        platformNamesToCheck.add(platformOrId)
      } else if (socialAccounts) {
        // If we have socialAccounts, look up ALL account IDs to get platform names
        // This ensures we check all accounts, including multiple accounts of the same platform
        const matchingAccounts = socialAccounts.filter(acc => acc.id === platformOrId)
        matchingAccounts.forEach(account => {
          if (account?.platform) {
            platformNamesToCheck.add(account.platform)
          }
        })
      }
    }
  }
  
  // If we have platformStatus, check each platform that should be published
  if (post.platformStatus && Object.keys(post.platformStatus).length > 0 && platformNamesToCheck.size > 0) {
    // Get statuses only for platforms that are in platformsToPublish
    // This ensures we don't check old platform statuses for platforms that were removed
    const platformStatuses: Array<'success' | 'failed' | undefined> = []
    
    for (const platformName of Array.from(platformNamesToCheck)) {
      const status = post.platformStatus[platformName as keyof typeof post.platformStatus]
      if (status) {
        if (typeof status === 'object' && status !== null && 'status' in status) {
          platformStatuses.push(status.status as 'success' | 'failed')
        } else if (status === 'success' || status === 'failed') {
          platformStatuses.push(status)
        }
      } else {
        // Platform is in platformsToPublish but has no status yet
        platformStatuses.push(undefined)
      }
    }
    
    // If no platform statuses found, keep as scheduled
    // Publishing may still be in progress, don't mark as failed prematurely
    if (platformStatuses.length === 0) {
      return 'scheduled'
    }
    
    // Check if all platforms have completed (no undefined statuses)
    const allCompleted = platformStatuses.every(status => status !== undefined)
    
    if (!allCompleted) {
      // Not all platforms have completed yet - keep as scheduled
      // Platforms publish asynchronously via Cloud Tasks, so we need to wait for all to complete
      // Don't mark as failed just because time has passed - publishing may still be in progress
      return 'scheduled'
    }
    
    // All platforms have completed - now we can determine final status
    // Check if all platforms have succeeded
    const allSuccess = platformStatuses.every(status => status === 'success')
    
    if (allSuccess) {
      // All platforms succeeded
      return 'success'
    }
    
    // Check if any platform has failed
    const hasFailure = platformStatuses.some(status => status === 'failed')
    if (hasFailure) {
      // At least one platform failed
      return 'failed'
    }
    
    // All completed but status is neither all success nor any failure (shouldn't happen, but handle it)
    return 'scheduled'
  } else {
    // No platformStatus at all, or no platform names found in post.platforms
    // Keep as scheduled - publishing may not have started yet or may still be in progress
    // Don't mark as failed just because time has passed - wait for explicit status
  }
  
  return 'scheduled'
}

// Aggregate metrics across all platforms for a post
export const getAggregatedMetrics = (post: ScheduledPost): PostMetrics | null => {
  if (!post.platformMetrics) return null

  const platforms = Object.values(post.platformMetrics).filter(Boolean)
  if (platforms.length === 0) return null

  const aggregated: PostMetrics = { likes: 0, comments: 0, shares: 0, impressions: 0 }
  for (const pm of platforms) {
    if (!pm?.metrics) continue
    aggregated.likes += pm.metrics.likes ?? 0
    aggregated.comments += pm.metrics.comments ?? 0
    aggregated.shares += pm.metrics.shares ?? 0
    aggregated.impressions += pm.metrics.impressions ?? 0
  }

  return aggregated
}

// Format a metric number for display (e.g., 1200 → "1.2K", 1500000 → "1.5M")
export const formatMetricNumber = (n: number): string => {
  if (n >= 1_000_000) {
    const val = n / 1_000_000
    return val % 1 === 0 ? `${val}M` : `${val.toFixed(1)}M`
  }
  if (n >= 1_000) {
    const val = n / 1_000
    return val % 1 === 0 ? `${val}K` : `${val.toFixed(1)}K`
  }
  return String(n)
}

// Type for expanded post rows
export interface PostPlatformRow {
  post: ScheduledPost
  platform: string
  account: SocialAccount | null
  platformStatus: 'success' | 'failed' | 'scheduled' | 'draft'
}

