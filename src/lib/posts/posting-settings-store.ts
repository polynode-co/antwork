import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'
import { canInWorkspace, workspaceBillingOwner } from '@/lib/workspace-access'
import { DAILY_POST_CAPS, capTierFromUser } from '@/lib/posts/daily-cap-limits'
import {
  applyPostingPatch,
  parsePostingSettings,
  validatePostingPatch,
  type PostingSettings,
} from '@/lib/posts/posting-settings'

export type PostingUpdateOutcome =
  | { ok: true; accountId: string; platform: string; posting: PostingSettings | null }
  | { ok: false; status: number; code: string; message: string }

/**
 * The one write of an account's `posting` settings, for every surface: the
 * web (PATCH /api/socials/[accountId]), MCP `update_workspace(account_posting=)`
 * (internal account-posting route) and PATCH /api/v1/accounts/{id}.
 *
 * Who: a workspace member whose role allows `edit_settings`. The daily maximum
 * is held under the platform's on the owner's plan, the cap that pays for it.
 */
export async function updateAccountPosting(input: {
  workspaceId: string
  accountId: string
  actorId: string
  posting: unknown
}): Promise<PostingUpdateOutcome> {
  const { workspaceId, accountId, actorId } = input
  const ref = adminDb.collection('social_accounts').doc(accountId)
  const snap = await ref.get()
  const data = snap.exists ? snap.data() ?? {} : null
  if (!data || data.workspaceId !== workspaceId || data.isActive === false) {
    // error-reporting: log-only — an id from another workspace or a stale one, refused with a code.
    return {
      ok: false,
      status: 404,
      code: 'account_not_found',
      message: `Social account '${accountId}' not found in this workspace, or it has been disconnected.`,
    }
  }
  if (!(await canInWorkspace(actorId, workspaceId, 'edit_settings'))) {
    // error-reporting: log-only — the role does not allow it, refused with a code.
    return {
      ok: false,
      status: 403,
      code: 'role_forbidden',
      message: "Your role in this workspace does not allow changing an account's posting settings.",
    }
  }
  const platform = String(data.platform ?? '')
  const ownerId = await workspaceBillingOwner(workspaceId, actorId)
  const owner = (await adminDb.collection('users').doc(ownerId).get()).data()
  const platformCap = (DAILY_POST_CAPS[capTierFromUser(owner)] as Record<string, number>)[platform] ?? null
  const checked = validatePostingPatch(input.posting, platformCap)
  if (!checked.ok) {
    // error-reporting: log-only — malformed settings from the caller, refused with a code.
    return { ok: false, status: 400, code: 'invalid_posting_settings', message: checked.message }
  }
  const next = applyPostingPatch(parsePostingSettings(data.posting), checked.patch)
  await ref.update({ posting: next ?? FieldValue.delete(), updatedAt: new Date() })
  return { ok: true, accountId, platform, posting: next }
}
