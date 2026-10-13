import { emailBodyShell, escapeHtml } from '../../email-layout'

/**
 * The year the footer shows, as Liquid rather than a number.
 *
 * Resend renders at send time so it can use the real year. PostHog renders
 * once, when someone pushes, and then stores the result — so a literal year
 * would be wrong from 1 January until the next push, and the sync check would
 * report drift on a day nobody touched anything. PostHog evaluates Liquid per
 * send, so this stays correct on its own.
 */
const LIQUID_YEAR = '{{ "now" | date: "%Y" }}'

/** Render a lifecycle body in the shared shell, without the document wrapper. */
export function lifecycleHtml(
  preheader: string,
  body: string,
  opts: { unsubscribeLabel?: string; reason?: string; campaign?: string } = {}
): string {
  const html = emailBodyShell({
    preheader,
    body,
    year: LIQUID_YEAR,
    reason: opts.reason,
    ...(opts.unsubscribeLabel ? { unsubscribe: { href: LIQUID_UNSUBSCRIBE_URL, label: opts.unsubscribeLabel } } : {}),
  })
  // The wordmark, the signature and the footer all link the bare homepage.
  // Tagged here, once, so a click on any of them still counts as this email.
  if (!opts.campaign) return html
  const home = escapeHtml(withUtm('https://antwork.io', { campaign: opts.campaign, content: 'home' }))
  return html.split('href="https://antwork.io"').join(`href="${home}"`)
}

/** PostHog's per-recipient unsubscribe link, filled in at send. */
export const LIQUID_UNSUBSCRIBE_URL = '{{ unsubscribe_url }}'

/**
 * Liquid that turns a stored platform slug into the name people use for it.
 *
 * `platform` arrives on the event as the slug the app stores (`linkedin`,
 * `tiktok`), and an email that says "Your linkedin connection" reads as broken.
 * There is no Liquid capitalize that gets `TikTok` or `X` right, so this is a
 * replace chain. It appears three times in the one email that needs it —
 * subject, sentence, button — which is exactly the kind of repetition that was
 * unmaintainable while it lived in a textarea.
 */
export const LIQUID_PLATFORM_NAME = liquidPlatformName('event.properties.platform')

/**
 * The same replace chain over any Liquid expression, with an optional
 * fallback for a person who has no platform yet. The fallback goes through
 * the chain too, so it must contain none of the slugs (`x` included).
 */
export function liquidPlatformName(expression: string, fallback?: string): string {
  return [
    `{{ ${expression}`,
    ...(fallback ? [`| default: '${fallback}'`] : []),
    "| replace: 'linkedin', 'LinkedIn'",
    "| replace: 'tiktok', 'TikTok'",
    "| replace: 'youtube', 'YouTube'",
    "| replace: 'instagram', 'Instagram'",
    "| replace: 'threads', 'Threads'",
    "| replace: 'facebook', 'Facebook'",
    "| replace: 'pinterest', 'Pinterest'",
    "| replace: 'x', 'X' }}",
  ].join(' ')
}

/**
 * Instagram, TikTok, YouTube and Pinterest cannot publish text alone, so an
 * email that asks the AI to "publish my draft" dead-ends for them: publish and
 * schedule refuse a media-platform draft with no media, and attaching an image
 * from the chat is the step that breaks in Claude. The web composer's upload
 * works, so those emails send the picture through Antwork instead.
 *
 * Takes the Liquid expression holding the platform slug, because it lives on
 * the person (`last_connected_platform`) for one email and on the trigger
 * event (`event.properties.platform`) for others.
 */
const MEDIA_FIRST_PLATFORMS = ['instagram', 'tiktok', 'youtube', 'pinterest'] as const

/** The Liquid condition (no tags) for a platform that needs a photo or video. */
export function liquidIsMediaFirst(expression: string): string {
  return MEDIA_FIRST_PLATFORMS.map((p) => `${expression} == '${p}'`).join(' or ')
}

