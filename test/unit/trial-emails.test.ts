import { foundingOfferEnding } from '@/lib/emails/lifecycle/founding-offer-ending'
import { proTrialEnding } from '@/lib/emails/lifecycle/pro-trial-ending'
import { proTrialEnded } from '@/lib/emails/lifecycle/pro-trial-ended'
import { LIFECYCLE_EMAILS } from '@/lib/emails/lifecycle'
import { PAID_PLANS, PAID_PLAN_NAMES, PLANS } from '@/lib/billing/entitlements'
import { usd } from '@/lib/billing/plan-copy-vars'
import { renderLiquid } from '../utils/liquid'

/**
 * The trial and founding-offer emails: every price from `PLANS`, the offer's
 * branches, and the warning about scheduled posts on accounts that would pause.
 */
const OFF = PLANS.foundingOffer.percentOff
const firstYear = (yearly: number) => (yearly * (100 - OFF)) / 100
const bodies = (email: { html: string; text: string }) => [email.html, email.text]

describe('founding-offer-ending email', () => {
  it('is registered, so it renders into the PostHog artifact', () => {
    expect(LIFECYCLE_EMAILS).toContain(foundingOfferEnding)
  })

  it('names the deadline in the subject, in both languages', () => {
    expect(foundingOfferEnding.subject).toContain(`Your ${OFF}% off ends on {{ event.properties.offer_ends_on_en }}`)
    expect(foundingOfferEnding.subject).toContain('{{ event.properties.offer_ends_on_es }}')
  })

  it("prices every paid plan's first year at the offer, monthly and in total", () => {
    // The html sets them as a table (name, price over the year, accounts);
    // the text keeps one line per plan.
    for (const plan of PAID_PLANS) {
      const year = firstYear(PLANS[plan].yearlyUsd)
      const yearly = PLANS[plan].yearlyUsd
      const html = foundingOfferEnding.html
      expect(html).toContain(`>${PAID_PLAN_NAMES[plan]}</td>`)
      expect(html).toContain(`$${usd(year / 12)}/month`)
      expect(html).toContain(`$${usd(year)} first year<`)
      expect(html).not.toContain(`then $${usd(yearly)} a year`)
      expect(html).toContain(`${usd(year / 12).replace('.', ',')} $/mes`)
      expect(html).toContain(`Up to ${PLANS[plan].accounts} accounts`)
      const text = foundingOfferEnding.text
      expect(text).toContain(`${PAID_PLAN_NAMES[plan]}: $${usd(year / 12)}/month`)
      expect(text).toContain(`$${usd(year)} for the first year.`)
      expect(text).toContain(`${PAID_PLAN_NAMES[plan]}: ${usd(year / 12).replace('.', ',')} $/mes`)
    }
  })

  it('sends one button to /billing, in the reader\'s language', () => {
    expect(foundingOfferEnding.html).toContain('href="https://antwork.io/billing?utm_source=antwork')
    expect(foundingOfferEnding.html).toContain('href="https://antwork.io/es/billing?utm_source=antwork')
    // One per language branch.
    expect(foundingOfferEnding.html.match(/utm_content=claim-offer/g)).toHaveLength(2)
  })

  it('writes to a payer about switching to yearly, never about a trial', () => {
    expect(foundingOfferEnding.html).toContain('{% if event.properties.paying %}')
    expect(foundingOfferEnding.html).toContain('You are on {{ event.properties.paid_plan_name }} monthly')
    // The Free fallout and the pause warnings are inside the trial branch.
    expect(foundingOfferEnding.html).toContain('{% if event.properties.on_trial %}')
    expect(foundingOfferEnding.html).toContain('{% if event.properties.on_trial and event.properties.accounts_over_free > 0 %}')
  })

  it('warns about scheduled posts only when some would not go out', () => {
    for (const body of bodies(foundingOfferEnding)) {
      expect(body).toContain('{% if event.properties.scheduled_on_paused > 0 %}')
      expect(body).toContain(
        "scheduled posts after {{ event.properties.trial_ends_on_en }} are on accounts that will pause, so they won't go out{% endif %}"
      )
      expect(body).toContain(` unless you upgrade or choose which ${PLANS.free.accounts} accounts stay active.`)
      expect(body).toContain('1 scheduled post after')
    }
  })

  it('has no em dashes', () => {
    for (const body of [...bodies(foundingOfferEnding), foundingOfferEnding.subject]) expect(body).not.toContain('—')
  })
})

