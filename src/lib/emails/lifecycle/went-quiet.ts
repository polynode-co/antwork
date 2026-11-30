import { emailButton, emailPanel, emailText } from '../../email-layout'
import { PLANS } from '../../billing/entitlements'
import { emailCheck } from '../parts'
import { plural, type Locale } from './blocks'
import { LIQUID_PLATFORM_NAME, bilingualEmail, homeLink, liquidGreeting, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'went-quiet'

/**
 * The run that reaches the email is the one started by the person's last
 * `post_published` (every earlier run exits on the publish after it), so the
 * event is their last post and the person properties are read at send time.
 */
const SOCIAL = 'person.properties.social_count'
const ON_FREE = "person.properties.plan_tier == 'free'"
const F = PLANS.free

const COPY = {
  en: {
    subject: 'Ready for your next post?',
    preheader: 'Your accounts are still connected. One message to your AI drafts the next one.',
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: `It has been a week since your last ${LIQUID_PLATFORM_NAME} post went out through Antwork. What you set up is still there, so picking up again takes a minute.`,
    waiting: 'What is waiting for you',
    accounts: `{% if ${SOCIAL} > 0 %}${emailCheck(`<strong>${plural(SOCIAL, '1 connected account', `{{ ${SOCIAL} }} connected accounts`)}</strong>, ready to publish.`)}{% endif %}`,
    accountsText: `{% if ${SOCIAL} > 0 %}- ${plural(SOCIAL, '1 connected account', `{{ ${SOCIAL} }} connected accounts`)}, ready to publish.\n{% endif %}`,
    drafts: '<strong>Any drafts you saved</strong>, with their text, media and settings.',
    draftsText: 'Any drafts you saved, with their text, media and settings.',
    free: `<strong>On Free you can still publish ${F.postsPerMonth} posts a month</strong> across ${F.accounts} accounts, at no cost.`,
    freeText: `On Free you can still publish ${F.postsPerMonth} posts a month across ${F.accounts} accounts, at no cost.`,
    cta: 'Open Antwork',
    ai: `Or tell your AI: “Draft my next ${LIQUID_PLATFORM_NAME} post in my voice and show it to me before anything goes out.”`,
    reply: 'Did something get in the way? Reply and tell me, I read every one.',
    reason: 'You get this because you published with Antwork and have not posted for a week. It is the only one.',
  },
  es: {
    subject: '¿Preparamos tu próximo post?',
    preheader: 'Tus cuentas siguen conectadas. Un mensaje a tu IA redacta el siguiente.',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: `Hace una semana que salió tu último post de ${LIQUID_PLATFORM_NAME} con Antwork. Lo que configuraste sigue ahí, así que retomarlo es cosa de un minuto.`,
    waiting: 'Lo que te espera',
    accounts: `{% if ${SOCIAL} > 0 %}${emailCheck(`<strong>${plural(SOCIAL, '1 cuenta conectada', `{{ ${SOCIAL} }} cuentas conectadas`)}</strong>, lista${plural(SOCIAL, '', 's')} para publicar.`)}{% endif %}`,
    accountsText: `{% if ${SOCIAL} > 0 %}- ${plural(SOCIAL, '1 cuenta conectada', `{{ ${SOCIAL} }} cuentas conectadas`)}, lista${plural(SOCIAL, '', 's')} para publicar.\n{% endif %}`,
    drafts: '<strong>Los borradores que guardaste</strong>, con su texto, archivos y ajustes.',
    draftsText: 'Los borradores que guardaste, con su texto, archivos y ajustes.',
    free: `<strong>En el plan Free puedes seguir publicando ${F.postsPerMonth} posts al mes</strong> entre ${F.accounts} cuentas, sin coste.`,
    freeText: `En el plan Free puedes seguir publicando ${F.postsPerMonth} posts al mes entre ${F.accounts} cuentas, sin coste.`,
    cta: 'Abrir Antwork',
    ai: `O dile a tu IA: «Redacta mi próximo post de ${LIQUID_PLATFORM_NAME} con mi voz y enséñamelo antes de publicar nada».`,
    reply: '¿Algo se ha cruzado? Responde y cuéntamelo, leo todos.',
    reason: 'Recibes esto porque publicaste con Antwork y llevas una semana sin publicar. Es el único.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  // The posts list: the drafts are the first thing they see, and composing is one click from there.
  const open = homeLink(locale, 'posts', { campaign: CAMPAIGN, content: 'open' })
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailText(c.greeting),
      emailText(c.lead),
      emailPanel(c.accounts + emailCheck(c.drafts) + `{% if ${ON_FREE} %}${emailCheck(c.free)}{% endif %}`, { label: c.waiting }),
      emailButton(open, c.cta),
      emailText(c.ai),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [
      c.greeting,
      '',
      c.lead,
      '',
      `${c.waiting}:`,
      `${c.accountsText}- ${c.draftsText}{% if ${ON_FREE} %}\n- ${c.freeText}{% endif %}`,
      '',
      `${c.cta}: ${open}`,
      '',
      c.ai,
      '',
      c.reply,
    ].join('\n'),
  }
}

/**
 * Sent once, ever, to someone who published at least twice and then went 7
 * days without a `post_published`. No offer and no
 * pricing: what is still there, and one way back.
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
