import { getAdminDb } from '@/lib/firebase-admin'

/**
 * Whether a new Facebook connect should ask Meta to show the Page picker again
 * (`auth_type=rerequest`).
 *
 * Once a person has granted the app, a plain dialog says "You previously logged
 * in to Antwork" and reuses the Pages ticked the first time; the picker is
 * behind "Edit settings" (older wording: "Edit previous settings"), while the
 * default button, Continue, keeps the earlier Pages. So pressing Connect
 * again to add a second Page comes back with the same Pages. `rerequest` brings
 * the picker back without a password prompt.
 *
 * True when this workspace already has a Facebook Page, or when this person
 * connected one in any workspace: either means Meta holds an earlier grant.
 * A first-ever connect keeps the plain dialog. A failed read means the plain
 * dialog too, which is what every connect was before this existed.
 */
export async function shouldRepickFacebookPages(args: {
  userId: string | null | undefined
  workspaceId: string
}): Promise<boolean> {
  const { userId, workspaceId } = args
  try {
    const accounts = getAdminDb().collection('social_accounts')
    const inWorkspace = await accounts
      .where('workspaceId', '==', workspaceId)
      .where('platform', '==', 'facebook')
      .limit(1)
      .get()
    if (!inWorkspace.empty) return true
    if (!userId || userId.startsWith('client:')) return false
    const byUser = await accounts
      .where('connectedBy', '==', userId)
      .where('platform', '==', 'facebook')
      .limit(1)
      .get()
    return !byUser.empty
  } catch (error) {
    // error-reporting: log-only — without the read the connect is the plain
    // one, as it always was; the picker is still behind "Edit settings".
    console.warn('[facebook] could not tell whether Pages were granted before', error)
    return false
  }
}
