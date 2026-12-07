import type { SocialAccount } from '@/types/database';
import { isGoogleBusinessTokenExpired, refreshGoogleBusinessToken } from './token';

/**
 * The Business Profile APIs Antwork calls, all with the `business.manage`
 * scope:
 *
 *   accounts    mybusinessaccountmanagement v1 `accounts.list`
 *   locations   mybusinessbusinessinformation v1 `accounts.locations.list`
 *   posts       mybusiness v4 `accounts.locations.localPosts` (create, delete),
 *               which has no v1 successor and still needs the account in
 *               its path: `accounts/{a}/locations/{l}/localPosts`
 *
 * Errors come back as `{ error: { code, message, status } }`; they are
 * rethrown as `GoogleBusinessApiError`, whose message carries the HTTP status
 * as `(NNN)` for `parsePlatformError`.
 */

export const ACCOUNTS_URL = 'https://mybusinessaccountmanagement.googleapis.com/v1/accounts';
export const BUSINESS_INFORMATION_BASE = 'https://mybusinessbusinessinformation.googleapis.com/v1';
export const MY_BUSINESS_V4_BASE = 'https://mybusiness.googleapis.com/v4';
const LOCATION_READ_MASK = 'name,title,languageCode,storefrontAddress,metadata';
const REQUEST_TIMEOUT_MS = 30_000;
/** A runaway pager stops here: 20 accounts × 100 locations a page. */
const MAX_PAGES = 50;

export class GoogleBusinessApiError extends Error {
  constructor(
    readonly status: number,
    /** Google's canonical status, e.g. `PERMISSION_DENIED`, `FAILED_PRECONDITION`. */
    readonly googleStatus: string,
    readonly detail: string,
    operation: string,
  ) {
    super(`Google Business Profile ${operation} failed (${status}): ${googleStatus ? `${googleStatus} ` : ''}${detail}`);
    this.name = 'GoogleBusinessApiError';
  }
}

async function readError(response: Response, operation: string): Promise<GoogleBusinessApiError> {
  // error-reporting: log-only — the body only words the error thrown below
  const text = await response.text().catch(() => '');
  let googleStatus = '';
  let detail = text || response.statusText;
  try {
    const body = JSON.parse(text) as { error?: { message?: string; status?: string } };
    googleStatus = body.error?.status ?? '';
    detail = body.error?.message ?? detail;
  } catch {
    // error-reporting: log-only — not JSON; the raw text is the detail
  }
  return new GoogleBusinessApiError(response.status, googleStatus, detail.slice(0, 500), operation);
}

/**
 * The URL, if it is an https Google API URL, else a throw. The calls build
 * their path from stored ids (`locations/…`, a post's name); this keeps a
 * malformed one from sending the account's bearer token anywhere but Google.
 */
export function googleApiUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    // error-reporting: log-only — the throw below is the signal
    throw new Error('Google Business Profile request URL does not parse');
  }
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.googleapis.com') || url.port !== '') {
    throw new Error(`Google Business Profile request refused for host ${url.hostname}`);
  }
  return url.href;
}

