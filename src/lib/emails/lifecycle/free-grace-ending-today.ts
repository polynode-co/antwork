import { emailHero } from '../../email-layout'
import { bilingualEmail } from './shell'
import { renderGraceEmail } from './free-grace-ending'
import type { LifecycleEmail } from './types'

/**
 * Sent on `free_grace_ending_today`, on the day `freeGraceEndsAt` falls
 * (`sweepFreeGrace`): today is the last day of unlimited posts, and of the
 * founding offer. The copy is the 3-day notice's (`free-grace-ending.ts`),
 * shorter and dated today.
 */
export const freeGraceEndingToday: LifecycleEmail = {
  key: 'free-grace-ending-today',
  name: 'Billing — unlimited posts end (today)',
  // A draft workflow in PostHog, created 2026-11-19 (#3078); Iker enables it.
  target: { kind: 'hog_flow_action', id: '01a1f3a9-e77d-0000-1311-d93ce0a181ce', actionId: 'email_free_grace_ending_today' },
  sender: 'iker',
  ...bilingualEmail(
    { en: renderGraceEmail('today', 'en'), es: renderGraceEmail('today', 'es') },
    { campaign: 'free-grace-ending-today', hero: emailHero('grace-ending-today', 'A calendar page for the last day of unlimited posts') }
  ),
}