describe('pro-trial-ending email', () => {
  const trial = { trial_plan_name: 'Pro', trial_end_on_en: 'December 9', trial_end_on_es: '9 de diciembre' }
  const offerOpen = (days: number) => ({ ...trial, founding_offer_active: true, offer_percent: 40, founding_offer_days_left: days })

  it.each([
    ['no offer', trial],
    ['an offer open', offerOpen(3)],
  ])('says the trial is ending in the subject, with %s', (_case, props) => {
    expect(renderLiquid(proTrialEnding.subject, props, 'en')).toBe('Your Pro trial ends December 9: keep unlimited posts and analytics')
    expect(renderLiquid(proTrialEnding.subject, props, 'es')).toBe('Tu prueba de Pro termina el 9 de diciembre: conserva posts ilimitados y analíticas')
  })

  it('names an open offer and its days left in the preheader, and nothing about one otherwise', () => {
    const preheader = (props: Record<string, unknown>, locale: 'en' | 'es') => renderLiquid(proTrialEnding.preheader, props, locale)
    const used = { en: 'Here is what you used, and what changes on Free.', es: 'Esto es lo que has usado y lo que cambia en el plan Free.' }
    expect(preheader(offerOpen(3), 'en')).toBe(`40% off your first year ends in 3 days. ${used.en}`)
    expect(preheader(offerOpen(1), 'en')).toBe(`40% off your first year ends in 1 day. ${used.en}`)
    expect(preheader(offerOpen(3), 'es')).toBe(`Tu 40% de descuento en el primer año termina en 3 días. ${used.es}`)
    expect(preheader(offerOpen(1), 'es')).toBe(`Tu 40% de descuento en el primer año termina en 1 día. ${used.es}`)
    expect(preheader(trial, 'en')).toBe(used.en)
    expect(preheader(trial, 'es')).toBe(used.es)
  })

  it('leads the body with the last call when an offer is open', () => {
    for (const body of bodies(proTrialEnding)) {
      expect(body).toContain(`{% if event.properties.founding_offer_active and event.properties.offer_percent %}`)
      expect(body).toContain('Last call: {{ event.properties.offer_percent }}% off your first year ends in')
    }
  })

  // A launch offer (or Black Friday's) sets the same flag with its own
  // percentage; the email quotes whichever one the sweep sent.
  it("states the open offer's own percentage, and drops the offer without one", () => {
    const LAUNCH = OFF === 35 ? 40 : 35
    const props = { founding_offer_active: true, founding_offer_days_left: 3, offer_percent: LAUNCH, trial_plan_name: 'Pro', trial_end_on_en: 'December 9', trial_end_at_en: 'Dec 9, 10:00', trial_end_at_es: '9 dic, 10:00' }
    for (const locale of ['en', 'es'] as const) {
      const preheader = renderLiquid(proTrialEnding.preheader, props, locale)
      const text = renderLiquid(proTrialEnding.text, props, locale)
      for (const out of [preheader, text]) {
        expect(out).toContain(`${LAUNCH}%`)
        expect(out).not.toContain(`${OFF}%`)
      }
    }
    // An event from before the percentage was sent: the plain reminder, no number.
    const { offer_percent: _omit, ...old } = props
    expect(renderLiquid(proTrialEnding.preheader, old)).not.toContain('% off')
    expect(renderLiquid(proTrialEnding.text, old)).not.toContain('% off')
  })

  // The daily sweep sends it one to two days before the end, so a count of
  // days would be wrong by the time it is read; the date is not.
  it('names the end to the minute on the reader\'s clock, never a count of days', () => {
    for (const body of bodies(proTrialEnding)) {
      expect(body).not.toContain('event.properties.days_left')
      // Bold in the HTML, plain in the text version.
      const plain = body.replace(/<\/?strong>/g, '')
      // The title names it (v2 design, 2026-11-12).
      expect(plain).toContain('trial ends on {{ event.properties.trial_end_at_en }}')
      expect(plain).toContain('termina el {{ event.properties.trial_end_at_es }}')
      expect(body).toContain('When your trial ends on {{ event.properties.trial_end_at_en }}, ')
      expect(body).toContain('Cuando tu prueba termine el {{ event.properties.trial_end_at_es }}, ')
    }
    expect(proTrialEnding.subject).not.toContain('event.properties.days_left')
  })

  it('lists every paid plan at its list price', () => {
    for (const body of bodies(proTrialEnding)) {
      for (const plan of PAID_PLANS) {
        expect(body).toContain(
          plan === 'builder'
            ? `Pro is $${usd(PLANS[plan].monthlyUsd)} a month ($${usd(PLANS[plan].yearlyUsd)} a year).`
            : `${PAID_PLAN_NAMES[plan]} $${usd(PLANS[plan].monthlyUsd)} a month ($${usd(PLANS[plan].yearlyUsd)} a year) for ${PLANS[plan].accounts}`
        )
      }
    }
  })

  it('keeps the plan they tried as the button, and names the posts that go back to drafts', () => {
    expect(proTrialEnding.html).toContain('Keep {{ event.properties.trial_plan_name }}')
    expect(proTrialEnding.html).toContain('{% if event.properties.posts_to_drafts > 0 %}')
    for (const body of bodies(proTrialEnding)) {
      expect(body).toContain('{{ event.properties.posts_to_drafts }} of your scheduled posts go{% endif %} back to drafts')
      // Split by reason only when both apply; one reason is a clause, never "10: 10 because…".
      expect(body).toContain("{% if event.properties.posts_to_drafts_over_cap > 0 and event.properties.posts_to_drafts_paused > 0 %}: {{ event.properties.posts_to_drafts_over_cap }} over Free's 10 posts a month and {{ event.properties.posts_to_drafts_paused }} on accounts that pause")
      expect(body).toContain("{% elsif event.properties.posts_to_drafts_over_cap > 0 %} because {% if event.properties.posts_to_drafts == 1 %}it goes{% else %}they go{% endif %} over Free's 10 posts a month")
      expect(body).toContain('{{ event.properties.posts_kept_after_trial }} stay scheduled.')
      expect(body).toContain('Upgrade before then and none of them move; upgrade later and the ones still ahead go back on schedule.')
      expect(body).toContain('{{ event.properties.posts_to_drafts }} de tus posts programados vuelven')
    }
  })

  it('tells a user on Free how many queued posts went back to drafts', () => {
    expect(proTrialEnded.html).toContain('{% if event.properties.posts_moved_to_drafts > 0 %}')
    expect(proTrialEnded.html).toContain('{{ event.properties.posts_moved_to_drafts }} scheduled posts went{% endif %} back to drafts</strong>')
    expect(proTrialEnded.html).toContain(': {{ event.properties.posts_moved_over_cap }} over Free\'s 10 posts a month and {{ event.properties.posts_moved_paused }} on paused accounts')
  })

  it('counts the trial, not the month, and spells out the post cap only to those past it', () => {
    for (const body of bodies(proTrialEnding)) {
      expect(body).toContain('{{ event.properties.posts_in_trial }} posts')
      expect(body).toContain('{% if event.properties.posts_over_free > 0 %}')
      expect(body).toContain('{% if event.properties.posts_this_month >= event.properties.free_posts_per_month %}')
      expect(body).toContain("You posted more than Free's 10 a month during the trial.")
      expect(body).toContain('{{ event.properties.posts_reset_on_en }}')
      expect(body).toContain('{{ event.properties.posts_reset_on_es }}')
      expect(body).not.toContain('—')
    }
  })
})