/** One authenticated call; throws `GoogleBusinessApiError` on any non-2xx. */
export async function googleBusinessRequest<T>(
  url: string,
  accessToken: string,
  operation: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const response = await fetch(googleApiUrl(url), {
    method: init.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw await readError(response, operation);
  const text = await response.text();
  return (text ? JSON.parse(text) : {}) as T;
}

/**
 * The same call for a connected account: the access token is refreshed first
 * when it is due, and once more if Google still answers 401.
 */
export async function googleBusinessAccountRequest<T>(
  account: SocialAccount,
  url: string,
  operation: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  if (isGoogleBusinessTokenExpired(account)) {
    try {
      await refreshGoogleBusinessToken(account);
    } catch (error) {
      // error-reporting: log-only — the call below fails with Google's own
      // 401 if the token is really dead, which is what flags the reconnect
      console.warn('Google Business Profile token refresh failed, trying the current token:', error);
    }
  }
  if (!account.accessToken) {
    throw new Error(`No Google Business Profile access token for account: ${account.accountName} (401)`);
  }
  try {
    return await googleBusinessRequest<T>(url, account.accessToken, operation, init);
  } catch (error) {
    // error-reporting: log-only — rethrown, or retried once with a fresh
    // token whose failure is thrown to the caller
    if (!(error instanceof GoogleBusinessApiError) || error.status !== 401 || !account.refreshToken) throw error;
    const fresh = await refreshGoogleBusinessToken(account);
    return googleBusinessRequest<T>(url, fresh, operation, init);
  }
}

export interface GoogleBusinessAccount {
  /** `accounts/{id}` */
  name: string;
  accountName?: string;
  type?: string;
}

export interface GoogleBusinessLocation {
  /** `locations/{id}` */
  name: string;
  title?: string;
  /** The location's language (`en`, `es-ES`), set when it was created. */
  languageCode?: string;
  storefrontAddress?: {
    addressLines?: string[];
    locality?: string;
    administrativeArea?: string;
    postalCode?: string;
    regionCode?: string;
  };
  metadata?: { placeId?: string; mapsUri?: string; newReviewUri?: string; hasVoiceOfMerchant?: boolean };
}

/** Every Business Profile account the signed-in Google user can act for. */
export async function listGoogleBusinessAccounts(accessToken: string): Promise<GoogleBusinessAccount[]> {
  const accounts: GoogleBusinessAccount[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const url = new URL(ACCOUNTS_URL);
    url.searchParams.set('pageSize', '20');
    if (pageToken) url.searchParams.set('pageToken', pageToken);
    const body = await googleBusinessRequest<{ accounts?: GoogleBusinessAccount[]; nextPageToken?: string }>(
      url.toString(), accessToken, 'accounts list',
    );
    accounts.push(...(body.accounts ?? []));
    pageToken = body.nextPageToken;
    if (!pageToken) break;
  }
  return accounts;
}

/** The locations one account holds, every page of them. */
export async function listGoogleBusinessLocations(accessToken: string, accountName: string): Promise<GoogleBusinessLocation[]> {
  const locations: GoogleBusinessLocation[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const url = new URL(`${BUSINESS_INFORMATION_BASE}/${accountName}/locations`);
    url.searchParams.set('readMask', LOCATION_READ_MASK);
    url.searchParams.set('pageSize', '100');
    if (pageToken) url.searchParams.set('pageToken', pageToken);
    const body = await googleBusinessRequest<{ locations?: GoogleBusinessLocation[]; nextPageToken?: string }>(
      url.toString(), accessToken, 'locations list',
    );
    locations.push(...(body.locations ?? []));
    pageToken = body.nextPageToken;
    if (!pageToken) break;
  }
  return locations;
}

/** `locations/123` → `123`. */
export function locationIdOf(locationName: string): string {
  return locationName.replace(/^locations\//, '');
}

/** One line of a location's address, for telling two branches apart in the picker. */
export function formatLocationAddress(location: GoogleBusinessLocation): string {
  const a = location.storefrontAddress;
  if (!a) return '';
  return [...(a.addressLines ?? []).slice(0, 1), a.locality].filter(Boolean).join(', ');
}

/**
 * A location as the picker offers it. The same location can sit under the
 * user's personal account and a location group; the first account it was
 * listed under is kept, since either can post to it.
 */
export interface PickerLocation {
  id: string;
  name: string;
  /** The address line, shown in the picker to tell branches apart. Never stored as the account's handle. */
  handle?: string;
  type: 'page';
  /** Filled by the callback: the stored profile photo, or the platform mark. */
  profileImageUrl: string | null;
  googleBusinessAccountName: string;
  languageCode?: string;
}

export async function listPickerLocations(accessToken: string): Promise<PickerLocation[]> {
  const accounts = await listGoogleBusinessAccounts(accessToken);
  const seen = new Map<string, PickerLocation>();
  for (const account of accounts) {
    for (const location of await listGoogleBusinessLocations(accessToken, account.name)) {
      const id = locationIdOf(location.name);
      if (!id || seen.has(id)) continue;
      seen.set(id, {
        id,
        name: location.title || id,
        handle: formatLocationAddress(location) || undefined,
        type: 'page',
        profileImageUrl: null,
        googleBusinessAccountName: account.name,
        ...(location.languageCode ? { languageCode: location.languageCode } : {}),
      });
    }
  }
  return [...seen.values()];
}

/** `accounts/{a}/locations/{l}`, the v4 parent of a location's posts. */
export function localPostsParent(account: Pick<SocialAccount, 'accountId' | 'googleBusinessAccountName'>): string {
  if (!account.googleBusinessAccountName) {
    throw new Error('Google Business Profile account is missing its Business Profile account (401): reconnect it.');
  }
  return `${account.googleBusinessAccountName}/locations/${account.accountId}`;
}

export interface LocalPost {
  /** `accounts/{a}/locations/{l}/localPosts/{p}` */
  name: string;
  searchUrl?: string;
  state?: string;
}

interface MediaItem {
  googleUrl?: string;
  thumbnailUrl?: string;
  locationAssociation?: { category?: string };
}

/**
 * The location's profile photo (the square picture beside its name on
 * Google), or null. The Business Information API has no logo field: photos
 * are v4 `accounts.locations.media`, where the profile picture is the item
 * whose category is `PROFILE` (`LOGO` is its deprecated alias). Best effort:
 * any failure is "no photo".
 */
export async function fetchLocationProfilePhotoUrl(
  accessToken: string,
  accountName: string,
  locationId: string,
): Promise<string | null> {
  try {
    const body = await googleBusinessRequest<{ mediaItems?: MediaItem[] }>(
      `${MY_BUSINESS_V4_BASE}/${accountName}/locations/${encodeURIComponent(locationId)}/media?pageSize=2500`,
      accessToken,
      'media list',
    );
    const items = body.mediaItems ?? [];
    const profile =
      items.find((m) => m.locationAssociation?.category === 'PROFILE') ??
      items.find((m) => m.locationAssociation?.category === 'LOGO');
    return profile?.googleUrl || profile?.thumbnailUrl || null;
  } catch (error) {
    // error-reporting: log-only — the account still connects, with the platform mark
    console.warn('Google Business Profile profile photo unavailable:', error instanceof Error ? error.message : error);
    return null;
  }
}
