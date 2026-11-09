/**
 * Tag the links you own, so a click on them stops arriving as "direct".
 *
 * Every app strips the referrer — LinkedIn, X, Slack, WhatsApp — so a post's
 * link lands with no origin at all, and without a tag no signup can be
 * attributed to social. The clicks happen; nothing survives to say where from.
 *
 * The matcher is built FROM the workspace's own host rather than being a
 * general URL regex with an ownership check bolted on after. Two reasons, and
 * the first is why the original version was useless:
 *
 *   1. **People rarely write the scheme.** An own-domain link in a post is often
 *      a bare domain — `example.com/features`,
 *      `Check it out: example.com`. An `https?://` regex tagged none of them, so
 *      the feature looked enabled and did nothing.
 *   2. A pattern anchored on the known host **cannot** match somebody else's
 *      domain, bare or otherwise. Appending parameters to another site's URL is
 *      rude and can break their routing; anchoring makes that structurally
 *      impossible rather than a check someone could later drop.
 *
 * The remaining rules exist because this rewrites text a person wrote: never
 * overwrite a parameter the author set, keep their exact spelling of the link,
 * and fail open if tagging would breach the platform's character limit.
 */
import {
  validateTextForPlatform,
  type Platform,
} from '@/lib/platforms/common/text-validations'

export interface TagLinksOptions {
  /** Fills `utm_source`. The platform is the thing a referrer would have told us. */
  platform: Platform
  /** The workspace's own site. Without it nothing is tagged — we cannot tell which links are ours. */
  website?: string
  /** Fills `utm_campaign` when the post belongs to one. */
  campaignId?: string
  /**
   * Add `utm_source` and nothing else. For text people read closely, like a
   * first comment that exists to carry the link: the full set made it
   * `?utm_source=linkedin&utm_medium=social&utm_campaign=camp-abc123`,
   * long and showing an internal id. The source is the part that answers
   * "where did this visit come from".
   */
  sourceOnly?: boolean
}

/** Punctuation that ends a sentence, not a URL. */
const TRAILING_PUNCT = /[.,;:!?)\]}]+$/

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** The bare registrable host, however the author wrote the workspace website. */
function siteHostOf(website: string): string | null {
  try {
    const url = new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`)
    return url.hostname.replace(/^www\./, '').toLowerCase()
  } catch {
    // error-reporting: log-only — a `website` the URL parser rejects is
    // user-entered data, not a defect in our code. Returning null means nothing
    // gets tagged, the same outcome as the setting being off.
    return null
  }
}

/**
 * Every way this host can appear in prose: with or without a scheme, with or
 * without `www.` or another subdomain, with or without a path, query or hash.
 *
 * The lookbehind is what stops `notantwork.io` and `hi@antwork.io` matching — a
 * host has to begin at a boundary, not inside a longer word or after an `@`.
 */
function linkPattern(host: string): RegExp {
  return new RegExp(
    '(?<![a-zA-Z0-9@-])(?:https?://)?(?:[a-z0-9-]+\\.)*' +
      escapeRe(host) +
      '(?:[/?#][^\\s<>"\'`]*)?',
    'gi'
  )
}

/**
 * Append the missing UTM parameters to every own-domain link in `text`.
 *
 * Keeps the author's exact spelling — a bare `antwork.io` stays bare, gaining
 * only `?utm_source=…`. Rewriting it to `https://antwork.io/` would work, but
 * would visibly not be what they typed, and this already takes enough liberties
 * with someone else's words.
 */
export function tagOwnLinks(text: string, opts: TagLinksOptions): string {
  const host = opts.website ? siteHostOf(opts.website) : null
  if (!host) return text

  return text.replace(linkPattern(host), (match) => {
    const trailing = match.match(TRAILING_PUNCT)?.[0] ?? ''
    const link = trailing ? match.slice(0, -trailing.length) : match

    // A query must land before the fragment, or the parameters end up inside it.
    const hashAt = link.indexOf('#')
    const beforeHash = hashAt === -1 ? link : link.slice(0, hashAt)
    const hash = hashAt === -1 ? '' : link.slice(hashAt)

    let existing: URLSearchParams
    try {
      const absolute = /^https?:\/\//i.test(beforeHash) ? beforeHash : `https://${beforeHash}`
      existing = new URL(absolute).searchParams
    } catch {
      // error-reporting: log-only — the pattern can match something the URL
      // parser still rejects. Leaving the author's text exactly as written is
      // the correct handling, not a failure.
      return match
    }

    const add: string[] = []
    // Only what is missing. An author who wrote their own `utm_source` meant it.
    if (!existing.has('utm_source')) add.push(`utm_source=${encodeURIComponent(opts.platform)}`)
    if (!opts.sourceOnly && !existing.has('utm_medium')) add.push('utm_medium=social')
    if (!opts.sourceOnly && opts.campaignId && !existing.has('utm_campaign')) {
      add.push(`utm_campaign=${encodeURIComponent(opts.campaignId)}`)
    }
    if (add.length === 0) return match

    const sep = beforeHash.includes('?') ? '&' : '?'
    return `${beforeHash}${sep}${add.join('&')}${hash}${trailing}`
  })
}

/**
 * `tagOwnLinks`, but it gives up rather than break a publish.
 *
 * The length check runs through `validateTextForPlatform`, which weights URLs
 * the way each platform does — X counts every link as 23 characters however
 * long it is, so UTMs are free there and expensive nowhere else. Reimplementing
 * that here would have quietly disagreed with the compose bar.
 */
export function tagPostText(text: string, opts: TagLinksOptions): string {
  const tagged = tagOwnLinks(text, opts)
  if (tagged === text) return text
  return validateTextForPlatform(opts.platform, tagged).valid ? tagged : text
}