describe('pro-trial-ended email', () => {
  it('says the founding offer ended only to those who had it', () => {
    for (const body of bodies(proTrialEnded)) {
      expect(body).toContain('{% if event.properties.founding_offer_ended %}')
      expect(body).toContain('Your founding offer ended with the trial.')
      expect(body).toContain('Tu oferta fundadora terminó con la prueba.')
    }
  })

  it('says when posting resumes, only to those already at the cap this month', () => {
    for (const body of bodies(proTrialEnded)) {
      expect(body).toContain('{% if event.properties.posts_this_month >= event.properties.free_posts_per_month %}')
      expect(body.replace(/<\/?strong>/g, '')).toContain('so new posts wait until {{ event.properties.posts_reset_on_en }}')
      expect(body.replace(/<\/?strong>/g, '')).toContain('los nuevos esperan hasta el {{ event.properties.posts_reset_on_es }}')
      expect(body).not.toContain('—')
    }
  })
})

describe('where the trial emails send from', () => {
  it.each([
    [foundingOfferEnding, '01a188ae-44f0-0000-3ad1-1410b8bf7ba5', 'email_founding_offer_ending'],
    [proTrialEnding, '01a188ae-846d-0000-c921-8d7a3e163c19', 'email_trial_ending'],
    [proTrialEnded, '01a188ae-a350-0000-26b3-20052cdf8a66', 'email_trial_ended'],
  ])('%#: writes to its draft workflow step', (email, id, actionId) => {
    expect(email.target).toEqual({ kind: 'hog_flow_action', id, actionId })
  })
})

