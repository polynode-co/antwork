import type { SocialAccount } from '@/types/database';
import { LINKEDIN_API_VERSION } from './api-version';
import { getJsonWithRefresh } from '../common/followers';
import { isTokenExpired } from '../common/token-utils';
import { refreshLinkedInToken } from './token';

/**
 * Find a LinkedIn Page (company, showcase or school) to @mention in a post.
 *
 * LinkedIn links a mention only when the post carries the page's
 * organization URN AND the linked text is the page's exact registered name
 * (case-sensitive, "Acme Inc." not "Acme"). Both come from here.
 *
 * Lookup is exact: by the page's URL / vanity name (`linkedin.com/company/acme`
 * → `acme`) or by its numeric id. Keyword search (`/v2/companySearch`) is
 * restricted to selected partners, so there is no "type a name, pick a page".
 * Neither call needs the member to administer the page; both run on the
 * `rw_organization_admin` scope every LinkedIn connection already grants.
 * https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-lookup-api
 *
 * People cannot be looked up at all (no public member search), so person
 * mentions stay limited to the user's own connected accounts.
 */

export interface LinkedInCompany {
  /** `urn:li:organization:{id}`, what the mention annotation points at. */
  urn: string;
  /** The exact registered name the post text must contain. */
  name: string;
  vanityName?: string;
}

export type LinkedInCompanyRef = { kind: 'id'; id: string } | { kind: 'vanity'; vanityName: string };

const PAGE_PATH = /linkedin\.com\/(?:company|showcase|school)\/([^/?#\s]+)/i;

/**
 * What the user or model handed us, as something LinkedIn can look up.
 * Accepts a page URL, an organization URN, a numeric id or a bare vanity name
 * ("acme", "Acme Corp" → "acme-corp"). Null when it is none of those.
 */
export function parseLinkedInCompanyRef(input: string): LinkedInCompanyRef | null {
  const raw = input.trim().replace(/^@/, '');
  if (!raw) return null;

  const urn = raw.match(/^urn:li:organization:(\d+)$/);
  if (urn) return { kind: 'id', id: urn[1] };

  const page = raw.match(PAGE_PATH);
  if (page) {
    const segment = decodeURIComponent(page[1]);
    return /^\d+$/.test(segment) ? { kind: 'id', id: segment } : { kind: 'vanity', vanityName: segment.toLowerCase() };
  }
  // Some other URL (a website, a profile): not a LinkedIn Page.
  if (/^https?:\/\/|\//.test(raw)) return null;

  if (/^\d+$/.test(raw)) return { kind: 'id', id: raw };

  const vanityName = raw.toLowerCase().replace(/\s+/g, '-');
  return /^[\p{L}\p{N}][\p{L}\p{N}._-]*$/u.test(vanityName) ? { kind: 'vanity', vanityName } : null;
}

export class LinkedInCompanyLookupError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'LinkedInCompanyLookupError';
  }

  /** The token is the problem: the user has to reconnect LinkedIn. */
  get isAuthFailure(): boolean {
    return this.status === 401 || this.status === 403;
  }
}

interface OrganizationElement {
  id?: number | string;
  localizedName?: string;
  vanityName?: string;
}

function toCompany(element: OrganizationElement | undefined): LinkedInCompany | null {
  if (!element?.id || !element.localizedName) return null;
  return {
    urn: `urn:li:organization:${element.id}`,
    name: element.localizedName,
    ...(element.vanityName && { vanityName: element.vanityName }),
  };
}

/**
 * The page `ref` names, or null when LinkedIn has no such page. Throws
 * `LinkedInCompanyLookupError` when LinkedIn refuses the account's token.
 */
export async function lookupLinkedInCompany(
  account: SocialAccount,
  ref: LinkedInCompanyRef,
): Promise<LinkedInCompany | null> {
  if (isTokenExpired(account, 5) && account.refreshToken) {
    try {
      await refreshLinkedInToken(account);
    } catch (error) {
      // error-reporting: log-only — the lookup below fails on its own if the
      // token is dead, and that is reported as a reconnect
      console.warn('[linkedin/companies] token refresh failed:', error);
    }
  }
  if (!account.accessToken) throw new LinkedInCompanyLookupError('LinkedIn account has no token', 401);

  const url = ref.kind === 'id'
    ? `https://api.linkedin.com/rest/organizationsLookup?ids=List(${encodeURIComponent(ref.id)})`
    : `https://api.linkedin.com/rest/organizations?q=vanityName&vanityName=${encodeURIComponent(ref.vanityName)}`;

  const res = await getJsonWithRefresh(
    url,
    account.accessToken,
    account.refreshToken ? () => refreshLinkedInToken(account) : null,
    { 'X-Restli-Protocol-Version': '2.0.0', 'LinkedIn-Version': LINKEDIN_API_VERSION },
  );
  if (!res.ok && res.status === 404) return null;
  if (!res.ok) throw new LinkedInCompanyLookupError(`LinkedIn organization lookup returned ${res.status}`, res.status);

  if (ref.kind === 'id') {
    const results = (res.data as { results?: Record<string, OrganizationElement> }).results;
    return toCompany(results?.[ref.id]);
  }
  const elements = (res.data as { elements?: OrganizationElement[] }).elements;
  return toCompany(elements?.[0]);
}

export type LinkedInCompanyAnswer =
  | { ok: true; company: LinkedInCompany }
  | { ok: false; status: number; error: string; message: string; reconnect?: boolean };

/**
 * `input` (URL, vanity name, URN or id) as a mentionable page, or the refusal
 * both the composer route and the MCP route return. The `error` codes are
 * machine codes the agent relays (see nextjs_client._MACHINE_CODE).
 */
export async function findLinkedInCompany(account: SocialAccount, input: string): Promise<LinkedInCompanyAnswer> {
  const ref = parseLinkedInCompanyRef(input);
  if (!ref) {
    return {
      ok: false,
      status: 400,
      error: 'linkedin_company_invalid',
      message: 'Give the LinkedIn Page URL (linkedin.com/company/…) or its vanity name.',
    };
  }
  try {
    const company = await lookupLinkedInCompany(account, ref);
    if (company) return { ok: true, company };
    return {
      ok: false,
      status: 404,
      error: 'linkedin_company_not_found',
      message: 'LinkedIn has no Page at that address. Copy the URL from the company’s LinkedIn Page.',
    };
  } catch (error) {
    // error-reporting: log-only — LinkedIn refusing the lookup (expired token,
    // rate limit) is relayed as a code, not a defect of ours
    console.warn('[linkedin/companies] lookup failed:', error instanceof Error ? error.message : error);
    const reconnect = error instanceof LinkedInCompanyLookupError && error.isAuthFailure;
    return {
      ok: false,
      status: 502,
      error: 'linkedin_company_lookup_failed',
      message: reconnect
        ? 'LinkedIn did not accept this account’s token. The user needs to reconnect LinkedIn.'
        : 'LinkedIn could not be asked right now. Try again shortly.',
      ...(reconnect && { reconnect: true }),
    };
  }
}
