import { ScheduledPost, SocialAccount, PostMetrics } from '@/types/database'
import { constructPlatformUrl } from '@/lib/platforms/common/url-constructor'
import { isTikTokPublishId, tiktokProfileUrl } from '@/lib/platforms/tiktok/post-url'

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
    return stripQuery(decoded)
  }
  return stripQuery(url)
}

// A signed GCS URL (`…/image.png?GoogleAccessId=…`) or any CDN link with a
// query string hides its extension from an end-anchored test the same way a
// Firebase one does.
const stripQuery = (url: string): string => url.split(/[?#]/)[0]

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
    case 'bluesky':
      return '/bluesky-logo.svg'
    case 'discord':
      return '/discord-logo.svg'
    case 'mastodon':
      return '/mastodon-logo.svg'
    case 'telegram':
      return '/telegram-logo.svg'
    case 'google_business':
      return '/google-business-logo.png'
    case 'slack':
      return '/slack-logo.svg'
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
    case 'bluesky':
      return 'Bluesky'
    case 'discord':
      return 'Discord'
    case 'mastodon':
      return 'Mastodon'
    case 'telegram':
      return 'Telegram'
    case 'google_business':
      return 'Google Business Profile'
    case 'slack':
      return 'Slack'
    default:
      return platform
  }
}

// Single-account model: each post binds to exactly one social account.
// Returns the single (platform, account) tuple — or an empty array if the
// post hasn't been bound yet (draft with no target).
export const getPostPlatformAccounts = (
  post: ScheduledPost,
  socialAccounts: SocialAccount[]
): Array<{ platform: string; account: SocialAccount | null }> => {
  if (!post.accountId) return []
  const account = socialAccounts.find(acc => acc.id === post.accountId) || null
  const platform = (account?.platform || post.platform || '').toString()
  if (!platform) return []
  return [{ platform, account }]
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
    }

    // Construct using account-specific info when available (pageId, accountHandle, etc.).
    if (account && successStatus.postId) {
      // A TikTok publish id is not a video id; see tiktok/post-url.ts.
      if (platform === 'tiktok' && isTikTokPublishId(successStatus.postId)) {
        return successStatus.publishedUrl || null
      }
      const constructedUrl = constructPlatformUrl(platform, successStatus.postId, account)
      if (constructedUrl) return constructedUrl
    }

    // Fall back to the stored publishedUrl.
    if (successStatus.publishedUrl !== undefined) {
      if (platform === 'tiktok' && successStatus.publishedUrl === null) {
        return null
      }
      return successStatus.publishedUrl || null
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

/**
 * The link to show for a published post: its permalink when there is one, or,
 * for TikTok, the creator's profile. TikTok only hands out a video id for a
 * public post once moderation finishes, so a followers-only post never has a
 * permalink, and a public one may not yet. Showing nothing there read as "this
 * didn't publish"; the profile is honest about where the video is.
 */
export const getPublishedLink = (
  post: ScheduledPost,
  platform: string,
  account: SocialAccount | null
): { url: string; kind: 'post' | 'profile' } | null => {
  const url = getPublishedUrl(post, platform, account)
  if (url) return { url, kind: 'post' }
  const entry = post.platformStatus?.[platform as keyof typeof post.platformStatus]
  const succeeded = typeof entry === 'object' && entry !== null && 'status' in entry && entry.status === 'success'
  if (platform === 'tiktok' && succeeded) {
    const profile = tiktokProfileUrl(account?.accountHandle)
    if (profile) return { url: profile, kind: 'profile' }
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

/**
 * What a post is, for every list, chip and count: the platform's own result
 * for a post that was sent, the stored status for one that was not.
 *
 * `pending_approval` is a send held for a person's yes (Agency approvals), so
 * it is its own state rather than a kind of scheduled: nothing is queued.
 * A status this code does not know reads `unknown`, never `scheduled`: a
 * post the app cannot place must not look like it is on its way.
 */
export type OverallStatus = 'success' | 'failed' | 'scheduled' | 'draft' | 'pending_approval' | 'unknown'

const SENT_STATUSES: ReadonlySet<unknown> = new Set(['scheduled', 'published', 'failed'])

export const getPostOverallStatus = (post: ScheduledPost): OverallStatus => {
  if (post.status === 'draft') return 'draft'
  if (post.status === 'pending_approval') return 'pending_approval'
  // A document from before `status` existed still reads by its platform result.
  if (post.status !== undefined && !SENT_STATUSES.has(post.status)) return 'unknown'
  const platform = post.platform
  if (!platform) {
    return post.status === 'published' ? 'success' : post.status === 'failed' ? 'failed' : 'scheduled'
  }
  return getPlatformStatus(post, platform)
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
  platformStatus: OverallStatus
}


export type MadeBy = 'agent' | 'web' | 'api'

/**
 * Which surface wrote a post, from `createdVia`: the user's agent over MCP,
 * the web composer, or the REST API. Null for posts written before the field
 * existed. It names the surface, never the client, because that is all the
 * document stores.
 */
export function madeByOf(post: Pick<ScheduledPost, 'createdVia'>): MadeBy | null {
  switch (post.createdVia) {
    case 'mcp':
      return 'agent'
    case 'web':
      return 'web'
    case 'api':
      return 'api'
    default:
      return null
  }
}