describe('counts read right at 1', () => {
  it('never says "1 accounts", "1 posts" or "1 days"', () => {
    for (const email of [proTrialEnding, proTrialEnded, foundingOfferEnding]) {
      for (const body of [...bodies(email), email.subject]) {
        expect(body).not.toMatch(/\b1 (accounts|posts|days|cuentas|días)\b/)
      }
    }
    expect(proTrialEnding.html).toContain(
      'and you have {% if event.properties.accounts == 1 %}1 account{% else %}{{ event.properties.accounts }} accounts{% endif %} connected.'
    )
    expect(proTrialEnding.html).toContain(
      '{% if event.properties.posts_in_trial == 1 %}1 post{% else %}{{ event.properties.posts_in_trial }} posts{% endif %}'
    )
    expect(proTrialEnding.html).toContain(
      'y tienes {% if event.properties.accounts == 1 %}1 cuenta conectada{% else %}{{ event.properties.accounts }} cuentas conectadas{% endif %}.'
    )
    expect(proTrialEnded.html).toContain('{% if event.properties.accounts_paused == 1 %}Your newest account is paused.{% else %}')
  })
})

describe('pro-trial-ended Free explainer (#3234)', () => {
  it('says which accounts stay active, how to choose them and what still publishes, in both languages', () => {
    for (const body of bodies(proTrialEnded)) {
      // Only with an account to talk about.
      expect(body).toContain('{% if event.properties.accounts != blank and event.properties.accounts > 0 %}')
      expect(body).toContain('What still works on Free')
      expect(body).toContain('Lo que sigue funcionando en Free')
      expect(body).toContain('every post scheduled on an active account goes out at its time')
      expect(body).toContain('cada post programado en una cuenta activa sale a su hora')
      // Nothing paused: all of them stay active.
      expect(body).toContain('{% if event.properties.accounts_paused == blank or event.properties.accounts_paused == 0 %}')
      // Something paused: how to change which ones publish, by the button's own name.
      expect(body).toContain('{% if event.properties.accounts_paused > 0 %}')
      expect(body).toContain('press Choose active accounts')
      expect(body).toContain('pulsa Elegir cuentas activas')
      // Under the cap: the allowance and this month's count; at the cap the row above says when posting resumes.
      expect(body).toContain(`{% unless event.properties.posts_this_month >= event.properties.free_posts_per_month %}`)
      expect(body).toContain(`${PLANS.free.postsPerMonth} posts a month`)
    }
  })
})

describe('pro-trial-ended reactivate button', () => {
  it('offers "Reactivate everything" on the plan they tried when something was paused or moved', () => {
    const moved = '{% if event.properties.posts_moved_to_drafts > 0 or event.properties.accounts_paused > 0 %}'
    for (const body of bodies(proTrialEnded)) {
      expect(body).toContain(moved)
      expect(body).toContain('Reactivate everything')
      expect(body).toContain('Reactivar todo')
      expect(body).toContain('/pricing?start={% if event.properties.fits_trial_plan == false %}{{ event.properties.recommended_plan_id }}{% else %}{{ event.properties.trial_plan_id }}{% endif %}')
      expect(body).toContain('utm_content=reactivate')
    }
    // Otherwise the plain "Pick a plan".
    expect(proTrialEnded.html).toContain('Continue with')
  })
})

