import { ACCESS_LISTS } from '@/lib/access-lists'
import { getConfig } from '@/lib/config'
import { isInternalEmail } from '@/lib/internal-accounts'
import { GATED_PLATFORMS } from '@/lib/platforms/gated'
import { canUsePlatformForUser } from '@/lib/platforms/gated-server'
import { isComingSoonExempt } from '@/lib/connections/connect-intent-server'
import { metaCommentReplyPlatformsFor } from '@/lib/socials/meta-comments-scopes'
import { youtubeRepliesRequestedFor } from '@/lib/socials/youtube-scopes'
import { youtubePageEnabled } from '@/lib/youtube-uploads/switch'
import { FIRST_COMMENT_OPEN_PLATFORMS, type AccessFlags } from './flags'

/**
 * The server half of #2891: every decision the browser used to make against
 * lists inlined into its bundle, made here instead, for one user.
 */

/**
 * Who may use the real dev project. prd and the local emulators let everyone
 * in. On dev an empty or unreadable list lets nobody in (fail closed). A
 * plus-address of an allowed email is allowed too
 * (a plus-address of the founder's), so a fresh dev test account needs no
 * list edit.
 */
export function isEmailAllowedHere(email: string | null | undefined): boolean {
  const { devAllowlist } = getConfig()
  if (!devAllowlist) return true
  if (!email) return false
  const normalised = email.trim().toLowerCase().replace(/\+[^@]*@/, '@')
  return ACCESS_LISTS.devAllowedUsers.includes(normalised)
}

export function accessFlagsFor(user: { uid: string; email?: string | null }): AccessFlags {
  return {
    allowed: isEmailAllowedHere(user.email),
    internal: isInternalEmail(user.email),
    gatedPlatforms: GATED_PLATFORMS.filter((p) => canUsePlatformForUser(p, user)),
    comingSoonExempt: isComingSoonExempt(user.uid),
    firstCommentPlatforms: [
      ...FIRST_COMMENT_OPEN_PLATFORMS,
      ...metaCommentReplyPlatformsFor(user.uid),
      ...(youtubeRepliesRequestedFor(user.uid) ? ['youtube'] : []),
    ],
    youtubePage: youtubePageEnabled(),
  }
}
