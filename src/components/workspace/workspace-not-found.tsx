'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Link } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { raisedButtonClass } from '@/components/ui/raised-button'

/**
 * A workspace link the signed-in account cannot open: the usual cause is a
 * link from an AI (an `editUrl`) opened while signed in to a different
 * account. Until 2026-11-02 the layout showed its loading screen forever.
 */
export function WorkspaceNotFound() {
  const t = useTranslations('workspace.notFound')
  const { user, logout } = useAuth()
  const [switching, setSwitching] = useState(false)

  const switchAccount = async () => {
    setSwitching(true)
    const returnUrl = window.location.pathname + window.location.search
    try {
      await logout()
    } catch (error) {
      // error-reporting: log-only — logout() already reported it; the login
      // page below still lets them sign in with the right account.
      console.warn('[workspace] logout before account switch failed', error)
    }
    // A full navigation, so the layout's signed-out redirect to /home cannot
    // win the race against it.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/login?returnUrl=${encodeURIComponent(returnUrl)}`)
  }

  return (
    <div className="flex min-h-[60vh] items-center justify-center px-6">
      <div className="max-w-md text-center">
        <h1 className="text-[22px] font-semibold text-ink">{t('title')}</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-ink/70">
          {user?.email ? t('bodyWithEmail', { email: user.email }) : t('body')}
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={switchAccount}
            disabled={switching}
            className={raisedButtonClass('primary', 'md')}
          >
            {t('switchAccount')}
          </button>
          <Link href="/home" className={raisedButtonClass('neutral', 'md')}>
            {t('goToMyWorkspaces')}
          </Link>
        </div>
      </div>
    </div>
  )
}