describe('what each trial email asks for, by situation', () => {
  it('ending: says what Free changes right after the usage, before the prices', () => {
    for (const body of bodies(proTrialEnding)) {
      const used = body.indexOf('During your trial you have')
      const paused = body.indexOf('newest account is paused')
      const nothing = body.indexOf('Nothing you have set up changes on Free')
      const keeps = body.indexOf('Free keeps')
      expect(used).toBeGreaterThan(-1)
      expect(paused).toBeGreaterThan(used)
      expect(nothing).toBeGreaterThan(paused)
      // What Pro adds, then the prices; what Free keeps rides on the
      // "Happy on Free? Do nothing." line under the button.
      const adds = body.indexOf('Pro adds')
      expect(adds).toBeGreaterThan(nothing)
      expect(body.indexOf('Pro is $')).toBeGreaterThan(adds)
      expect(keeps).toBeGreaterThan(body.indexOf('Happy on Free?'))
    }
  })

  it('ending: Free keeps Autopilot, and Pro adds only what Free lacks', () => {
    for (const body of bodies(proTrialEnding)) {
      expect(body).toContain('Autopilot with as many routines as you like')
      const adds = body.slice(body.indexOf('Pro adds')).toLowerCase()
      for (const item of [`${PLANS.builder.accounts} accounts`, 'unlimited posts', 'analytics on every post']) expect(adds).toContain(item)
      expect(body).not.toContain('X posts with a link')
      expect(body).not.toContain('GB of media')
      expect(body).not.toContain('Pro is $19 a month ($180 a year) for 5 accounts')
    }
  })

  it('ending: asks someone with no account to connect one, and never says "0 accounts connected"', () => {
    expect(proTrialEnding.html).toContain('{% if event.properties.accounts > 0 %}During your trial')
    expect(proTrialEnding.html).toContain('You have not connected a social account yet.')
    expect(proTrialEnding.html).toContain('{% elsif event.properties.accounts > 0 %}')
  })

  it('ended: with no account, the button is to connect one; "Choose your accounts" only when one was paused', () => {
    for (const body of bodies(proTrialEnded)) {
      expect(body).toContain('{% elsif event.properties.accounts != blank and event.properties.accounts == 0 %}')
      expect(body).toContain('utm_content=connect')
      expect(body).toContain('{% if event.properties.accounts_paused > 0 %}')
    }
    expect(proTrialEnded.html).toContain('Connect your first account')
    expect(proTrialEnded.html).toContain('Conectar tu primera cuenta')
  })

  it('ended: the reactivate line names only what was actually paused or moved, and says it once', () => {
    expect(proTrialEnded.html).toContain(
      'everything comes back as it was: {% if event.properties.accounts_paused > 0 %}'
    )
    expect(proTrialEnded.html).not.toContain('upgrading puts the ones still ahead back on schedule')
  })
})

describe('pro-trial-ending update email', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { proTrialEndingUpdate } = require('@/lib/emails/lifecycle/pro-trial-ending-update')

  it('writes to its own draft workflow step', () => {
    expect(proTrialEndingUpdate.target).toEqual({
      kind: 'hog_flow_action',
      id: '01a1b0ac-4732-0000-f4d7-7e5f1525239f',
      actionId: 'email_trial_ending_update',
    })
  })

  it('names the end and only the consequences that apply, in both languages', () => {
    for (const body of bodies(proTrialEndingUpdate)) {
      const plain = body.replace(/<\/?strong>/g, '')
      expect(plain).toContain('ends on {{ event.properties.trial_end_at_en }}.')
      expect(plain).toContain('termina el {{ event.properties.trial_end_at_es }}.')
      expect(body).toContain('{% if event.properties.accounts_over_free > 0 %}')
      expect(body).toContain('{% if event.properties.posts_to_drafts > 0 %}')
      expect(body).toContain('/pricing?start={% if event.properties.fits_trial_plan == false %}{{ event.properties.recommended_plan_id }}{% else %}{{ event.properties.trial_plan_id }}{% endif %}')
      expect(body).not.toContain('—')
      expect(body).not.toMatch(/\b1 (accounts|posts|days|cuentas|días)\b/)
    }
    // The trial's plan, or the one that holds every account (`planFitLine`).
    expect(proTrialEndingUpdate.html).toContain(
      '{% else %}Keep{% endif %} {% if event.properties.fits_trial_plan == false %}{{ event.properties.recommended_plan }}{% else %}{{ event.properties.trial_plan_name }}{% endif %}'
    )
    expect(proTrialEndingUpdate.html).toContain('{% else %}Mantener{% endif %}')
  })
})

