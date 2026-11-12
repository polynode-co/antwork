'use client'

import { useTranslations } from 'next-intl'
import { useSubscriptionContext } from '@/contexts/subscription-context'

/**
 * The person's plan as its name ("Business", "Pro trial"), for the mono tag
 * beside Plan & billing in the user menu and on Settings. Null outside the
 * plans model, where there is no tier to name.
 */
export function usePlanName(): string | null {
  const t = useTranslations('plans.page.tier')
  const { subscription } = useSubscriptionContext()
  const plans = subscription?.plans
  if (!plans?.tier) return null
  if (plans.tier === 'trial') return plans.trialPlan ? t('trial', { plan: t(plans.trialPlan) }) : null
  return t(plans.tier)
}
