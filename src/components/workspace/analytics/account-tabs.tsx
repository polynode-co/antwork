import type { PerformanceAccount } from '@/lib/metrics/performance'

/** An account's name as the analytics page shows it: an @handle where the network uses one. */
export function accountTabLabel(account: Pick<PerformanceAccount, 'handle' | 'name' | 'platform'>): string {
  const handle = account.handle?.replace(/^@/, '')
  if (!handle) return account.name
  // X, Instagram, Threads, TikTok, Bluesky and Telegram handles read as @handles; a LinkedIn or
  // YouTube "handle" is usually a display name and gets no @.
  return ['x', 'instagram', 'threads', 'tiktok', 'bluesky', 'mastodon', 'telegram'].includes(account.platform) ? `@${handle}` : account.name || handle
}
