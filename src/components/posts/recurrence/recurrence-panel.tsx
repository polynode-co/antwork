'use client'

import { useBillingHref } from '@/hooks/use-billing-href'
import { useCallback, useEffect, useState } from 'react'
import { Leaf, Repeat } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import type { User } from 'firebase/auth'
import { ApiResponseError, apiResponseError, reportClientFailure } from '@/lib/client-failure'
import { Link } from '@/i18n/routing'
import { flatButtonClass } from '@/components/ui/flat-button'
import { DEFAULT_EVERGREEN_PER_WEEK, MAX_EVERGREEN_PER_WEEK, type RepeatUnit } from '@/lib/posts/recurrence/rule'
import type { RecurrenceView } from '@/lib/posts/recurrence/store'

const fieldClass =
  'h-8 px-2 bg-white border border-rule rounded-[6px] font-sans text-[13px] text-ink focus:outline-none focus:border-ink'
const textareaClass =
  'w-full min-h-[72px] resize-y px-3 py-2 bg-white border border-rule rounded-[6px] font-sans text-[13px] leading-[1.5] text-ink focus:outline-none focus:border-ink'

/** Skip reasons with their own sentence; anything else reads as `skip.other`. */
const SKIP_REASONS = new Set([
  'duplicate_post',
  'posting_too_close',
  'daily_cap_reached',
  'quota_exceeded',
  'no_posting_slots',
  'no_free_slot',
  'missed',
  'plan',
  'source_deleted',
])

/** Versions are separated by a line holding only `---`. */
const VERSION_SEPARATOR = /\n\s*---\s*\n/

/**
 * "Repeat" and "Evergreen" on one post (`lib/posts/recurrence/`), in the post
 * details page. A repeat makes the post again on a rhythm from its own time;
 * evergreen re-sends it into the account's empty posting slots. Each post made
 * is a normal post, with every check a scheduled one gets.
 */