describe('the review bonus in the trial ending email', () => {
  const base = {
    trial_plan_name: 'Pro',
    trial_plan_id: 'pro',
    trial_end_at_en: 'March 1, 12:00',
    trial_end_at_es: '1 de marzo, 12:00',
    founding_offer_active: false,
    offer_percent: null,
    accounts: 1,
  }
  const review = { review_bonus_available: true, review_bonus_days: 3, review_bonus_sites: [] }
  const sites = [{ name: 'Site A', url: 'https://reviews.example/antwork' }]

  it('offers the days with a link to the testimonial page, marked as this email, en and es', () => {
    const props = { ...base, ...review }
    const en = renderLiquid(proTrialEnding.text, props, 'en')
    expect(en).toContain('Get 3 more days: leave a review.')
    expect(en).toMatch(
      /Write a short testimonial: https:\/\/antwork\.io\/testimonial\?from=review-bonus&placement=email&.*utm_campaign=pro-trial-ending/
    )
    expect(en).not.toContain('one of these sites')
    const es = renderLiquid(proTrialEnding.text, props, 'es')
    expect(es).toContain('Consigue 3 días más: deja tu opinión.')
    expect(es).toContain('https://antwork.io/es/testimonial?from=review-bonus&placement=email')
    const html = renderLiquid(proTrialEnding.html, props, 'en')
    // A link in the line, not a second button competing with "Keep Pro".
    expect(html).toMatch(/<a href="https:\/\/antwork\.io\/testimonial\?from=review-bonus&amp;placement=email[^"]*"[^>]*>Write a short testimonial &rarr;<\/a>/)
    expect(html.match(/bgcolor="#C2410C"/g)).toHaveLength(1)
  })

  it('lists the external review sites when there are any', () => {
    const props = { ...base, ...review, review_bonus_sites: sites }
    const en = renderLiquid(proTrialEnding.text, props, 'en')
    expect(en).toContain('Or leave it on one of these sites, then press “I left my review” on the card in Antwork')
    expect(en).toContain('Site A: https://reviews.example/antwork')
    expect(renderLiquid(proTrialEnding.text, props, 'es')).toContain('O déjala en uno de estos sitios')
    expect(renderLiquid(proTrialEnding.html, props, 'en')).toContain('<a href="https://reviews.example/antwork"')
  })

  it('says nothing about it to someone who cannot get it', () => {
    const props = { ...base, ...review, review_bonus_available: false, review_bonus_sites: sites }
    for (const locale of ['en', 'es'] as const) {
      const out = renderLiquid(proTrialEnding.text, props, locale) + renderLiquid(proTrialEnding.html, props, locale)
      expect(out).not.toMatch(/testimonial|reviews\.example/)
    }
  })
})

