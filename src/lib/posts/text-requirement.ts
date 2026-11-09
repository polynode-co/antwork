import { isTextRequired } from '@/lib/platforms/common/media-specs'

/**
 * The selected accounts that would go out with no text on a platform that
 * requires some.
 *
 * Per account, because the text is: an account with its own tailored copy is
 * judged on that copy, everyone else on the shared body. And per platform,
 * because TikTok publishes a captionless video (`isTextRequired`) — a post
 * aimed only at TikTok with an empty body is complete, not missing something.
 * So is an Instagram or Facebook story, which shows no text, and a post with
 * media on X, Facebook, Instagram or Threads.
 */
export function accountsMissingRequiredText(args: {
  selectedAccountIds: string[]
  accounts: Array<{ id: string; platform: string }>
  sharedText: string
  forkedTexts?: Record<string, string>
  /** Per-account Instagram/Facebook settings; a story there needs no text. */
  publishTypes?: Record<string, { publishType?: unknown } | undefined>
  /** Media is attached: X, Facebook, Instagram and Threads then need no text. */
  hasMedia?: boolean
}): string[] {
  const { selectedAccountIds, accounts, sharedText, forkedTexts = {}, publishTypes = {}, hasMedia = false } = args
  return selectedAccountIds.filter((id) => {
    const account = accounts.find((a) => a.id === id)
    // An unknown account is judged strictly: refusing an empty post is safe.
    if (account && !isTextRequired(account.platform, { publishType: publishTypes[id]?.publishType, hasMedia })) return false
    const text = forkedTexts[id] ?? sharedText
    return !text.trim()
  })
}