/** `{% if media-first %}media{% else %}text{% endif %}`, decided per send. */
export function liquidMediaBranch(expression: string, media: string, text: string): string {
  return `{% if ${liquidIsMediaFirst(expression)} %}${media}{% else %}${text}{% endif %}`
}

/**
 * "video" for TikTok and YouTube, which take video only (TikTok photo posts
 * are not live), otherwise "photo or video". Offering TikTok "a photo" would
 * send someone to upload the wrong thing.
 */
export function liquidMediaWord(expression: string, { plural = false } = {}): string {
  const [video, either] = plural ? ['videos', 'photos or videos'] : ['video', 'photo or video']
  return `{% if ${expression} == 'tiktok' or ${expression} == 'youtube' %}${video}{% else %}${either}{% endif %}`
}

/**
 * Put Liquid into rendered markup after the fact.
 *
 * `promptSection` and `emailText` callers escape their copy, which would turn
 * the quotes inside a `{% %}` tag into entities PostHog cannot parse. So the
 * copy carries a plain placeholder, and the Liquid replaces it once escaping is
 * done.
 */
export function fillSlots(rendered: string, slots: Record<string, string>): string {
  return Object.entries(slots).reduce((out, [slot, liquid]) => out.split(slot).join(liquid), rendered)
}

/**
 * The footer link label on the nudges. Everything except the
 * connection-expiry notice carries it: that one is a service message about an
 * account they rely on, the rest are activation marketing.
 */
export const UNSUBSCRIBE_LABEL = 'Unsubscribe'
export const UNSUBSCRIBE_TEXT = `${UNSUBSCRIBE_LABEL}: ${LIQUID_UNSUBSCRIBE_URL}`

/**
 * The recipient's first name, or a fallback in their own language.
 *
 * Reads `displayName`, which is what the browser `identify` in
 * `auth-context.tsx` sets. The server paths set `name` instead, so an account
 * that never opened the web app falls through to the fallback. That is a real
 * gap in the person schema, not something to paper over here with a second
 * lookup — fix it where the property is written.
 *
 * The fallback is a parameter because the Resend welcome email picked "amigo"
 * for Spanish and "there" for English, and a Spanish email that opens "Hey
 * there" is the kind of seam that says nobody read it.
 */
export function liquidFirstName(fallback: string): string {
  return `{{ person.properties.displayName | split: ' ' | first | default: '${fallback}' }}`
}

/** The English default, for the emails that ship in one language only. */
export const LIQUID_FIRST_NAME = liquidFirstName('there')

/**
 * The Liquid test for an account that was born in an AI client rather than the
 * web app.
 *
 * `signup_surface` is `$set_once` on the person by both signup paths
 * (`src/lib/signup-event.ts` and `agent-service/app/oauth/router.py`), so it is
 * already on the person when the welcome workflow fires — which matters,
 * because that workflow triggers on the very event that writes it.
 */
export const LIQUID_IS_MCP = "person.properties.signup_surface == 'mcp'"

/**
 * Tag a link so a click on it stops arriving as "direct".
 *
 * Every app strips the referrer — LinkedIn, Slack, WhatsApp, and every mail
 * client — so without a tag an email click and someone typing the URL are the
 * same row in PostHog, and a deep page like `/socials/tiktok` that nobody
 * types reads as a direct visit.
 *
 * Note what this is and is not. These readers already signed up, so it is not
 * acquisition data — it is the opposite. It pulls known-user traffic OUT of the
 * direct bucket, which is what makes the direct figure that remains mean
 * something. It also answers whether the email did anything.
 */
export function withUtm(
  url: string,
  { campaign, content }: { campaign: string; content?: string }
): string {
  const params = [
    'utm_source=antwork',
    'utm_medium=email',
    `utm_campaign=${encodeURIComponent(campaign)}`,
    ...(content ? [`utm_content=${encodeURIComponent(content)}`] : []),
  ]
  // The caller escapes for HTML, which turns these into `&amp;`. A raw `&` in
  // an href is invalid HTML even though most clients forgive it.
  return `${url}${url.includes('?') ? '&' : '?'}${params.join('&')}`
}
