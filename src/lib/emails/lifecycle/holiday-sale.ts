import { emailButton, emailEyebrow, emailHeading, emailHero, emailText } from '../../email-layout'
import { surfaceColors } from '../../colors'
import { PLANS } from '../../billing/entitlements'
import type { Locale } from './blocks'
import { bilingualEmail, liquidGreeting, withUtm, type LocalizedEmail } from './shell'
import { money } from './trial-copy'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'holiday-sale'

/**
 * The holiday sale (`billing/holiday-offer.ts`), announced once as a PostHog
 * broadcast from Iker to people whose trial ended without paying and who kept
 * posting on Free. Laid out from the Pencil board "Holiday sale · pricing,
 * in-app, email (2026-12-20)": the ants carrying the present, one line of
 * lead, the price struck through in a cream box, one button to the pricing
 * page (which opens on yearly during the sale), and the deadline under it.
 *
 * Every figure comes from plans.json (Pro's yearly price, the sale's
 * percentage); the words are all in `COPY`, so a change to the copy is a
 * change to this one object. The deadline is the sale's own (31 December,
 * 23:59 Madrid): if `HOLIDAY_OFFER` moves it, change `ENDS` too.
 */
const OFF = PLANS.holidayOffer.percentOff
const YEAR = PLANS.builder.yearlyUsd
const FIRST_YEAR = (YEAR * (100 - OFF)) / 100
const ENDS = { en: '31 December', es: '31 de diciembre' } as const

const COPY = {
  en: {
    subject: '🎁 A holiday present from Antwork: half price on Pro',
    preheader: `${OFF}% off your first year of Pro, until ${ENDS.en}.`,
    eyebrow: 'Holiday sale',
    heading: `Half price on Pro, until ${ENDS.en}`,
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: `You've kept posting with Antwork since your trial ended, so here's a small present before the year ends. Until ${ENDS.en}, every yearly plan is half price for its first year.`,
    row: 'Pro, first year',
    perMonth: `That's ${money('en', FIRST_YEAR / 12)} a month for the whole year. Plus VAT where it applies.`,
    back: 'Unlimited posts, analytics, comments and recurring posts come back, with everything you already set up.',
    cta: 'Open my present',
    ends: `Ends ${ENDS.en}`,
    signoff: 'Happy holidays, and a great 2027,',
    reason: 'You get this because you have an Antwork account.',
  },
  es: {
    subject: '🎁 Un regalo de Navidad de Antwork: Pro a mitad de precio',
    preheader: `${OFF}% en tu primer año de Pro, hasta el ${ENDS.es}.`,
    eyebrow: 'Rebajas de Navidad',
    heading: `Pro a mitad de precio, hasta el ${ENDS.es}`,
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: `Has seguido publicando con Antwork después de tu prueba, así que antes de que acabe el año te traigo un regalo. Hasta el ${ENDS.es}, todos los planes anuales están a mitad de precio el primer año.`,
    row: 'Pro, primer año',
    perMonth: `Son ${money('es', FIRST_YEAR / 12)} al mes durante todo el año. Más IVA donde corresponda.`,
    back: 'Vuelven las publicaciones ilimitadas, las analíticas, los comentarios y las publicaciones recurrentes, con todo lo que ya configuraste.',
    cta: 'Abrir mi regalo',
    ends: `Termina el ${ENDS.es}`,
    signoff: 'Felices fiestas y feliz 2027,',
    reason: 'Recibes esto porque tienes una cuenta de Antwork.',
  },
}

const SANS = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
const { ink, inkMuted, rule } = surfaceColors

/** The cream box: the plan on the left, the list price struck through and the sale price on the right, the monthly figure under it. */
function priceBox(locale: Locale): string {
  const c = COPY[locale]
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 20px;background-color:#FAF8F3;border:1px solid ${rule};border-radius:8px;">
  <tr>
    <td style="padding:14px 18px 4px;font-family:${SANS};font-size:15px;line-height:1.4;font-weight:600;color:${ink};">${c.row}</td>
    <td align="right" style="padding:14px 18px 4px;font-family:${SANS};font-size:15px;line-height:1.4;white-space:nowrap;"><span style="color:#999999;text-decoration:line-through;">${money(locale, YEAR)}</span>&nbsp; <strong style="color:#C2410C;">${money(locale, FIRST_YEAR)}</strong></td>
  </tr>
  <tr>
    <td colspan="2" style="padding:0 18px 14px;font-family:${SANS};font-size:13px;line-height:1.5;color:${inkMuted};">${c.perMonth}</td>
  </tr>
</table>`
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  // The pricing page: during the sale it opens on yearly with the struck-through
  // prices, and a signed-in reader's checkout takes the coupon by itself.
  const url = withUtm(`https://antwork.io${locale === 'es' ? '/es' : ''}/pricing`, { campaign: CAMPAIGN, content: 'open-present' })
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailEyebrow(c.eyebrow),
      emailHeading(c.heading),
      emailText(c.greeting),
      emailText(c.lead),
      priceBox(locale),
      emailText(c.back),
      emailButton(url, c.cta),
      `<p style="margin:-6px 0 22px;font-family:${SANS};font-size:13px;line-height:1.4;color:${inkMuted};text-align:center;">${c.ends}</p>`,
      emailText(c.signoff, { last: true }),
    ].join('\n'),
    text: [
      c.greeting, '', c.lead, '',
      `${c.row}: ${money(locale, YEAR)} → ${money(locale, FIRST_YEAR)}`, c.perMonth, '',
      c.back, '', `${c.cta}: ${url}`, c.ends, '', c.signoff,
    ].join('\n'),
  }
}

/** The broadcast "Holiday sale · win-back (trial ended, still posting on Free)". */
export const holidaySale: LifecycleEmail = {
  key: 'holiday-sale',
  name: 'Billing — holiday sale (trial ended, still posting on Free)',
  // Not in PostHog yet: the broadcast is created by hand after the owner approves.
  target: { kind: 'unpublished' },
  sender: 'iker',
  ...bilingualEmail(
    { en: render('en'), es: render('es') },
    { campaign: CAMPAIGN, hero: emailHero('holiday-sale', 'Antwork ants in Santa hats carrying a present') }
  ),
}
