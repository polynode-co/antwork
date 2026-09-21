/**
 * Which acquisition channel an event came from.
 *
 * PostHog's own `$channel_type` is null on every event in this project, so the
 * only grouping available was reading raw `$referring_domain` strings by hand —
 * which gets two things wrong every time:
 *
 *   SELF-REFERRAL. `antwork.io` was the second largest "source" in the last
 *   seven days. It is our own domain: a hard navigation, or the
 *   return leg of an OAuth round trip. Counting it as acquisition inflates a
 *   channel that does not exist and deflates whatever actually sent them.
 *
 *   AI ASSISTANTS. `chatgpt.com` and `claude.ai` arrive as ordinary referrals
 *   and disappear into the referral bucket, so the one channel worth watching
 *   right now is the one that cannot be seen.
 *
 * Stamped at capture time rather than derived at query time so it is on the
 * event forever, including for the visitor who never signs up and therefore
 * never gets a person record to attribute later.
 */

export type Channel =
  | 'direct'
  | 'internal'
  | 'organic_search'
  | 'paid_search'
  | 'paid_social'
  | 'social'
  | 'ai_assistant'
  | 'email'
  | 'referral';

export interface ChannelInputs {
  /** `document.referrer`'s host, or `$direct`. */
  referringDomain?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  /** The host the page is served from, so our own domain reads as internal. */
  host?: string | null;
}

/**
 * Lowercase, strip `www.`, and drop a trailing dot.
 *
 * The trailing dot is not hypothetical: `antwork.io.` — the fully-qualified
 * form, which some clients send — appears as its own separate "source" in the
 * data, people split off from the domain they actually visited.
 */
function normaliseHost(value: string | null | undefined): string {
  return (value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(/^www\./, '');
}

/** Our own hosts, plus every environment, so dev traffic classifies too. */
function isOwnHost(domain: string, host: string): boolean {
  if (!domain) return false;
  if (host && domain === host) return true;
  return domain === 'antwork.io' || domain.endsWith('.antwork.io');
}

/**
 * Identity providers a login round trip returns through.
 *
 * `github.com` is deliberately NOT here. It is a real referrer for this product
 * — someone arriving from a README is acquisition — and GitHub's OAuth return
 * lands on `github.com` too, so the host cannot separate them. Better to
 * over-count a real channel than to silently delete it.
 */
const AUTH_HOSTS = new Set([
  'accounts.google.com',
  'appleid.apple.com',
  'login.microsoftonline.com',
  'auth.antwork.io',
]);

const SEARCH_HOSTS = [
  'google.',
  'bing.com',
  'duckduckgo.com',
  'search.yahoo.',
  'yahoo.com',
  'ecosia.org',
  'brave.com',
  'startpage.com',
  'baidu.com',
  'yandex.',
  'qwant.com',
];

/** Android in-app referrers arrive as package names, not hostnames. */
const SEARCH_PACKAGES = new Set([
  'com.google.android.googlequicksearchbox',
  'com.google.android.gm.lite',
]);

const SOCIAL_HOSTS = [
  'linkedin.com',
  'lnkd.in',
  't.co',
  'x.com',
  'twitter.com',
  'facebook.com',
  'instagram.com',
  'threads.com',
  'threads.net',
  'reddit.com',
  'news.ycombinator.com',
  'producthunt.com',
  'tiktok.com',
  'youtube.com',
  'bsky.app',
  'mastodon.social',
];

const SOCIAL_PACKAGES = new Set([
  'com.linkedin.android',
  'com.twitter.android',
  'com.instagram.android',
  'com.facebook.katana',
  'com.zhiliaoapp.musically',
]);

/**
 * Assistants that cite pages in an answer.
 *
 * Its own channel, not `referral`: this is the traffic the AEO work exists to
 * win, and folding it into referral is how you fail to notice it doubling.
 */
const AI_HOSTS = [
  'chatgpt.com',
  'chat.openai.com',
  'claude.ai',
  'perplexity.ai',
  'copilot.microsoft.com',
  'gemini.google.com',
  'you.com',
  'phind.com',
];

const EMAIL_HOSTS = ['mail.google.com', 'outlook.live.com', 'outlook.office.com', 'mail.yahoo.com'];
const EMAIL_PACKAGES = new Set(['com.google.android.gm', 'com.microsoft.office.outlook']);

const matches = (domain: string, needles: string[]) =>
  needles.some((needle) =>
    needle.endsWith('.') ? domain.startsWith(needle) || domain.includes(`.${needle}`) : domain === needle || domain.endsWith(`.${needle}`)
  );

export function classifyChannel(inputs: ChannelInputs): Channel {
  const medium = (inputs.utmMedium ?? '').trim().toLowerCase();
  const source = (inputs.utmSource ?? '').trim().toLowerCase();

  // An explicit tag beats inference. It is the only signal the visitor's
  // browser cannot strip and the only one we set ourselves.
  if (medium === 'cpc' || medium === 'ppc' || medium === 'paid') {
    return matches(source, SOCIAL_HOSTS) || SOCIAL_PACKAGES.has(source) ? 'paid_social' : 'paid_search';
  }
  if (medium === 'email' || medium === 'newsletter') return 'email';
  if (medium === 'social') return 'social';

  const domain = normaliseHost(inputs.referringDomain);
  const host = normaliseHost(inputs.host);

  // posthog-js writes the literal string `$direct` when there is no referrer.
  if (!domain || domain === '$direct') return source ? 'referral' : 'direct';

  if (isOwnHost(domain, host) || AUTH_HOSTS.has(domain)) return 'internal';

  // Android package names are exact and must be resolved BEFORE the host
  // patterns. Gmail's package is `com.google.android.gm`, which the search
  // pattern `.google.` matches — so checked in the other order, every mobile
  // email click is filed as organic search.
  if (SEARCH_PACKAGES.has(domain)) return 'organic_search';
  if (SOCIAL_PACKAGES.has(domain)) return 'social';
  if (EMAIL_PACKAGES.has(domain)) return 'email';

  // Specific hosts before the loose search patterns, for the same reason:
  // `google.` also matches `mail.google.com` and `gemini.google.com`, so
  // webmail and the assistant have to be resolved first or Gmail on the web
  // becomes organic search too.
  if (matches(domain, AI_HOSTS)) return 'ai_assistant';

  // A directory listing we tagged ourselves. Deliberately NOT in the explicit-tag
  // block at the top, because that block runs before the referrer is resolved and
  // this one must lose to two things above it:
  //
  //   - `ai_assistant`, just above. If an assistant cites our tagged listing URL,
  //     the assistant is the acquisition, not the directory. Folding that into
  //     referral is exactly what the AI_HOSTS comment warns against.
  //   - `internal`, further up. Our own host with a stray tag is still a walk
  //     across the app.
  //
  // It has to beat SOCIAL_HOSTS below, which is the bug it fixes: `producthunt.com`
  // is in that list, so a tagged Product Hunt click was returning `social` — the
  // social channel — instead of referral. Same trap for any
  // listing hosted on a social, search or email host.
  if (medium === 'referral') return 'referral';

  if (matches(domain, EMAIL_HOSTS)) return 'email';
  if (matches(domain, SOCIAL_HOSTS)) return 'social';
  if (matches(domain, SEARCH_HOSTS)) return 'organic_search';

  return 'referral';
}
