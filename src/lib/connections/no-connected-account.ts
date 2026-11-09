import { buildConnectLinks, type ConnectLinks } from '@/lib/connections/connect-links';
import { workspaceSocialAccountsForAgent } from '@/lib/workspaces/agent-workspace-reads';

type Doc = Record<string, unknown>;

/**
 * The answer for a platform this workspace has no active account on: a
 * stable code, what is connected, and that platform's connect link (the
 * links get_connection_urls returns, `buildConnectLinks`), with its short
 * `copyUrl`. MCP `get_post_context` (`purpose: 'draft'`) and
 * `fetch_platform_posts` (`'read'`) answer it.
 *
 * The bare sentences it replaced could end the conversation
 * on get_post_context, and on fetch_platform_posts "No connected
 * pinterest account found." could read as "Antwork cannot read Pinterest".
 */
export async function noConnectedAccount(
  workspaceId: string,
  actorId: string,
  platform: string,
  purpose: 'draft' | 'read' = 'draft'
): Promise<Doc> {
  let links: ConnectLinks | null = null;
  try {
    links = await buildConnectLinks(actorId, workspaceId, { copyLinks: true });
  } catch (error) {
    // error-reporting: log-only — the refusal stands without the link (an unset
    // connect secret is reported where the links are built for get_connection_urls).
    console.warn('[no-connected-account] connect link unavailable:', error instanceof Error ? error.message : error);
  }
  const connected =
    links?.alreadyConnected ??
    [...new Set((await workspaceSocialAccountsForAgent(workspaceId)).map((a) => String(a.platform ?? '')).filter(Boolean))].sort();
  const connectUrl = links?.urls[platform];
  const copyUrl = links?.copyUrls?.[platform];
  const comingSoon = links?.comingSoon[platform];
  const goal = purpose === 'read' ? `To read its posts` : `To draft for ${platform}`;
  const alternative = purpose === 'read' ? 'read a connected platform' : 'draft for a connected platform';
  return {
    error: 'no_connected_account',
    message:
      `No active ${platform} account in this workspace` +
      (connected.length ? ` (connected: ${connected.join(', ')}).` : ' (no accounts connected yet).') +
      (connectUrl
        ? ` ${goal}, the user connects it first: give them connectUrl.`
        : comingSoon
          ? ` ${comingSoon}`
          : ''),
    platform,
    connectedPlatforms: connected,
    ...(connectUrl ? { connectUrl, ...(copyUrl ? { copyUrl } : {}), connectUrlExpiresAt: links?.expiresAt } : {}),
    nextStep: connectUrl
      ? 'Give the user connectUrl and ask them to say when they are done, then call list_social_accounts once.' +
        (copyUrl ? ' If tapping it does nothing, they copy copyUrl into their phone\'s browser (Safari or Chrome).' : '') +
        (connected.length ? ` Or ${alternative} (${connected.join(', ')}) instead.` : '')
      : connected.length
        ? `${alternative[0].toUpperCase()}${alternative.slice(1)} (${connected.join(', ')}) instead.`
        : 'get_connection_urls lists the platforms that can be connected.',
  };
}
