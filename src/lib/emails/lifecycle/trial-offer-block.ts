import { emailButton } from '../../email-layout'
import { BOX, emailArrowLink, emailBox, emailButtonWith } from '../parts'
import { type Locale } from './blocks'
import { upgradeLink } from './shell'
import { YEARLY_SAVE_PERCENT, priceByPlanId } from './trial-copy'

/**
 * The trial's first month off (`billing/trial-end-offer.ts`) in the "trial
 * ends soon" and "trial ended" emails: one line with the price and the exact
 * deadline on the reader's clock, a button straight to the monthly Checkout
 * that takes the coupon, and the yearly plan beside it with its own offer
 * (or its list price), so the monthly discount never hides the yearly one.
 *
 * Reads what the trial sweep puts on the event (`trialEndOfferFacts`):
 * `monthly_offer_active`, `monthly_offer_percent`, `monthly_offer_plan_id`,
 * `monthly_offer_plan_name`, `monthly_offer_price_*`, `monthly_offer_full_*`,
 * `monthly_offer_deadline_at_*` and `monthly_offer_yearly_percent`.
 */

/** The event carries an open offer: the block shows. */
export const trialOfferOn = (P: string) => `${P}.monthly_offer_active and ${P}.monthly_offer_percent`

const COPY = (P: string) => {
  const pct = `{{ ${P}.monthly_offer_percent }}`
  const plan = `{{ ${P}.monthly_offer_plan_name }}`
  const yearlyOn = `${P}.monthly_offer_yearly_percent`
  return {
    en: {
      ending: `<strong>Upgrade before your trial ends: ${pct}% off your first month of ${plan}, {{ ${P}.monthly_offer_price_en }} instead of {{ ${P}.monthly_offer_full_en }}.</strong> The offer ends on {{ ${P}.monthly_offer_deadline_at_en }}, and the discount is applied at checkout, no code needed.`,
      ended: `<strong>Still time: ${pct}% off your first month of ${plan}, {{ ${P}.monthly_offer_price_en }} instead of {{ ${P}.monthly_offer_full_en }}.</strong> The offer ends on {{ ${P}.monthly_offer_deadline_at_en }}, and the discount is applied at checkout, no code needed.`,
      cta: `Get ${pct}% off monthly`,
      yearly:
        `{% if ${yearlyOn} %}or {{ ${yearlyOn} }}% off your first year` +
        `{% else %}or yearly at ${priceByPlanId('en', `${P}.monthly_offer_plan_id`, 'year')}/year, save ${YEARLY_SAVE_PERCENT}%{% endif %}`,
    },
    es: {
      ending: `<strong>Mejora antes de que termine tu prueba: un ${pct}% de descuento en tu primer mes de ${plan}, {{ ${P}.monthly_offer_price_es }} en lugar de {{ ${P}.monthly_offer_full_es }}.</strong> La oferta termina el {{ ${P}.monthly_offer_deadline_at_es }} y el descuento se aplica al pagar, sin código.`,
      ended: `<strong>Aún estás a tiempo: un ${pct}% de descuento en tu primer mes de ${plan}, {{ ${P}.monthly_offer_price_es }} en lugar de {{ ${P}.monthly_offer_full_es }}.</strong> La oferta termina el {{ ${P}.monthly_offer_deadline_at_es }} y el descuento se aplica al pagar, sin código.`,
      cta: `Mensual con un ${pct}% menos`,
      yearly:
        `{% if ${yearlyOn} %}o un {{ ${yearlyOn} }}% menos el primer año` +
        `{% else %}o anual a ${priceByPlanId('es', `${P}.monthly_offer_plan_id`, 'year')}/año, ahorra un ${YEARLY_SAVE_PERCENT}%{% endif %}`,
    },
  }
}

/** The block, as HTML and as plain text, wrapped in its own `{% if %}`. */
export function trialOfferBlock(
  locale: Locale,
  P: string,
  campaign: string,
  phase: 'ending' | 'ended'
): { html: string; text: string } {
  const c = COPY(P)[locale]
  const planId = `{{ ${P}.monthly_offer_plan_id }}`
  const monthly = upgradeLink(locale, { campaign, content: 'trial-offer-monthly' }, planId, 'month')
  const yearly = upgradeLink(locale, { campaign, content: 'trial-offer-yearly' }, planId, 'year')
  const line = phase === 'ending' ? c.ending : c.ended
  const on = trialOfferOn(P)
  return {
    html:
      `{% if ${on} %}` +
      emailBox(
        `<div style="margin:0 0 4px;font-size:14px;line-height:1.55;color:#1A1A1A;">${line}</div>` +
          emailButtonWith(emailButton(monthly, c.cta), emailArrowLink(yearly, c.yearly)),
        { ...BOX.peach }
      ) +
      `{% endif %}`,
    text: `{% if ${on} %}${line}\n${c.cta}: ${monthly}\n${c.yearly}: ${yearly}\n\n{% endif %}`,
  }
}
