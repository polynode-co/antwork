import { mintConnectToken } from '@/lib/mcp-connect-token'
import { reauthUrl } from '@/lib/posts/account-guard'
import { reportServerError } from '@/lib/server-error-reporting'

/**
 * The signed reconnect that moves an Instagram Login account onto Unified
 * Login, where Business Discovery reads other creators. A plain reconnect keeps
 * an account on its flow (`instagram-login-variant.ts`), so the link opts in
 * (`loginVia=unified`); its callback lands on the same doc, posts and schedule
 * kept. Null when the link cannot be signed.
 */
export async function instagramCreatorReadsReauthUrl(workspaceId: string, accountId: string, actorId: string): Promise<string | null> {
  let token: string | null = null
  try {
    token = mintConnectToken(actorId, workspaceId)
  } catch (error) {
    // Only an unset MCP_CONNECT_SECRET throws: our deployment, and the answer would carry no link.
    await reportServerError(error, 'discovery.instagram_reconnect.mint', { workspaceId })
  }
  return reauthUrl(workspaceId, actorId, 'instagram', accountId, token, { loginVia: 'unified' })
}
