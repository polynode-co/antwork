import { emailButton, emailText } from '../../email-layout'
import { PLANS } from '../../billing/entitlements'
import { plural, type Locale } from './blocks'
import { LIQUID_PLATFORM_NAME, bilingualEmail, liquidGreeting, withUtm, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'went-quiet'

/**
 * The run that reaches the email is the one started by the person's last
 * `post_published` (every earlier run exits on the publish after it), so the
 * event is their last post and the person properties are read at send time.
 */
const ON_FREE = "person.properties.plan_tier == 'free'"
const F = PLANS.free

/**
 * The drafts they can publish, counted by `waiting-drafts.ts` minutes before
 * the send. The count is only good for the posts it was made for, so it is
 * used when it names the post this run started from; a missing or older one
 * reads as unknown, and the email says nothing about drafts.
 */
const DRAFTS = 'person.properties.waiting_drafts'
const HAS_DRAFTS = `${DRAFTS} > 0 and person.properties.waiting_drafts_for contains event.properties.post_id`
const byDrafts = (some: string, none: string) => `{% if ${HAS_DRAFTS} %}${some}{% else %}${none}{% endif %}`

/**
 * Both buttons go through `/home`, which finds the workspace and the account
 * when they click: either can be gone by then, and the page still opens. The
 * `utm_content` tells the two versions' clicks apart.
 */
const home = (locale: Locale, query: string, content: string) =>
  withUtm(`https://antwork.io${locale === 'es' ? '/es' : ''}/home?${query}`, { campaign: CAMPAIGN, content })

const draftsLink = (locale: Locale) =>
  home(locale, 'to=posts&status=draft&workspace={{ person.properties.waiting_drafts_workspace_id }}', 'drafts')

/** `account_id` is missing on a publish from before the event carried it: the platform decides then. */
const newPostLink = (locale: Locale) =>
  home(
    locale,
    'to=compose&workspace={{ event.properties.workspace_id }}' +
      '{% if event.properties.account_id %}&accountId={{ event.properties.account_id }}{% endif %}' +
      '&platform={{ event.properties.platform }}',
    'new-post'
  )

const COPY = {
  en: {
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    week: `It has been a week since your last ${LIQUID_PLATFORM_NAME} post went out through Antwork.`,
    drafts: {
      subject: plural(DRAFTS, 'Your draft is waiting for you', `{{ ${DRAFTS} }} drafts are waiting for you`),
      preheader: plural(DRAFTS, '1 saved draft has not gone out yet. Open it and finish it.', `{{ ${DRAFTS} }} saved drafts have not gone out yet. Open them and pick one.`),
      lead: plural(
        DRAFTS,
        'You have <strong>1 draft</strong> saved that has not gone out. Give it a last look, then publish it or pick a time.',
        `You have <strong>{{ ${DRAFTS} }} drafts</strong> saved that have not gone out. Pick one, give it a last look, then publish it or pick a time.`
      ),
      cta: plural(DRAFTS, 'Open my draft', `Open my {{ ${DRAFTS} }} drafts`),
      ai: 'Or tell your AI: “Show me the drafts I have waiting in Antwork.”',
    },
    none: {
      subject: 'Ready for your next post?',
      preheader: 'Start a new one with a click, or ask your AI to draft it.',
      lead: 'When you are ready for the next one, this opens a new post:',
      cta: 'Write my next post',
      ai: `Or tell your AI: “Draft my next ${LIQUID_PLATFORM_NAME} post in my voice and show it to me before anything goes out.”`,
    },
    free: `On Free you can still publish ${F.postsPerMonth} posts a month across ${F.accounts} accounts, at no cost.`,
    reply: 'Did something get in the way? Reply and tell me, I read every one.',
    reason: 'You get this because you published with Antwork and have not posted for a week. It is the only one.',
  },
  es: {
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    week: `Hace una semana que salió tu último post de ${LIQUID_PLATFORM_NAME} con Antwork.`,
    drafts: {
      subject: plural(DRAFTS, 'Tu borrador te está esperando', `Tienes {{ ${DRAFTS} }} borradores esperándote`),
      preheader: plural(DRAFTS, '1 borrador guardado aún no ha salido. Ábrelo y termínalo.', `{{ ${DRAFTS} }} borradores guardados aún no han salido. Ábrelos y elige uno.`),
      lead: plural(
        DRAFTS,
        'Tienes <strong>1 borrador</strong> guardado que aún no ha salido. Dale un último vistazo y publícalo o elige una hora.',
        `Tienes <strong>{{ ${DRAFTS} }} borradores</strong> guardados que aún no han salido. Elige uno, dale un último vistazo y publícalo o ponle hora.`
      ),
      cta: plural(DRAFTS, 'Abrir mi borrador', `Abrir mis {{ ${DRAFTS} }} borradores`),
      ai: 'O dile a tu IA: «Enséñame los borradores que tengo pendientes en Antwork».',
    },
    none: {
      subject: '¿Preparamos tu próximo post?',
      preheader: 'Empieza uno nuevo con un clic, o pídele a tu IA que lo redacte.',
      lead: 'Cuando quieras hacer el siguiente, esto abre un post nuevo:',
      cta: 'Escribir mi próximo post',
      ai: `O dile a tu IA: «Redacta mi próximo post de ${LIQUID_PLATFORM_NAME} con mi voz y enséñamelo antes de publicar nada».`,
    },
    free: `En el plan Free puedes seguir publicando ${F.postsPerMonth} posts al mes entre ${F.accounts} cuentas, sin coste.`,
    reply: '¿Algo se ha cruzado? Responde y cuéntamelo, leo todos.',
    reason: 'Recibes esto porque publicaste con Antwork y llevas una semana sin publicar. Es el único.',
  },
}

const plain = (html: string) => html.replace(/<\/?strong>/g, '')

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const html = (v: typeof c.drafts, href: string) =>
    [emailText(`${c.week} ${v.lead}`), emailButton(href, v.cta), emailText(v.ai)].join('\n')
  const text = (v: typeof c.drafts, href: string) =>
    [plain(`${c.week} ${v.lead}`), '', `${v.cta}: ${href}`, '', v.ai].join('\n')
  return {
    subject: byDrafts(c.drafts.subject, c.none.subject),
    preheader: byDrafts(c.drafts.preheader, c.none.preheader),
    reason: c.reason,
    body: [
      emailText(c.greeting),
      byDrafts(html(c.drafts, draftsLink(locale)), html(c.none, newPostLink(locale))),
      `{% if ${ON_FREE} %}${emailText(c.free)}{% endif %}`,
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [
      c.greeting,
      '',
      byDrafts(text(c.drafts, draftsLink(locale)), text(c.none, newPostLink(locale))),
      `{% if ${ON_FREE} %}\n${c.free}\n{% endif %}`,
      c.reply,
    ].join('\n'),
  }
}

/**
 * Sent once, ever, to someone who published at least twice and then went 7
 * days without a `post_published`. Two versions: the drafts waiting for them,
 * with how many, or a new post for the account they last published to. No
 * offer and no pricing, and one way back.
 *
 * Its workflow is {@link WENT_QUIET_WORKFLOW}, created in prd PostHog from that
 * definition on 2026-11-30 as a draft. It sends
 * nothing until Iker enables it there.
 */
export const wentQuiet: LifecycleEmail = {
  key: 'went-quiet',
  name: 'Retention — went quiet for 7 days',
  target: { kind: 'hog_flow_action', id: '01a22c18-ce2c-0000-4fed-ac422eb60f10', actionId: 'email_went_quiet' },
  sender: 'iker',
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}

/**
 * The PostHog workflow that sends {@link wentQuiet}, in the `hog_flows` API
 * shape the other lifecycle workflows use (filters only: PostHog compiles the
 * bytecode on save, and the sync writes the email step's content).
 *
 * Why the mask is a person property and not `trigger_masking`: a trigger mask
 * on `{person.id}` lets exactly one run in, the one from the second publish.
 * Anyone who publishes again inside those 7 days ends that run, the mask keeps
 * every later run out, and the people who publish most often would never get
 * it. So every qualifying publish starts a run, a newer publish ends the older
 * one, and the run that survives 7 quiet days stamps `went_quiet_email_at` on
 * the person before the email; the guard in front of it exits anyone already
 * stamped. Once per person, for good.
 *
 * Unsubscribed people: `message_category_type: 'marketing'` (PostHog skips
 * anyone opted out). Internal and test accounts: `is_internal` plus
 * `filter_test_accounts`. Deleted accounts (#3215): `account_disabled`.
 */
export const WENT_QUIET_WORKFLOW = {
  name: 'Went quiet for 7 days',
  description:
    'Someone who has published at least twice publishes nothing for 7 days. Every publish starts a run; a newer publish exits the older one, so only 7 quiet days reach the email. Once per person: the run stamps went_quiet_email_at and the guard exits anyone already stamped.',
  trigger: {
    type: 'event',
    filters: {
      events: [
        {
          id: 'post_published',
          name: 'post_published',
          type: 'events',
          properties: [
            { key: 'is_internal', type: 'event', value: ['true'], operator: 'is_not' },
            // On the event since this change: the person's lifetime published count, this post included.
            { key: 'posts_published_total', type: 'event', value: 2, operator: 'gte' },
          ],
        },
      ],
      source: 'events',
      filter_test_accounts: true,
    },
  },
  trigger_masking: null,
  conversion: null,
  exit_condition: 'exit_on_conversion',
  actions: [
    { id: 'trigger', type: 'trigger', name: 'Published (2nd post or later)' },
    {
      id: 'wait_quiet',
      type: 'wait_until_condition',
      name: 'Wait 7 days for another publish',
      config: {
        events: [{ name: 'Published again', filters: { events: [{ id: 'post_published', name: 'post_published', type: 'events' }], source: 'events' } }],
        condition: { filters: null },
        max_wait_duration: '7d',
      },
    },
    {
      id: 'not_sent_yet',
      type: 'conditional_branch',
      name: 'Not sent before, account not deleted',
      config: {
        conditions: [
          { filters: { source: 'events', properties: [{ key: 'went_quiet_email_at', type: 'person', operator: 'is_set', value: 'is_set' }] } },
          { filters: { source: 'events', properties: [{ key: 'account_disabled', type: 'person', operator: 'exact', value: ['true'] }] } },
        ],
      },
    },
    {
      id: 'mark_sent',
      type: 'function',
      name: 'Mask: stamp went_quiet_email_at',
      config: {
        template_id: 'template-posthog-update-person-properties',
        inputs: {
          distinct_id: { value: '{event.distinct_id}' },
          set_once_properties: { value: { went_quiet_email_at: '{now()}' } },
        },
      },
    },
    {
      id: 'email_went_quiet',
      type: 'function_email',
      name: 'Email the user',
      filters: { source: 'events', properties: [{ key: 'account_disabled', type: 'person', value: ['true'], operator: 'is_not' }] },
      config: { template_id: 'template-email', message_category_type: 'marketing' },
    },
    { id: 'exit', type: 'exit', name: 'Exit', config: { reason: 'Published again, already sent, or sent now' } },
  ],
  edges: [
    { from: 'trigger', to: 'wait_quiet', type: 'continue' },
    // A publish inside the 7 days: its own run carries on, this one ends.
    { from: 'wait_quiet', to: 'exit', type: 'branch', index: 0 },
    { from: 'wait_quiet', to: 'not_sent_yet', type: 'continue' },
    { from: 'not_sent_yet', to: 'exit', type: 'branch', index: 0 },
    { from: 'not_sent_yet', to: 'exit', type: 'branch', index: 1 },
    { from: 'not_sent_yet', to: 'mark_sent', type: 'continue' },
    { from: 'mark_sent', to: 'email_went_quiet', type: 'continue' },
    { from: 'email_went_quiet', to: 'exit', type: 'continue' },
  ],
} as const
