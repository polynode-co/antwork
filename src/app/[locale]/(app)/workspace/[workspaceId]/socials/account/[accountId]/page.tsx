'use client'

import { useState, useEffect, useCallback } from 'react'
import { useParams } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { SocialAccountDetail } from '@/components/socials/social-account-detail'
import { Button } from '@/components/ui/button'
import { ArrowLeft } from 'lucide-react'
import Link from 'next/link'
import { toast } from 'sonner'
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
  const [isResyncing, setIsResyncing] = useState(false)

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
        if (res.status === 404) {
          setError('notFound')
        } else {
          setError('loadFailed')
        }
        return
      }

      const json = await res.json()
      setData(json)
    } catch {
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

  const handleResyncVoice = async () => {
    if (!user) return
    try {
      setIsResyncing(true)
      const token = await user.getIdToken()
      const res = await fetch(`/api/workspace/${workspaceId}/voice-profile/${accountId}`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` },
      })

      if (!res.ok) {
        throw new Error('Failed to resync')
      }

      toast.success(t('resyncSuccess'))

      // Refetch after a short delay to show updated status
      setTimeout(() => fetchAccount(), 2000)
    } catch {
      toast.error(t('resyncError'))
    } finally {
      setIsResyncing(false)
    }
  }

  if (workspaceLoading || loading) {
    return (
      <div className="flex items-center justify-center h-full w-full">
        <BrandedLoading />
      </div>
    )
  }

  if (error || !data) {
    return (
      <div className="flex flex-col items-center justify-center h-full w-full gap-4">
        <p className="text-gray-500 dark:text-palette-cream/50">
          {t(`error.${error || 'loadFailed'}`)}
        </p>
        <Link href={`/${locale}/workspace/${workspaceId}/socials`}>
          <Button variant="outline" className="gap-2">
            <ArrowLeft className="w-4 h-4" />
            {t('error.goBack')}
          </Button>
        </Link>
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-auto bg-white dark:bg-background">
      <div className="w-full py-6 md:py-8 px-4 md:px-6">
        <SocialAccountDetail
          account={data.account}
          posts={data.posts}
          stats={data.stats}
          workspaceId={workspaceId}
          locale={locale}
          onResyncVoice={handleResyncVoice}
          isResyncing={isResyncing}
        />
      </div>
    </div>
  )
}
