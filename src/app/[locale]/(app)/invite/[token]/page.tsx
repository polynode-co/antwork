'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useRouter } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { reportHandledError } from '@/lib/error-reporting'

type Outcome =
  | { kind: 'joining' }
  | { kind: 'wrong_email'; email: string }
  | { kind: 'expired' }
  | { kind: 'invalid' }
  | { kind: 'owner_plan' }
  | { kind: 'error' }

/**
 * Where a workspace invitation link lands: `/invite/{token}`.
 *
 * Inside `(app)`, so `AuthGuard` sends a signed-out visitor to sign in and
 * back here. Signed in, it accepts straight away (`POST /api/invites/accept`)
 * and opens the workspace; the only things left to say are the refusals: the
 * invite is for another email, it expired, or it was revoked or used.
 *
 * Accepting twice is harmless (the same person gets the same workspace back),
 * so a double mount needs no guard.
 */
export default function InvitePage() {
  const t = useTranslations('invite')
  const { token } = useParams<{ token: string }>()
  const { user, logout } = useAuth()
  const { refreshData } = useWorkspace()
  const router = useRouter()
  const [outcome, setOutcome] = useState<Outcome>({ kind: 'joining' })

  useEffect(() => {
    if (!user || !token) return
    let cancelled = false
    void (async () => {
      try {
        const res = await fetch('/api/invites/accept', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
          body: JSON.stringify({ token }),
        })
        const body = (await res.json().catch(() => {
          // error-reporting: log-only — an unreadable answer is worded as an error below
          return {}
        })) as { workspaceId?: string; code?: string; email?: string }
        if (cancelled) return
        if (res.ok && body.workspaceId) {
          await refreshData()
          router.replace(`/workspace/${body.workspaceId}/analytics`)
          return
        }
        if (body.code === 'wrong_email' && body.email) setOutcome({ kind: 'wrong_email', email: body.email })
        else if (body.code === 'expired') setOutcome({ kind: 'expired' })
        else if (body.code === 'invalid') setOutcome({ kind: 'invalid' })
        else if (body.code === 'teammates_require_upgrade') setOutcome({ kind: 'owner_plan' })
        else {
          reportHandledError(new Error(`invite accept ${res.status}`), 'invite_page.accept_unexpected')
          setOutcome({ kind: 'error' })
        }
      } catch (error) {
        reportHandledError(error, 'invite_page.accept')
        if (!cancelled) setOutcome({ kind: 'error' })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [user, token, refreshData, router])

  if (outcome.kind === 'joining') {
    return (
      <div className="flex min-h-svh items-center justify-center bg-paper">
        <BrandedLoading message={t('joining')} />
      </div>
    )
  }

  const copy = {
    wrong_email: { title: t('wrongEmailTitle'), body: outcome.kind === 'wrong_email' ? t('wrongEmailBody', { email: outcome.email }) : '' },
    expired: { title: t('expiredTitle'), body: t('expiredBody') },
    invalid: { title: t('invalidTitle'), body: t('invalidBody') },
    owner_plan: { title: t('ownerPlanTitle'), body: t('ownerPlanBody') },
    error: { title: t('errorTitle'), body: t('errorBody') },
  }[outcome.kind]

  return (
    <div className="flex min-h-svh items-center justify-center bg-paper px-4">
      <div className="w-full max-w-[440px] flex flex-col gap-4 p-6 bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_6px_0_0_theme(colors.lift)]">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.13em] text-ink-muted">{t('title')}</span>
        <h1 className="font-ibm-plex text-[21px] font-bold leading-tight text-ink">{copy.title}</h1>
        <p className="font-sans text-[14px] leading-[21px] text-ink-soft">{copy.body}</p>
        <div className="flex flex-wrap gap-2.5">
          {outcome.kind === 'wrong_email' && (
            <button
              type="button"
              onClick={() => void logout()}
              className="px-[18px] py-[11px] bg-flame border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[13px] font-semibold text-white"
            >
              {t('signOut')}
            </button>
          )}
          <button
            type="button"
            onClick={() => router.push('/home')}
            className="px-[17px] py-[11px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[13px] font-semibold text-ink hover:bg-band transition-colors"
          >
            {t('goHome')}
          </button>
        </div>
      </div>
    </div>
  )
}
