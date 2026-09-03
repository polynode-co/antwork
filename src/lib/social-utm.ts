/**
 * Tag the links you own, so a click on them stops arriving as "direct".
 *
 * Every app strips the referrer — LinkedIn, X, Slack, WhatsApp — so a post's
 * link lands with no origin at all, and without a tag no signup can be
 * attributed to social. The clicks happen; nothing survives to say where from.
 *
 * The rules here are all about not surprising the author, because this rewrites
 * text a person wrote:
 *
 *   - Only links on the workspace's own `website` host. Appending parameters to
 *     someone else's URL is rude and can break their routing.
 *   - Never overwrite a parameter the author set themselves.
 *   - Fail open. If tagging would push the post past the platform's character
 *     limit, the post ships untagged. Attribution must never cost a publish.
 */
import {
  validateTextForPlatform,
  type Platform,
} from '@/lib/platforms/common/text-validations'

/**
 * URLs as they appear in prose.
 *
 * The trailing-character class excludes what sentences put *after* a link
 * rather than in it. A closing bracket is the interesting one: `(see
 * antwork.io/pricing)` must not swallow the `)`, or the rewritten URL 404s.
 */
const URL_RE = /https?:\/\/[^\s<>"'`]+/g
/** Punctuation that ends a sentence, not a URL. */
const TRAILING_PUNCT = /[.,;:!?)\]}]+$/

export interface TagLinksOptions {
  /** Fills `utm_source`. The platform is the thing a referrer would have told us. */
  platform: Platform
  /** The workspace's own site. Without it nothing is tagged — we cannot tell which links are ours. */
  website?: string
  /** Fills `utm_campaign` when the post belongs to one. */
  campaignId?: string
}

/** `antwork.io` and `www.antwork.io` are the same site; `blog.antwork.io` is ours too. */
function isOwnHost(linkHost: string, siteHost: string): boolean {
  const a = linkHost.replace(/^www\./, '').toLowerCase()
  const b = siteHost.replace(/^www\./, '').toLowerCase()
  return a === b || a.endsWith(`.${b}`)
}

function siteHostOf(website: string): string | null {
  try {
    // Authors write "antwork.io" as often as "https://antwork.io".
    return new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`).hostname
  } catch {
    // error-reporting: log-only — a workspace `website` the URL parser rejects
    // is user-entered data, not a defect in our code. Returning null means
    // nothing gets tagged, which is the same outcome as the setting being off.
    return null
  }
}

/**
 * Append the missing UTM parameters to every own-domain link in `text`.
 *
 * Returns the text unchanged when there is no website configured, no link, or
 * nothing to add — so callers can compare by identity to know whether anything
 * happened.
 */
export function tagOwnLinks(text: string, opts: TagLinksOptions): string {
  const siteHost = opts.website ? siteHostOf(opts.website) : null
  if (!siteHost) return text

  return text.replace(URL_RE, (match) => {
    const trailing = match.match(TRAILING_PUNCT)?.[0] ?? ''
    const raw = trailing ? match.slice(0, -trailing.length) : match

    let url: URL
    try {
      url = new URL(raw)
    } catch {
      // error-reporting: log-only — the regex matches things that look like
      // URLs in prose, and prose contains things that are not URLs. Leaving the
      // author's text exactly as written is the correct handling, not a failure.
      return match
    }
    if (!isOwnHost(url.hostname, siteHost)) return match

    // Only what is missing. An author who wrote their own `utm_source` meant it.
    if (!url.searchParams.has('utm_source')) url.searchParams.set('utm_source', opts.platform)
    if (!url.searchParams.has('utm_medium')) url.searchParams.set('utm_medium', 'social')
    if (opts.campaignId && !url.searchParams.has('utm_campaign')) {
      url.searchParams.set('utm_campaign', opts.campaignId)
    }
    return `${url.toString()}${trailing}`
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
