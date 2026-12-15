import { emailBodyShell, emailSignature, emailSignatureText, escapeHtml, type EmailShellOptions } from '../../email-layout'
import type { Locale } from './blocks'
import type { LifecycleEmail } from './types'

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
  opts: {
    unsubscribeLabel?: string
    reason?: string
    campaign?: string
    kind?: EmailShellOptions['kind']
    hero?: EmailShellOptions['hero']
    human?: string
  } = {}
): string {
  const html = emailBodyShell({
    preheader,
    body,
    year: LIQUID_YEAR,
    reason: opts.reason,
    kind: opts.kind,
    hero: opts.hero,
    human: opts.human,
    ...(opts.unsubscribeLabel ? { unsubscribe: { href: LIQUID_UNSUBSCRIBE_URL, label: opts.unsubscribeLabel } } : {}),
  })
  // The wordmark, the signature and the footer all link the bare homepage.
  // Tagged here, once, so a click on any of them still counts as this email.
  if (!opts.campaign) return unescapeLiquid(html)
  const home = escapeHtml(withUtm('https://antwork.io', { campaign: opts.campaign, content: 'home' }))
  return unescapeLiquid(html.split('href="https://antwork.io"').join(`href="${home}"`))
}

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" }

/**
 * Undo HTML escaping inside Liquid tags, and only there.
 *
 * The shell escapes what it is given (a preheader, a button's `href`), and
 * copy that carries Liquid came out as `{% if n &gt; 1 %}` or
 * `default: &#39;pro&#39;`, which Liquid cannot parse. Inside a tag an entity
 * is never what was meant, so every lifecycle email goes through this last.
 */
