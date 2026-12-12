import { mintConnectToken } from '@/lib/mcp-connect-token';
import { reauthUrl, resumeCheckoutUrl } from '@/lib/posts/account-guard';
import { reportServerError } from '@/lib/server-error-reporting';
import type { CommentsRefusal } from './service';

/**
 * Said to the AI with a `reconnect_for_comments`. Every post on the account
 * answers the same until it is reconnected: one AI met the Facebook refusal
 * 13 times over four days, post by post, with no link to give (#3543).
 */
export const RECONNECT_FOR_COMMENTS_NEXT_STEP =
  "Give the user reconnectUrl once: reconnecting this account grants Antwork the comment permission. Until they say they have reconnected, every post on this account answers the same, so skip its posts when reading or answering comments instead of asking again post by post.";

/**
 * A comments refusal as the internal routes answer it to the agent service
 * (MCP `get_post(include_comments=True)` and `reply_to_comment`, which hand
 * it to the model unchanged). A `reconnect_for_comments` carries the
 * account's signed reconnect link (`reconnectUrl`, the `/connect/<platform>`
 * handoff with `reauthenticate=true`, as `list_social_accounts`' `reauthUrl`)
 * and `nextStep`. Without a signing secret the link is the Connections page.
 */
export async function mcpCommentsRefusalBody(
  result: CommentsRefusal,
  actorId: string,
  workspaceId: string,
): Promise<Record<string, unknown>> {
  const { code, message, reason, scopes, userMessage, upgradeUrl, nextStep, youtubeReplyConsentNeeded } = result;
  const body: Record<string, unknown> = {
    error: code,
    message,
    ...(reason ? { reason } : {}),
    ...(scopes ? { scopes } : {}),
    ...(userMessage ? { userMessage, upgradeUrl } : {}),
    ...(nextStep ? { nextStep } : {}),
    ...(youtubeReplyConsentNeeded ? { youtubeReplyConsentNeeded } : {}),
  };
  if (code !== 'reconnect_for_comments') return body;
  const target = result.reconnect;
  let token: string | null = null;
  if (target) {
    try {
      token = mintConnectToken(actorId, workspaceId);
    } catch (error) {
      // Only an unset MCP_CONNECT_SECRET throws: our deployment, not the user's input.
      await reportServerError(error, 'comments.reconnect_link.mint', { workspaceId });
    }
  }
  const signed = target ? reauthUrl(workspaceId, actorId, target.platform, target.accountId, token) : null;
  return {
    ...body,
    ...(target ? { accountId: target.accountId } : {}),
    reconnectUrl: signed ?? resumeCheckoutUrl(workspaceId),
    nextStep: RECONNECT_FOR_COMMENTS_NEXT_STEP,
  };
}
