/**
 * The line `/billing` leads with after a connect was refused at the account
 * limit (`account-limit-notice.ts`), and its copy in both locales.
 */
import en from '@/messages/en.json'
import es from '@/messages/es.json'
import { accountLimitNotice, isAccountLimitCleared } from '@/lib/billing/account-limit-notice'
import type { PlansSummary } from '@/lib/billing/plans-summary'

type Summary = Pick<PlansSummary, 'tier' | 'trialPlan' | 'accountLimit' | 'accountsUsed' | 'accountsPaused' | 'canTrial'>
const summary = (s: Partial<Summary>): Summary => ({
  tier: 'builder',
  trialPlan: null,
  accountLimit: 5,
  accountsUsed: 5,
  accountsPaused: 0,
  canTrial: false,
  ...s,
})

// The messages are plain `{placeholder}` ICU (no plurals or selects), so a
// substitution renders them exactly; next-intl's ESM build does not load in jest.
const fill = (message: string, values: Record<string, string | number>) =>
  message.replace(/\{(\w+)\}/g, (_m, key: string) => String(values[key]))

const render = (messages: typeof en, notice: NonNullable<ReturnType<typeof accountLimitNotice>>) => {
  const up = messages.plans.upgrade as unknown as Record<string, string>
  const tiers = messages.plans.page.tier as Record<string, string>
  return notice.kind === 'switch_trial'
    ? fill(up.accountUsageTrial, {
        used: notice.used,
        limit: notice.limit,
        plan: tiers[notice.plan],
        next: tiers[notice.next],
        nextLimit: notice.nextLimit,
      })
    : fill(up.accountUsage, { used: notice.used, limit: notice.limit, plan: tiers[notice.plan] })
}

describe('accountLimitNotice', () => {
  it('a paying Pro user: the usage, then upgrade or remove an account', () => {
    const notice = accountLimitNotice('builder_account_limit', summary({}))!
    expect(notice).toEqual({ kind: 'upgrade', used: 5, limit: 5, plan: 'builder' })
    expect(render(en, notice)).toBe(
      "You're using 5 of 5 accounts on Pro. Upgrade, or remove an account in Connections to make room."
    )
    expect(render(es as typeof en, notice)).toBe(
      'Estás usando 5 de 5 cuentas en Pro. Mejora tu plan o quita una cuenta en Conexiones para hacer sitio.'
    )
  })

  it('Free reads as Free in both locales, never an internal id', () => {
    const notice = accountLimitNotice('account_limit', summary({ tier: 'free', accountLimit: 2, accountsUsed: 2 }))!
    expect(render(en, notice)).toContain('2 of 2 accounts on Free.')
    expect(render(es as typeof en, notice)).toContain('2 de 2 cuentas en Free.')
  })

  it('a Pro trial: the free switch to Business comes first, with its real limit', () => {
    const notice = accountLimitNotice(
      'trial_account_limit',
      summary({ tier: 'trial', trialPlan: 'builder', canTrial: true })
    )!
    expect(notice).toEqual({ kind: 'switch_trial', used: 5, limit: 5, plan: 'builder', next: 'business', nextLimit: 10 })
    expect(render(en, notice)).toBe(
      "You're using 5 of 5 accounts on your Pro trial. Switch your trial to Business for free (10 accounts, same end date), or remove an account to make room."
    )
    expect(render(es as typeof en, notice)).toBe(
      'Estás usando 5 de 5 cuentas en tu prueba de Pro. Cambia tu prueba a Business gratis (10 cuentas, misma fecha de fin) o quita una cuenta para hacer sitio.'
    )
  })

  it('a Business trial is offered Scale', () => {
    const notice = accountLimitNotice(
      'business_account_limit',
      summary({ tier: 'trial', trialPlan: 'business', canTrial: true, accountLimit: 10, accountsUsed: 10 })
    )
    expect(notice).toMatchObject({ kind: 'switch_trial', next: 'scale', nextLimit: 30 })
  })

  it('a trial that can no longer be switched says upgrade', () => {
    const notice = accountLimitNotice('trial_account_limit', summary({ tier: 'trial', trialPlan: 'builder', canTrial: false }))
    expect(notice).toMatchObject({ kind: 'upgrade', plan: 'builder' })
  })

  it('says nothing for another reason, or without a limit', () => {
    expect(accountLimitNotice('post_limit', summary({}))).toBeNull()
    expect(accountLimitNotice(null, summary({}))).toBeNull()
    expect(accountLimitNotice('account_limit', summary({ accountLimit: null }))).toBeNull()
  })
})

describe('a limit link opened once the plan has room', () => {
  // A Pro trial hit 5, switched to Business (10), and reopened the same link at 6.
  const roomy = summary({ tier: 'trial', trialPlan: 'business', canTrial: true, accountLimit: 10, accountsUsed: 6 })

  it('says nothing about the limit', () => {
    expect(isAccountLimitCleared('trial_account_limit', roomy)).toBe(true)
    expect(accountLimitNotice('trial_account_limit', roomy)).toBeNull()
  })

  it('still speaks at the limit, or with paused accounts filling it', () => {
    expect(isAccountLimitCleared('trial_account_limit', { ...roomy, accountsUsed: 10 })).toBe(false)
    expect(isAccountLimitCleared('account_limit', summary({ accountLimit: 5, accountsUsed: 3, accountsPaused: 2 }))).toBe(false)
  })

  it('is about account limits only', () => {
    expect(isAccountLimitCleared(null, roomy)).toBe(false)
    expect(isAccountLimitCleared('account_limit', { ...roomy, accountLimit: null })).toBe(false)
  })
})

describe('the copy', () => {
  it.each([['en', en], ['es', es]] as const)('%s has no em dash', (_l, messages) => {
    const up = messages.plans.upgrade as Record<string, unknown>
    for (const key of ['accountUsage', 'accountUsageTrial', 'accountUsageTrialAction']) {
      expect(String(up[key])).not.toContain('—')
    }
    const errs = messages.socials.toasts.errors as Record<string, string>
    expect(errs.socialAccountLimitReachedUsage).not.toContain('—')
  })
})
