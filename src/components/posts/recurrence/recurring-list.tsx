'use client'

import { useCallback, useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ArrowLeft, Repeat } from 'lucide-react'
import { toast } from 'sonner'
import { Link } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { PageHeader, PageShell } from '@/components/ui/app-page'
import { META_TEXT, SECTION_NOTE } from '@/components/ui/text-styles'
import { apiResponseError, reportClientFailure } from '@/lib/client-failure'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import { secondaryButtonClass } from '@/components/posts/dialogs/post-details/failure-banner'
import type { RecurrenceView } from '@/lib/posts/recurrence/store'

/**
 * Posts → "Recurring & evergreen": every repeating and evergreen post in the
 * workspace, with pause, resume and stop. Setting one up happens on the post
 * itself (`RecurrencePanel`).
 */
export function RecurringList({ workspaceId }: { workspaceId: string }) {
  const t = useTranslations('posts.recurring')
  const locale = useLocale()
  const { user } = useAuth()
  const [items, setItems] = useState<RecurrenceView[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const headers = useCallback(async () => {
    if (!user) throw new Error('Not signed in')
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` }
  }, [user])

  const load = useCallback(async () => {
    if (!user) return
    try {
      const res = await fetch(`/api/workspace/${workspaceId}/recurrences`, { headers: await headers() })
      if (!res.ok) throw await apiResponseError(res, t('loadFailed'))
      setItems(((await res.json()) as { recurrences: RecurrenceView[] }).recurrences)
    } catch (error) {
      reportClientFailure(error, 'posts.recurring_list')
      setItems([])
      toast.error(t('loadFailed'))
    }
  }, [user, workspaceId, headers, t])

  useEffect(() => {
    void load()
  }, [load])

  const act = async (item: RecurrenceView, action: 'pause' | 'resume' | 'stop') => {
    setBusy(item.id)
    try {
      const res = await fetch(`/api/recurrences/${item.id}`, {
        method: action === 'stop' ? 'DELETE' : 'PATCH',
        headers: await headers(),
        ...(action === 'stop' ? {} : { body: JSON.stringify({ status: action === 'pause' ? 'paused' : 'active' }) }),
      })
      if (!res.ok) throw await apiResponseError(res, t('actionFailed'))
      await load()
    } catch (error) {
      reportClientFailure(error, 'posts.recurring_action', { action })
      toast.error(error instanceof Error && error.message ? error.message : t('actionFailed'))
    } finally {
      setBusy(null)
    }
  }

  const date = (iso?: string) => (iso ? new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }) : '—')

  return (
    <PageShell>
      <PageHeader
        look="landing"
        eyebrow={t('eyebrow')}
        title={t('title')}
        description={t('lede')}
        actions={
          <Link
            href={`/workspace/${workspaceId}/posts`}
            className="inline-flex items-center gap-1.5 font-sans text-[13px] font-semibold text-ink-soft hover:text-ink"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {t('back')}
          </Link>
        }
      />
      {items === null ? (
        <p className={META_TEXT}>{t('loading')}</p>
      ) : items.length === 0 ? (
        <p className={SECTION_NOTE}>{t('empty')}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-rule border border-rule rounded-[6px] bg-paper">
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <Repeat className="w-4 h-4 text-ink-muted shrink-0" />
              <span className="flex-1 min-w-[200px] flex flex-col gap-0.5">
                <span className="font-sans text-[13.5px] font-semibold text-ink">
                  {item.kind === 'repeat' ? t('repeat', { rule: item.repeat?.description ?? '' }) : t('evergreen', { perWeek: item.evergreenPerWeek ?? 3 })}
                  {' · '}
                  {getPlatformDisplayName(item.platform)}
                </span>
                <span className={META_TEXT}>
                  {item.status !== 'active'
                    ? t(`status.${item.status}`)
                    : item.kind === 'repeat'
                      ? t('next', { at: date(item.nextAt) })
                      : t('lastSent', { at: date(item.lastScheduledFor) })}
                  {' · '}
                  {t('made', { count: item.made })}
                  {item.lastSkip ? ` · ${t('skipped', { reason: item.lastSkip.reason })}` : ''}
                </span>
              </span>
              <span className="flex items-center gap-2">
                {item.status === 'active' && (
                  <button type="button" disabled={busy === item.id} onClick={() => void act(item, 'pause')} className={secondaryButtonClass}>
                    {t('pause')}
                  </button>
                )}
                {item.status === 'paused' && (
                  <button type="button" disabled={busy === item.id} onClick={() => void act(item, 'resume')} className={secondaryButtonClass}>
                    {t('resume')}
                  </button>
                )}
                <button type="button" disabled={busy === item.id} onClick={() => void act(item, 'stop')} className={secondaryButtonClass}>
                  {t('stop')}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </PageShell>
  )
}