describe('the trial first-month offer in the trial emails', () => {
  // What the sweep sends (`trialEndOfferFacts`); invented percentage.
  const offer = {
    monthly_offer_active: true,
    monthly_offer_percent: 25,
    monthly_offer_plan_id: 'pro',
    monthly_offer_plan_name: 'Pro',
    monthly_offer_price_en: '$14.25',
    monthly_offer_price_es: '14,25 $',
    monthly_offer_full_en: '$19',
    monthly_offer_full_es: '19 $',
    monthly_offer_deadline_at_en: 'March 3 at 13:00 (Madrid time)',
    monthly_offer_deadline_at_es: '3 de marzo a las 13:00 (hora de Madrid)',
    monthly_offer_yearly_percent: null,
  }
  const base = {
    trial_plan_name: 'Pro',
    trial_plan_id: 'pro',
    trial_end_at_en: 'March 1, 12:00',
    trial_end_at_es: '1 de marzo, 12:00',
    founding_offer_active: false,
    offer_percent: null,
    accounts: 1,
  }
  const yearlyList = `$${PLANS.builder.yearlyUsd}/year, save ${PLANS.yearlyDiscountPercent}%`

  it('the ending notice leads with it: price, exact deadline, a monthly button and the yearly path, en and es', () => {
    const props = { ...base, ...offer }
    const en = renderLiquid(proTrialEnding.text, props, 'en')
    expect(en).toContain('Upgrade before your trial ends: 25% off your first month of Pro, $14.25 instead of $19.')
    expect(en).toContain('The offer ends on March 3 at 13:00 (Madrid time)')
    expect(en).toMatch(/Get 25% off monthly: https:\/\/antwork\.io\/pricing\?start=pro&interval=month&.*utm_campaign=pro-trial-ending/)
    expect(en).toContain(`or yearly at ${yearlyList}: https://antwork.io/pricing?start=pro&interval=year`)
    const es = renderLiquid(proTrialEnding.text, props, 'es')
    expect(es).toContain('Mejora antes de que termine tu prueba: un 25% de descuento en tu primer mes de Pro, 14,25 $ en lugar de 19 $.')
    expect(es).toContain('La oferta termina el 3 de marzo a las 13:00 (hora de Madrid)')
    expect(es).toContain('Mensual con un 25% menos: https://antwork.io/es/pricing?start=pro&interval=month')
    const html = renderLiquid(proTrialEnding.html, props, 'en')
    expect(html).toContain('Get 25% off monthly')
    expect(html).toContain('March 3 at 13:00 (Madrid time)')
  })

  it('with a yearly offer open too, the yearly link names its own percentage', () => {
    const props = { ...base, ...offer, founding_offer_active: true, offer_percent: 40, founding_offer_days_left: 2, monthly_offer_yearly_percent: 40 }
    const en = renderLiquid(proTrialEnding.text, props, 'en')
    expect(en).toContain('25% off your first month of Pro')
    expect(en).toContain('or 40% off your first year: https://antwork.io/pricing?start=pro&interval=year')
    expect(renderLiquid(proTrialEnding.text, props, 'es')).toContain('o un 40% menos el primer año')
  })

  it('with the trial-end first year off, both emails offer it beside the first month, and nothing else changes', () => {
    const props = { ...base, ...offer, monthly_offer_yearly_percent: 50, monthly_offer_yearly_kind: 'trial_end' }
    for (const email of [proTrialEnding, proTrialEnded]) {
      const en = renderLiquid(email.text, props, 'en')
      expect(en).toContain('25% off your first month of Pro')
      expect(en).toMatch(/or 50% off your first year: https:\/\/antwork\.io\/pricing\?start=pro&interval=year&/)
      expect(en).not.toContain(yearlyList)
      // One button (the monthly Checkout), the yearly choice as the link beside it.
      const html = renderLiquid(email.html, props, 'en')
      expect(html).toContain('Get 25% off monthly')
      expect(html).toContain('or 50% off your first year')
      expect(renderLiquid(email.text, props, 'es')).toMatch(/o un 50% menos el primer año: https:\/\/antwork\.io\/es\/pricing\?start=pro&interval=year/)
    }
    // No founding, Black Friday or launch lead line: that stays for those offers.
    expect(renderLiquid(proTrialEnding.text, props, 'en')).not.toContain('Last call')
  })

  it("while the offers are open, their block is the email's one button and its prices win over the list prices", () => {
    for (const yearly of [null, 50]) {
      const props = { ...base, ...offer, monthly_offer_yearly_percent: yearly, accounts: 3, accounts_paused: 1 }
      const ending = renderLiquid(proTrialEnding.text, props, 'en')
      expect(ending).not.toMatch(/Keep Pro · \$/)
      // The yearly list price is only the offer block's own link, when no yearly offer is open.
      expect(ending.split(yearlyList).length - 1).toBe(yearly === null ? 1 : 0)
      expect(ending).toContain('Happy on Free? Do nothing.')
      const ended = renderLiquid(proTrialEnded.text, props, 'en')
      expect(ended).not.toContain('Continue with Pro')
      expect(ended).not.toContain('a year (save')
      expect(ended).toContain('Get 25% off monthly')
    }
    // Without them, the plain buttons are back.
    expect(renderLiquid(proTrialEnding.text, base, 'en')).toMatch(/Keep Pro · \$/)
    expect(renderLiquid(proTrialEnded.text, base, 'en')).toContain('Continue with Pro')
  })

  it('the move to Free says there is still time, with the same deadline, en and es', () => {
    const props = { ...base, ...offer }
    const en = renderLiquid(proTrialEnded.text, props, 'en')
    expect(en).toContain('Still time: 25% off your first month of Pro, $14.25 instead of $19.')
    expect(en).toContain('The offer ends on March 3 at 13:00 (Madrid time)')
    expect(en).toContain('utm_campaign=pro-trial-ended')
    expect(renderLiquid(proTrialEnded.text, props, 'es')).toContain(
      'Aún estás a tiempo: un 25% de descuento en tu primer mes de Pro, 14,25 $ en lugar de 19 $.'
    )
    expect(renderLiquid(proTrialEnded.html, props, 'en')).toContain('Get 25% off monthly')
  })

  it('without the offer on the event, neither email mentions it', () => {
    for (const email of [proTrialEnding, proTrialEnded]) {
      for (const locale of ['en', 'es'] as const) {
        const out = renderLiquid(email.text, base, locale) + renderLiquid(email.html, base, locale)
        expect(out).not.toMatch(/first month|primer mes/)
      }
    }
  })
})