export function RecurrencePanel({
  postId,
  postStatus,
  platform,
  user,
}: {
  postId: string
  postStatus: string
  platform: string
  user: User | null
}) {
  const billingLink = useBillingHref()
  const t = useTranslations('posts.details.recurrence')
  const locale = useLocale()
  const [loaded, setLoaded] = useState(false)
  const [recurrence, setRecurrence] = useState<RecurrenceView | null>(null)
  const [mode, setMode] = useState<'idle' | 'repeat' | 'evergreen'>('idle')
  const [every, setEvery] = useState(1)
  const [unit, setUnit] = useState<RepeatUnit>('week')
  const [end, setEnd] = useState<'never' | 'count' | 'until'>('never')
  const [count, setCount] = useState(4)
  const [until, setUntil] = useState('')
  const [perWeek, setPerWeek] = useState(DEFAULT_EVERGREEN_PER_WEEK)
  const [versions, setVersions] = useState('')
  const [saving, setSaving] = useState(false)
  const [upgradeHref, setUpgradeHref] = useState<string | null>(null)

  const authed = useCallback(async () => {
    if (!user) throw new Error('Not signed in')
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` }
  }, [user])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const res = await fetch(`/api/posts/${postId}/recurrence`, { headers: await authed() })
        if (!res.ok) throw await apiResponseError(res, t('loadFailed'))
        const body = (await res.json()) as { recurrence: RecurrenceView | null }
        if (!cancelled) setRecurrence(body.recurrence)
      } catch (error) {
        reportClientFailure(error, 'post_details.recurrence_load', { platform })
      } finally {
        if (!cancelled) setLoaded(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [postId, authed, platform, t])

  const canRepeat = postStatus === 'scheduled' || postStatus === 'published' || postStatus === 'pending_approval'

  const send = async (method: 'PUT' | 'DELETE', body?: Record<string, unknown>) => {
    const url = `/api/posts/${postId}/recurrence`
    setSaving(true)
    setUpgradeHref(null)
    try {
      const res = await fetch(url, { method, headers: await authed(), ...(body ? { body: JSON.stringify(body) } : {}) })
      if (!res.ok) throw await apiResponseError(res, t('saveFailed'))
      const next = (await res.json()) as { recurrence: RecurrenceView | null }
      setRecurrence(next.recurrence)
      setMode('idle')
      toast.success(next.recurrence ? t('saved') : t('stopped'))
    } catch (error) {
      reportClientFailure(error, 'post_details.recurrence_save', { platform })
      if (error instanceof ApiResponseError && error.code === 'recurring_requires_upgrade') {
        setUpgradeHref(typeof error.body?.upgradeUrl === 'string' ? error.body.upgradeUrl : billingLink({ plan: 'builder', reason: 'recurring' }))
      }
      toast.error(error instanceof Error && error.message ? error.message : t('saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  const variants = () =>
    versions
      .split(VERSION_SEPARATOR)
      .map((v) => v.trim())
      .filter(Boolean)

  const saveRepeat = () =>
    send('PUT', {
      repeat: {
        every,
        unit,
        ...(end === 'count' ? { count } : {}),
        ...(end === 'until' && until ? { until: new Date(`${until}T23:59:59`).toISOString() } : {}),
      },
      variants: variants(),
    })

  const saveEvergreen = () => send('PUT', { evergreen: true, evergreenPerWeek: perWeek, variants: variants() })

  if (!loaded) return <p className="font-sans text-[12.5px] text-ink-muted">{t('loading')}</p>

  const date = (iso?: string) =>
    iso ? new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }) : '—'

  if (recurrence) {
    const summary =
      recurrence.kind === 'repeat'
        ? t('repeatSummary', {
            every: recurrence.repeat?.every ?? 1,
            unit: recurrence.repeat?.unit ?? 'week',
            next: date(recurrence.nextAt),
            made: recurrence.made,
          })
        : t('evergreenSummary', { perWeek: recurrence.evergreenPerWeek ?? DEFAULT_EVERGREEN_PER_WEEK, made: recurrence.made })
    const changeStatus = async (status: 'active' | 'paused') => {
      setSaving(true)
      try {
        const res = await fetch(`/api/recurrences/${recurrence.id}`, {
          method: 'PATCH',
          headers: await authed(),
          body: JSON.stringify({ status }),
        })
        if (!res.ok) throw await apiResponseError(res, t('saveFailed'))
        setRecurrence(((await res.json()) as { recurrence: RecurrenceView }).recurrence)
      } catch (error) {
        reportClientFailure(error, 'post_details.recurrence_status', { platform })
        toast.error(error instanceof Error && error.message ? error.message : t('saveFailed'))
      } finally {
        setSaving(false)
      }
    }
    return (
      <div className="flex flex-col gap-1.5">
        <span className="flex items-center gap-1.5 font-sans text-[12.5px] font-semibold text-ink">
          <Repeat className="w-[13px] h-[13px]" />
          {recurrence.kind === 'repeat' ? t('repeatTitle') : t('evergreenTitle')}
          {recurrence.status !== 'active' && (
            <span className="font-mono text-[10.5px] font-normal text-ink-muted">· {t(`status.${recurrence.status}`)}</span>
          )}
        </span>
        <p className="font-sans text-[12px] leading-[1.45] text-ink-soft">{summary}</p>
        {recurrence.variants.length > 0 && (
          <p className="font-sans text-[12px] text-ink-muted">{t('versionsCount', { count: recurrence.variants.length + 1 })}</p>
        )}
        {recurrence.notice?.code === 'no_posting_slots' && (
          <p className="font-sans text-[12px] leading-[1.45] text-ink-soft">
            {t('noSlots')}{' '}
            <Link
              href={`/workspace/${recurrence.workspaceId}/connections`}
              className="font-medium text-ink underline underline-offset-2"
            >
              {t('noSlotsLink')}
            </Link>
          </p>
        )}
        {recurrence.lastSkip && recurrence.lastSkip.reason !== recurrence.notice?.code && (
          <p className="font-sans text-[12px] leading-[1.45] text-ink-muted">
            {t('lastSkip', {
              reason: SKIP_REASONS.has(recurrence.lastSkip.reason) ? t(`skip.${recurrence.lastSkip.reason}`) : t('skip.other'),
            })}
          </p>
        )}
        <span className="flex items-center gap-2 pt-0.5">
          {recurrence.status === 'active' ? (
            <button type="button" disabled={saving} onClick={() => void changeStatus('paused')} className={flatButtonClass()}>
              {t('pause')}
            </button>
          ) : recurrence.status === 'paused' ? (
            <button type="button" disabled={saving} onClick={() => void changeStatus('active')} className={flatButtonClass()}>
              {t('resume')}
            </button>
          ) : null}
          <button type="button" disabled={saving} onClick={() => void send('DELETE')} className={flatButtonClass()}>
            {t('stop')}
          </button>
        </span>
      </div>
    )
  }

  if (mode === 'idle') {
    return (
      <div className="flex flex-col gap-3">
        <p className="font-sans text-[13px] leading-[1.5] text-ink-soft">{t('intro')}</p>
        <span className="flex flex-wrap items-center gap-2">
          {canRepeat && (
            <button type="button" onClick={() => setMode('repeat')} className={flatButtonClass()}>
              <Repeat className="w-3.5 h-3.5" />
              {t('openRepeat')}
            </button>
          )}
          <button type="button" onClick={() => setMode('evergreen')} className={flatButtonClass()}>
            <Leaf className="w-3.5 h-3.5" />
            {t('openEvergreen')}
          </button>
        </span>
        {upgradeHref && (
          <Link href={upgradeHref.replace(/^https?:\/\/[^/]+/, '')} className="font-sans text-[12.5px] font-medium text-ink underline underline-offset-2">
            {t('upgrade')}
          </Link>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2.5">
      {mode === 'repeat' ? (
        <>
          <span className="flex flex-wrap items-center gap-1.5 font-sans text-[12.5px] text-ink">
            {t('every')}
            <input
              type="number"
              min={1}
              max={unit === 'day' ? 365 : 52}
              value={every}
              onChange={(e) => setEvery(Math.max(1, Number(e.target.value) || 1))}
              className={`${fieldClass} w-16`}
              aria-label={t('every')}
            />
            <select value={unit} onChange={(e) => setUnit(e.target.value as RepeatUnit)} className={fieldClass} aria-label={t('unitLabel')}>
              <option value="day">{t('unit.day', { count: every })}</option>
              <option value="week">{t('unit.week', { count: every })}</option>
            </select>
          </span>
          <span className="flex flex-wrap items-center gap-1.5 font-sans text-[12.5px] text-ink">
            {t('ends')}
            <select value={end} onChange={(e) => setEnd(e.target.value as typeof end)} className={fieldClass} aria-label={t('ends')}>
              <option value="never">{t('endNever')}</option>
              <option value="count">{t('endCount')}</option>
              <option value="until">{t('endUntil')}</option>
            </select>
            {end === 'count' && (
              <input
                type="number"
                min={1}
                max={100}
                value={count}
                onChange={(e) => setCount(Math.max(1, Number(e.target.value) || 1))}
                className={`${fieldClass} w-16`}
                aria-label={t('endCount')}
              />
            )}
            {end === 'until' && (
              <input type="date" value={until} onChange={(e) => setUntil(e.target.value)} className={fieldClass} aria-label={t('endUntil')} />
            )}
          </span>
        </>
      ) : (
        <>
          <p className="font-sans text-[12px] leading-[1.45] text-ink-soft">{t('evergreenNote')}</p>
          <span className="flex items-center gap-1.5 font-sans text-[12.5px] text-ink">
            <input
              type="number"
              min={1}
              max={MAX_EVERGREEN_PER_WEEK}
              value={perWeek}
              onChange={(e) => setPerWeek(Math.min(MAX_EVERGREEN_PER_WEEK, Math.max(1, Number(e.target.value) || 1)))}
              className={`${fieldClass} w-16`}
              aria-label={t('perWeek')}
            />
            {t('perWeek')}
          </span>
        </>
      )}
      <label className="flex flex-col gap-1 font-sans text-[12px] text-ink-soft">
        {t('versions')}
        <textarea value={versions} onChange={(e) => setVersions(e.target.value)} className={textareaClass} placeholder={t('versionsPlaceholder')} />
      </label>
      {(platform === 'x' || platform === 'threads') && (
        <p className="font-sans text-[11.5px] leading-[1.45] text-ink-muted">{t('duplicateNote')}</p>
      )}
      <span className="flex items-center justify-end gap-2">
        <button type="button" onClick={() => setMode('idle')} disabled={saving} className={flatButtonClass()}>
          {t('cancel')}
        </button>
        <button
          type="button"
          disabled={saving || (mode === 'repeat' && end === 'until' && !until)}
          onClick={() => void (mode === 'repeat' ? saveRepeat() : saveEvergreen())}
          className={flatButtonClass('primary')}
        >
          {saving ? t('saving') : t('save')}
        </button>
      </span>
    </div>
  )
}