export function unescapeLiquid(rendered: string): string {
  return rendered.replace(/\{%[\s\S]*?%\}|\{\{[\s\S]*?\}\}/g, (tag) =>
    tag.replace(/&(amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity])
  )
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
    "| replace: 'bluesky', 'Bluesky'",
    "| replace: 'discord', 'Discord'",
    "| replace: 'mastodon', 'Mastodon'",
    "| replace: 'telegram', 'Telegram'",
    "| replace: 'google_business', 'Google Business Profile'",
    "| replace: 'slack', 'Slack'",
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
export function liquidMediaWord(
  expression: string,
  { plural = false, locale = 'en' }: { plural?: boolean; locale?: Locale } = {}
): string {
  const words =
    locale === 'es'
      ? plural
        ? ['vídeos', 'fotos o vídeos']
        : ['vídeo', 'foto o vídeo']
      : plural
        ? ['videos', 'photos or videos']
        : ['video', 'photo or video']
  const [video, either] = words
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
/** Spanish, as the welcome email words it. */
const UNSUBSCRIBE_LABELS: Record<Locale, string> = { en: UNSUBSCRIBE_LABEL, es: 'Darse de baja' }

/**
 * The language to write to this person in.
 *
 * `locale` is `$set` on the person at signup (`src/lib/signup-event.ts`) and
 * by the language switcher. Older and MCP-born accounts may have it unset, so
 * anything but `es` gets English.
 */
export const LIQUID_IS_ES = "person.properties.locale == 'es'"

/** `{% if es %}es{% else %}en{% endif %}`, decided per send. */
export function liquidLocaleBranch(es: string, en: string): string {
  return `{% if ${LIQUID_IS_ES} %}${es}{% else %}${en}{% endif %}`
}

/** One language's half of a single-step email. */
export interface LocalizedEmail {
  subject: string
  preheader: string
  /** Body markup, without the signature: {@link bilingualEmail} adds it. */
  body: string
  /** Plain text, without signature or unsubscribe line. */
  text: string
  /** Footer: why this reader got it. */
  reason: string
}

/**
 * Both languages of an email whose workflow has one email step, so the
 * language has to be decided inside the step: subject, preheader, body, text,
 * footer reason and unsubscribe label each branch on {@link LIQUID_IS_ES}.
 *
 * Subject and preheader live in the same `email` input object as the body,
 * which PostHog renders as Liquid as a whole; the connection-expiry subject
 * has carried Liquid since it shipped.
 *
 * The preheader and unsubscribe label are escaped by the shell, which would
 * turn the branch's quotes into entities, so they go in as slots and the
 * Liquid replaces them after rendering.
 */
export function bilingualEmail(
  copy: Record<Locale, LocalizedEmail>,
  {
    campaign,
    unsubscribe = true,
    kind = 'personal',
    hero,
    human,
  }: {
    campaign: string
    unsubscribe?: boolean
    /** `personal` signs off as Iker; `system` opens with the band and `hero` and ends on the `human` footer line. */
    kind?: 'personal' | 'system'
    hero?: EmailShellOptions['hero']
    human?: Record<Locale, string>
  }
): Pick<LifecycleEmail, 'subject' | 'preheader' | 'html' | 'text'> {
  const { en, es } = copy
  const signed = kind === 'personal'
  const html = lifecycleHtml(
    'PREHEADERSLOT',
    signed
      ? liquidLocaleBranch(`${es.body}\n${emailSignature('es')}`, `${en.body}\n${emailSignature('en')}`)
      : liquidLocaleBranch(es.body, en.body),
    {
      reason: liquidLocaleBranch(es.reason, en.reason),
      campaign,
      kind,
      hero,
      ...(human ? { human: liquidLocaleBranch(human.es, human.en) } : {}),
      ...(unsubscribe ? { unsubscribeLabel: 'UNSUBSCRIBELABELSLOT' } : {}),
    }
  )
  const text = (locale: Locale) =>
    [
      copy[locale].text,
      ...(signed ? ['', emailSignatureText(locale)] : human ? ['', human[locale]] : []),
      ...(unsubscribe ? ['', `${UNSUBSCRIBE_LABELS[locale]}: ${LIQUID_UNSUBSCRIBE_URL}`] : []),
    ].join('\n')
  return {
    subject: liquidLocaleBranch(es.subject, en.subject),
    preheader: liquidLocaleBranch(es.preheader, en.preheader),
    html: unescapeLiquid(
      fillSlots(html, {
        PREHEADERSLOT: liquidLocaleBranch(escapeHtml(es.preheader), escapeHtml(en.preheader)),
        UNSUBSCRIBELABELSLOT: liquidLocaleBranch(escapeHtml(UNSUBSCRIBE_LABELS.es), escapeHtml(UNSUBSCRIBE_LABELS.en)),
      })
    ),
    text: liquidLocaleBranch(text('es'), text('en')),
  }
}

/**
 * A workspace page through `/home?to=`, in the reader's language. `/es/home`
 * keeps the app in Spanish; `/home` is English (`localePrefix: 'as-needed'`).
 */
export function homeLink(
  locale: Locale,
  to: 'compose' | 'connections' | 'posts',
  utm: { campaign: string; content: string }
): string {
  return withUtm(`https://antwork.io${locale === 'es' ? '/es' : ''}/home?to=${to}`, utm)
}

/**
 * The pricing page with a plan's checkout ready (`?start=pro` unless `plan`
 * says otherwise; it may be Liquid, filled per send), in the reader's
 * language. Without `interval` a signed-in reader lands on that plan's card on
 * `/billing`; with one (`month` / `year`, or Liquid that prints one) a reader
 * who does not pay yet goes straight to Stripe Checkout (`ProCheckoutStarter`).
 * A signed-out reader signs in first and keeps the query.
 *
 * The trial emails pass an interval since 2026-11-17: a click on "Keep Pro" that had to find
 * the plan page's checkout button got lost on the way, so the button now is the checkout.
 */
export function upgradeLink(
  locale: Locale,
  utm: { campaign: string; content: string },
  plan: string = 'pro',
  interval?: string
): string {
  const period = interval ? `&interval=${interval}` : ''
  return withUtm(`https://antwork.io${locale === 'es' ? '/es' : ''}/pricing?start=${plan}${period}`, utm)
}

/**
 * `/home?connect=<platform>`, in the reader's language: Connections starts
 * that platform's OAuth as soon as the app has the user's token. `platform` may
 * be Liquid (`{{ event.properties.platform }}`), filled per send.
 *
 * Not `homeLink(…, 'connections')` plus a param: `/home` handles `?to=` first
 * and drops every other param, so `?to=connections&connect=x` lands on a
 * Connections page that starts nothing. A signed-out reader keeps the query
 * through `/login` (`withReturnUrl`).
 */
export function connectLink(locale: Locale, platform: string, utm: { campaign: string; content: string }): string {
  return withUtm(`https://antwork.io${locale === 'es' ? '/es' : ''}/home?connect=${platform}`, utm)
}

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
 *
 * Both properties can hold something that is not a name: a profile label, a
 * handle, a placeholder ("Avatar", "user123", "j.doe"). Greeting someone with
 * one of those reads worse than no name, so the first word is used only when
 * it looks like a given name ({@link LIQUID_NAME_CHECKS}); otherwise the
 * greeting is the neutral one.
 */
export function liquidGreeting(withName: (name: string) => string, withoutName: string): string {
  return (
    "{% assign first_name = person.properties.name | default: person.properties.displayName | split: ' ' | first %}" +
    LIQUID_NAME_CHECKS +
    `{% if first_name != blank %}${withName('{{ first_name }}')}{% else %}${withoutName}{% endif %}`
  )
}

/**
 * Words that fill a name field without being anyone's name: profile and form
 * defaults, roles, greetings, titles. Lowercase; compared to the first word
 * lowercased.
 */
export const PLACEHOLDER_NAMES = [
  'avatar', 'user', 'usuario', 'username', 'admin', 'administrator', 'administrador', 'test', 'tester', 'testing',
  'guest', 'invitado', 'anonymous', 'anonimo', 'anónimo', 'unknown', 'desconocido', 'name', 'nombre', 'firstname',
  'null', 'undefined', 'none', 'nil', 'me', 'yo', 'profile', 'perfil', 'account', 'cuenta', 'owner', 'default',
  'demo', 'customer', 'cliente', 'client', 'hello', 'hola', 'hi', 'hey', 'info', 'contact', 'contacto', 'support',
  'soporte', 'team', 'equipo', 'antwork', 'my', 'mi', 'new', 'nuevo', 'mr', 'mrs', 'ms', 'dr', 'sr', 'sra', 'srta',
] as const

/**
 * Characters a given name does not contain but a handle, an email or a
 * placeholder does. Space-separated for Liquid's `split`; no `|`, which would
 * end the expression.
 */
const NAME_BAD_CHARS = '0 1 2 3 4 5 6 7 8 9 @ _ . / : # + * ! ? , ; ( ) [ ]'

/**
 * Liquid that blanks `first_name` unless it looks like a given name. Each test
 * is its own `if`, because Liquid has no parentheses and reads `and`/`or`
 * right to left. Rejected:
 * - one character;
 * - a listed placeholder ({@link PLACEHOLDER_NAMES}), in any case;
 * - all lowercase or all capitals ("johndoe", "AVATAR"), the shape of a handle
 *   or a default; a script without case (Chinese, Arabic) passes, since its
 *   lowercase and uppercase are the same;
 * - a digit or a handle character ({@link NAME_BAD_CHARS});
 * - anything HTML would escape, so the name never reaches the markup raw
 *   (an apostrophe too: "O'Brien" gets the neutral greeting).
 */
const LIQUID_NAME_CHECKS =
  '{% assign name_key = first_name | downcase %}' +
  '{% assign name_upper = first_name | upcase %}' +
  '{% assign name_escaped = first_name | escape %}' +
  `{% assign name_placeholders = '${PLACEHOLDER_NAMES.join(' ')}' | split: ' ' %}` +
  `{% assign name_bad_chars = '${NAME_BAD_CHARS}' | split: ' ' %}` +
  "{% if first_name.size == 1 %}{% assign first_name = '' %}{% endif %}" +
  "{% if name_placeholders contains name_key %}{% assign first_name = '' %}{% endif %}" +
  "{% if first_name == name_key and first_name != name_upper %}{% assign first_name = '' %}{% endif %}" +
  "{% if first_name == name_upper and first_name != name_key %}{% assign first_name = '' %}{% endif %}" +
  "{% if name_escaped != first_name %}{% assign first_name = '' %}{% endif %}" +
  "{% for name_char in name_bad_chars %}{% if first_name contains name_char %}{% assign first_name = '' %}{% endif %}{% endfor %}"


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
  // The query goes before any `#fragment`: after it, the browser reads it as part
  // of the anchor, so neither the scroll target nor the UTM tags work.
  const hash = url.indexOf('#')
  const base = hash === -1 ? url : url.slice(0, hash)
  const fragment = hash === -1 ? '' : url.slice(hash)
  return `${base}${base.includes('?') ? '&' : '?'}${params.join('&')}${fragment}`
}
