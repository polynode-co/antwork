/**
 * A pin's destination link: where a click on the pin goes.
 *
 * Pinterest API v5 `POST /v5/pins` takes it as `link`, a URL of at most 2048
 * characters. Without one a pin is a picture that leads nowhere, which is most
 * of what a pin is for. Stored per account as `platformMetadata[accountId].pinLink`,
 * next to `pinTitle`.
 *
 * Shared by the composer (validation bar), the publish route (UTM tagging) and
 * the publisher (the final refusal), so all three agree on what a valid link is.
 */
import { tagOwnLinks } from '@/lib/social-utm';

export const PIN_LINK_MAX = 2048;

export type PinLinkProblem = 'invalid' | 'too_long';

/** Why Pinterest would refuse this link, or null when it is acceptable. */
export function pinLinkProblem(link: string): PinLinkProblem | null {
  const trimmed = link.trim();
  if (trimmed.length > PIN_LINK_MAX) return 'too_long';
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'invalid';
    if (!url.hostname.includes('.')) return 'invalid';
    return null;
  } catch {
    // error-reporting: log-only — a malformed URL is user input, answered as
    // a validation problem, not a defect.
    return 'invalid';
  }
}

/** The sentence the publisher refuses with. */
export function pinLinkProblemMessage(problem: PinLinkProblem): string {
  return problem === 'too_long'
    ? `The pin's destination link is longer than Pinterest's ${PIN_LINK_MAX}-character limit. Shorten it in the Pinterest settings next to the composer, then schedule it again.`
    : "The pin's destination link is not a valid web address. Use a full link starting with https:// in the Pinterest settings next to the composer, then schedule it again.";
}

/** This account's destination link, trimmed, or undefined when none was set. */
export function pinLinkFor(platformMetadata: unknown, accountId: string): string | undefined {
  if (!platformMetadata || typeof platformMetadata !== 'object') return undefined;
  const entry = (platformMetadata as Record<string, unknown>)[accountId];
  if (!entry || typeof entry !== 'object') return undefined;
  const link = (entry as { pinLink?: unknown }).pinLink;
  return typeof link === 'string' && link.trim() ? link.trim() : undefined;
}

/**
 * The link with UTM parameters, when it points at the workspace's own site.
 *
 * Same rule as post text (`tagOwnLinks`): only own-domain links, never a
 * parameter the author already set. Same fail-open as `tagPostText`: if tagging
 * would push the link past Pinterest's limit, the link ships as written.
 */
export function tagPinLink(
  link: string,
  opts: { website?: string; campaignId?: string }
): string {
  const tagged = tagOwnLinks(link, { platform: 'pinterest', ...opts });
  return tagged.length <= PIN_LINK_MAX ? tagged : link;
}
