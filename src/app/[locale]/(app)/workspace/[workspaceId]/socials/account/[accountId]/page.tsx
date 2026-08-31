'use client'

import { useState, useEffect, useCallback } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { Share2 } from 'lucide-react'
import { reportHandledError } from '@/lib/error-reporting'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { PageShell } from '@/components/ui/app-page'
import { AppEmptyState } from '@/components/ui/app-surface'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { SocialAccountDetail } from '@/components/socials/social-account-detail'
import type { SocialAccount, ScheduledPost } from '@/types/database'

interface AccountStats {
  total: number
  published: number
  scheduled: number
  draft: number
  failed: number
}

interface AccountData {
  account: SocialAccount
  posts: ScheduledPost[]
  stats: AccountStats
}

const toDate = (value: unknown): Date | undefined => {
  if (!value) return undefined
  const d = new Date(value as string)
  return Number.isNaN(d.getTime()) ? undefined : d
}

/**
 * JSON has no Date, so every timestamp arrives as an ISO string. Everywhere
 * else in the app a `ScheduledPost` carries real Dates — the workspace context
 * revives them off the Firestore snapshot — and the preview modal and the
 * status helpers are written against that. Reviving here keeps this page on the
 * same shape rather than on a lookalike whose dates compare as strings.
 */
const revive = (data: AccountData): AccountData => ({
  ...data,
  account: {
    ...data.account,
    connectedAt: toDate(data.account.connectedAt),
    lastSyncAt: toDate(data.account.lastSyncAt),
    expiresAt: toDate(data.account.expiresAt),
  } as SocialAccount,
  posts: data.posts.map(
    (post) =>
      ({
        ...post,
        scheduledFor: toDate(post.scheduledFor),
        createdAt: toDate(post.createdAt),
        updatedAt: toDate(post.updatedAt),
        publishedAt: toDate(post.publishedAt),
      }) as ScheduledPost,
  ),
})

export default function SocialAccountDetailPage() {
  const params = useParams()
  const workspaceId = params.workspaceId as string
  const accountId = params.accountId as string
  const locale = useLocale()
  const { loading: workspaceLoading } = useWorkspace()
  const { user } = useAuth()
  const t = useTranslations('socials.accountDetail')

  const [data, setData] = useState<AccountData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchAccount = useCallback(async () => {
    if (!user) return
    try {
      setLoading(true)
      setError(null)
      const token = await user.getIdToken()
      const res = await fetch(`/api/socials/${accountId}?workspaceId=${workspaceId}`, {
        headers: { 'Authorization': `Bearer ${token}` },
      })

      if (!res.ok) {
        setError(res.status === 404 ? 'notFound' : 'loadFailed')
        return
      }

      setData(revive((await res.json()) as AccountData))
    } catch (error) {
      reportHandledError(error, 'social_account_page.load')
      setError('loadFailed')
    } finally {
      setLoading(false)
    }
  }, [accountId, workspaceId, user])

  useEffect(() => {
    if (workspaceId && accountId && user) {
      fetchAccount()
    }
  }, [workspaceId, accountId, user, fetchAccount])

  if (workspaceLoading || loading) {
    return (
      <PageShell>
        <BrandedLoading variant="inline" />
      </PageShell>
    )
  }

  if (error || !data) {
    return (
      <PageShell>
        <AppEmptyState
          icon={Share2}
          title={t(`error.${error || 'loadFailed'}`)}
          action={
            <Link
              href={`/${locale}/workspace/${workspaceId}/connections`}
              className={raisedButtonClass('neutral', 'sm')}
            >
              {t('error.goBack')}
            </Link>
          }
        />
      </PageShell>
    )
  }

  return (
    <PageShell>
      <SocialAccountDetail
        account={data.account}
        posts={data.posts}
        stats={data.stats}
        workspaceId={workspaceId}
        locale={locale}
      />
    </PageShell>
  )
}
