/**
 * URL helpers shared by the platform preview cards.
 *
 * These three were byte-identical copies in the facebook, linkedin, threads and
 * x preview components. The link-metadata fetching effect around them is NOT
 * shared: the threads variant diverges, so extracting it too would have changed
 * that component's behaviour.
 */

/** Every http(s) URL in a block of text, in order of appearance. */
export function extractUrls(text: string): string[] {
  const urlRegex = /(https?:\/\/[^\s]+)/g
  const matches = text.match(urlRegex)
  return matches || []
}

/** Hostname without a leading `www.`, or the input unchanged if unparseable. */
export function getDomain(url: string): string {
  try {
    const urlObj = new URL(url)
    return urlObj.hostname.replace('www.', '')
  } catch {
    // error-reporting: log-only — a string that will not parse as a URL is
    // shown to the user verbatim, which is the best available label.
    return url
  }
}

/** Capitalised second-level domain, e.g. "example.co.uk" -> "Co". */
export function getSiteName(domain: string): string {
  const parts = domain.split('.')
  if (parts.length >= 2) {
    return parts[parts.length - 2].charAt(0).toUpperCase() + parts[parts.length - 2].slice(1)
  }
  return domain
}
