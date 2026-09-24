import { isTextRequired } from '@/lib/platforms/common/media-specs'

/**
 * The selected accounts that would go out with no text on a platform that
 * requires some.
 *
 * Per account, because the text is: an account with its own tailored copy is
 * judged on that copy, everyone else on the shared body. And per platform,
 * because TikTok publishes a captionless video (`isTextRequired`) — a post
 * aimed only at TikTok with an empty body is complete, not missing something.
 */
export function accountsMissingRequiredText(args: {
  selectedAccountIds: string[]
  accounts: Array<{ id: string; platform: string }>
  sharedText: string
  forkedTexts?: Record<string, string>
}): string[] {
  const { selectedAccountIds, accounts, sharedText, forkedTexts = {} } = args
  return selectedAccountIds.filter((id) => {
    const account = accounts.find((a) => a.id === id)
    // An unknown account is judged strictly: refusing an empty post is safe.
    if (account && !isTextRequired(account.platform)) return false
    const text = forkedTexts[id] ?? sharedText
    return !text.trim()
  })
}
