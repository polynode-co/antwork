import type { SocialAccount } from '@/types/database'
import { attachedMediaTypes } from '@/lib/media/attached-media'
import type { CampaignEdit } from './campaign-targets'

/**
 * With the YouTube page on, the composer does not send a YouTube version: it
 * hands it to that page, where it gets its own approval, and sends the other
 * networks as usual.
 */

type Account = Pick<SocialAccount, 'id' | 'platform'>

/** The selected accounts whose version goes to the YouTube page. */
export function accountsForYouTubePage(input: {
  enabled: boolean
  accountIds: readonly string[]
  accounts: readonly Account[]
  /** Accounts whose post is already scheduled: they are saved in place, as before. */
  scheduledIn?: readonly string[]
}): string[] {
  if (!input.enabled) return []
  const youtube = new Set(input.accounts.filter((a) => a.platform === 'youtube').map((a) => a.id))
  return input.accountIds.filter((id) => youtube.has(id) && !input.scheduledIn?.includes(id))
}

/** The post's video, which is what the page approves. */
export const videoOf = (mediaUrls: readonly string[]): string | null =>
  mediaUrls.find((url) => attachedMediaTypes([url])[0] === 'video') ?? null

/** The saved versions without the ones handed over, or null when none is left to send in place. */
export function withoutHandedOver(edit: CampaignEdit, handedOver: readonly string[]): CampaignEdit | null {
  const left = Object.entries(edit.postIdByAccount).filter(([accountId]) => !handedOver.includes(accountId))
  return left.length ? { ...edit, postIdByAccount: Object.fromEntries(left) } : null
}
