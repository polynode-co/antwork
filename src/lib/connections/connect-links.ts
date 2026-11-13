import { parseSetupClient } from '@/lib/connections/first-account-setup';
import { matchMcpClient } from '@/lib/mcp-install';
import { SOCIAL_CONNECT_TTL_SECONDS, mintConnectToken } from '@/lib/mcp-connect-token';
import { COMING_SOON_PLATFORMS, isConnectComingSoon } from '@/lib/connections/connect-intent';
import { isComingSoonExempt } from '@/lib/connections/connect-intent-server';
import { workspaceSocialAccountsForAgent } from '@/lib/workspaces/agent-workspace-reads';
import rules from '@/lib/platforms/common/platform-rules.json';
import { canUsePlatformById } from '@/lib/platforms/gated-server';
import { recentConnectAttempts, type ConnectAttemptSummary } from '@/lib/socials/connect-attempts';
import { mintConnectShortCode } from '@/lib/connections/connect-short-links';

/**
 * The links that connect (or reconnect) a social account to a workspace from
 * outside the app: MCP `get_connection_urls` (through the internal
 * `workspace/[id]/connect-urls` route) and `GET /api/v1/workspaces/{id}/connect-urls`.
 * Until 2026-10-24 the agent built its own copy in Python.
 *
 * Each link is `/connect/<platform>`, a page that forwards to the platform's
 * login at once on a computer and, on a phone, offers to open the link in the
 * real browser: these links open inside an assistant app's own browser, which
 * is not logged in to Instagram (prd, 2026-10-20). It carries a
 * `social-connect` token signed for (user, workspace), so the connect routes
 * trust the pair without a Firebase session; one token serves every platform,
 * for `SOCIAL_CONNECT_TTL_SECONDS`.
 */

/** In the order the links are listed. */
const LINK_PLATFORMS = ['linkedin', 'x', 'facebook', 'instagram', 'threads', 'youtube', 'tiktok', 'pinterest', 'bluesky', 'discord', 'mastodon', 'telegram', 'google_business', 'slack'] as const;
const CONNECT_REQUIREMENTS = rules.connectRequirements as Record<string, string>;
const COMING_SOON_NOTE = 'In platform app review; new connections open once it clears. Accounts already connected keep working.';

type Doc = Record<string, unknown>;

export interface ConnectLinks {
  /** Platform → link, for every platform that takes a new connection now. */
  urls: Record<string, string>;
  /**
   * With `copyLinks`: platform → the same link in ~45 characters
   * (`/api/c/<code>/<platform>`, connect-short-links.ts), to paste into a
   * browser when tapping the long one does nothing. Absent when it could not be saved.
   */
  copyUrls?: Record<string, string>;
  /** Platforms with an active account here, sorted. */
  alreadyConnected: string[];
  /** Platforms with a link and no active account, sorted. */
  notConnected: string[];
  /** Platforms held from new connects (`COMING_SOON_PLATFORMS`), with why. */
  comingSoon: Record<string, string>;
  /** What an account must be for its connect to succeed, as facts, per linked platform. */
  requirements: Record<string, string>;
  /** When the token in the links stops verifying. */
  expiresAt: string;
  /** The workspace's active accounts (`workspaceSocialAccountsForAgent`), avatars unsigned. */
  accounts: Doc[];
  /**
   * The latest connect attempt per platform over the last day, with how it
   * ended and the next step (`recentConnectAttempts`). Only when there were any.
   */
  connectAttempts?: ConnectAttemptSummary[];
}

/**
 * Throws when `MCP_CONNECT_SECRET` is unset (`mintConnectToken`): a link that
 * cannot verify is worse than an error.
 */
export async function buildConnectLinks(
  userId: string,
  workspaceId: string,
  {
    nowMs = Date.now(),
    client,
    copyLinks = false,
  }: { nowMs?: number; client?: string | null; copyLinks?: boolean } = {}
): Promise<ConnectLinks> {
  const token = mintConnectToken(userId, workspaceId, { nowMs });
  const base = (process.env.APP_URL || 'https://antwork.io').replace(/\/+$/, '');
  const params = new URLSearchParams({ workspaceId, userId, mcpToken: token });
  // The assistant asking, by the name people know it ("Claude Code"), so the
  // step after the login can say where to go back to. Display only, unsigned.
  const clientName = client ? parseSetupClient(matchMcpClient(client)?.name ?? client) : null;
  if (clientName) params.set('client', clientName);
  const query = params.toString();

  const comingSoon: Record<string, string> = {};
  for (const p of COMING_SOON_PLATFORMS) {
    if (isConnectComingSoon(p, isComingSoonExempt(userId))) comingSoon[p] = COMING_SOON_NOTE;
  }
  // A gated platform (`platforms/gated.ts`) is not named at all to a user who
  // may not use it: no link, no requirement, not "coming soon".
  const allowed = new Set<string>();
  for (const p of LINK_PLATFORMS) if (await canUsePlatformById(p, userId)) allowed.add(p);
  const linked = LINK_PLATFORMS.filter((p) => allowed.has(p) && !(p in comingSoon));
  const urls = Object.fromEntries(linked.map((p) => [p, `${base}/connect/${p}?${query}`]));

  const expiresAtMs = Math.floor(nowMs / 1000) * 1000 + SOCIAL_CONNECT_TTL_SECONDS * 1000;
  const [accounts, connectAttempts, code] = await Promise.all([
    workspaceSocialAccountsForAgent(workspaceId),
    recentConnectAttempts(workspaceId, nowMs),
    copyLinks && linked.length ? shortCode(query, workspaceId, expiresAtMs) : Promise.resolve(null),
  ]);
  const connected = new Set(accounts.map((a) => String(a.platform)));

  return {
    urls,
    ...(code ? { copyUrls: Object.fromEntries(linked.map((p) => [p, `${base}/api/c/${code}/${p}`])) } : {}),
    alreadyConnected: [...connected].sort(),
    notConnected: linked.filter((p) => !connected.has(p)).sort(),
    comingSoon,
    requirements: Object.fromEntries(Object.entries(CONNECT_REQUIREMENTS).filter(([p]) => p in urls)),
    expiresAt: new Date(expiresAtMs).toISOString(),
    accounts,
    ...(connectAttempts.length ? { connectAttempts } : {}),
  };
}

/** The short code, or null when it could not be saved: the long links still work. */
async function shortCode(query: string, workspaceId: string, expiresAtMs: number): Promise<string | null> {
  try {
    return await mintConnectShortCode({ query, workspaceId, expiresAtMs });
  } catch (error) {
    // error-reporting: log-only — a convenience copy of links that are in the
    // same answer; the answer stands without it.
    console.warn('[connect-links] short link not saved:', error instanceof Error ? error.message : error);
    return null;
  }
}
