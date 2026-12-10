/**
 * Whether a failed `channels.list?mine=true` on connect failed because the
 * user left a YouTube permission unticked on Google's consent screen.
 *
 * Granular consent lets a user untick any scope and still finish, so the token
 * can come back without the one that reads the channel. Google then answers
 * 403 `insufficientPermissions` (`ACCESS_TOKEN_SCOPE_INSUFFICIENT`). Trying
 * again the same way fails the same way, so this case gets its own code and
 * message: connect again and tick every YouTube permission.
 *
 * Read from either side: the token response's `scope` (what was granted) or
 * the 403's reason. The scopes requested do not change.
 */

/** Scopes any of which lets `channels.list?mine=true` read the user's channel. */
const CHANNEL_READ_SCOPES = [
  'https://www.googleapis.com/auth/youtube',
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/youtube.force-ssl',
  'https://www.googleapis.com/auth/youtubepartner',
];

const SCOPE_REASONS = ['insufficientPermissions', 'ACCESS_TOKEN_SCOPE_INSUFFICIENT'];

export function youtubePermissionsMissing(args: {
  /** The token response's space-separated `scope`, when Google sent one. */
  grantedScope: unknown;
  /** The failed channels response. */
  status: number;
  body: string;
}): boolean {
  if (args.status !== 403) return false;
  if (typeof args.grantedScope === 'string' && args.grantedScope.trim()) {
    const granted = new Set(args.grantedScope.split(/\s+/));
    if (!CHANNEL_READ_SCOPES.some((s) => granted.has(s))) return true;
  }
  return SCOPE_REASONS.some((reason) => args.body.includes(reason));
}
