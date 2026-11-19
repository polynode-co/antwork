'use client'

import { useEffect, useState } from 'react'
import { Check, CircleCheck, CircleDashed, TriangleAlert, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { User } from 'firebase/auth'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import type { DraftAssessment } from '@/lib/posts/post-readiness'
import type { PublishVerdict } from '@/lib/posts/publish-verdict'
import { cn } from '@/lib/utils'
import { reportClientFailure } from '@/lib/client-failure'
import { weightedLength } from '@/lib/platforms/common/weighted-count'
import { PLATFORM_TEXT_LIMITS, type Platform } from '@/lib/platforms/common/text-validations'
import { accountLabel } from '@/lib/platforms/display-handle'
import { publishVerdictView } from '@/components/workspace/compose/publish-verdict-view'
import { readinessRows, type ReadinessRow } from './readiness'

interface Answer {
  readiness: DraftAssessment | null
  publish: PublishVerdict | null
}

/**
 * "Ready to go out", Pencil `OPCda`: the checks the send runs, asked now.
 *
 * The answer is the composer's own (`POST /api/posts/check`, `composerAnswers`:
 * `assessPost` in its draft phase plus `publishVerdict`), sent the stored post,
 * so this list and the refusal at send time are the same engine. Nothing is
 * written. Until it answers, or if it cannot, the rows the browser can judge
 * alone (account, caption, first comment) still show.
 */
export function ReadinessChecklist({
  post,
  platform,
  platformName,
  account,
  firstComment,
  user,
  workspaceId,
}: {
  post: ScheduledPost
  platform: string
  platformName: string
  account: SocialAccount | null
  firstComment: string | undefined
  user: User | null
  workspaceId: string
}) {
  const t = useTranslations('posts.details.page.readiness')
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [checked, setChecked] = useState(false)

  const text = post.content.text || ''
  const mediaKey = (post.content.mediaUrls || []).join('|')
  useEffect(() => {
    if (!user || !post.accountId) return
    let cancelled = false
    ;(async () => {
      try {
        const token = await user.getIdToken()
        const res = await fetch('/api/posts/check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            workspaceId,
            drafts: [
              {
                content: { ...post.content, text, mediaUrls: post.content.mediaUrls || [] },
                accountId: post.accountId,
                scheduledFor: new Date(post.scheduledFor).toISOString(),
                ...(post.platformMetadata ? { platformMetadata: post.platformMetadata } : {}),
              },
            ],
          }),
        })
        if (!res.ok) return
        const body = (await res.json()) as { results?: Array<Answer & { accountId: string }> }
        const mine = body.results?.find((r) => r.accountId === post.accountId)
        if (!cancelled && mine) setAnswer({ readiness: mine.readiness, publish: mine.publish })
      } catch (error) {
        // The rows the browser can judge still show; only the server's half is missing.
        reportClientFailure(error, 'post_details.readiness')
      } finally {
        if (!cancelled) setChecked(true)
      }
    })()
    return () => {
      cancelled = true
    }
    // The stored post's content is what is checked; re-ask when it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, workspaceId, post.id, post.accountId, text, mediaKey, post.updatedAt])

  const limit = PLATFORM_TEXT_LIMITS[platform as Platform] as number | undefined
  const rows = readinessRows({
    platform,
    account,
    mediaUrls: post.content.mediaUrls || [],
    chars: answer?.readiness?.chars ?? { characterCount: weightedLength(platform, text), characterLimit: limit },
    firstComment,
    readiness: answer?.readiness ?? null,
    verdict: answer ? publishVerdictView(answer.publish) : null,
    blockers: answer?.publish?.blockers.map((b) => b.code) ?? [],
  })
  const ready = rows.every((r) => r.ok !== false)

  const detail = (row: ReadinessRow) => {
    switch (row.key) {
      case 'account': {
        const handle = (account ? accountLabel(account) : null) || platformName
        return row.ok ? t('accountOk', { handle }) : t('accountBad', { handle })
      }
      case 'media':
        return row.ok === false
          ? row.count === 0 ? t('mediaMissing', { platform: platformName }) : t('mediaRefused', { platform: platformName })
          : row.count === 0 ? t('mediaNone')
          : row.ok ? t('mediaOk', { kind: row.kind ?? 'files', count: row.count ?? 0, platform: platformName })
          : t('mediaCount', { kind: row.kind ?? 'files', count: row.count ?? 0 })
      case 'caption':
        return row.limit
          ? row.ok ? t('captionOk', { count: row.count ?? 0, limit: row.limit }) : t('captionOver', { count: row.count ?? 0, limit: row.limit })
          : t('captionCount', { count: row.count ?? 0 })
      case 'firstComment':
        return t('firstCommentOk')
      case 'other':
        return t('otherBad')
    }
  }

  return (
    <div className="flex flex-col border-t border-rule">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-5 py-2.5 bg-band border-b border-rule">
        <span className="flex items-center gap-2 font-sans text-[13px] font-semibold text-ink">
          {ready ? <CircleCheck className="w-4 h-4 text-ok" /> : <TriangleAlert className="w-4 h-4 text-danger" />}
          {ready ? t('ready') : t('notReady')}
        </span>
        <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-ink-muted">
          {checked && answer ? t('checkedAgain') : t('checking')}
        </span>
      </div>
      <ul className="flex flex-col">
        {rows.map((row) => (
          <li key={row.key} className="flex items-start gap-2.5 px-5 py-2.5 border-b border-rule last:border-b-0">
            {row.ok === true ? (
              <Check className="w-3.5 h-3.5 mt-0.5 shrink-0 text-ok" />
            ) : row.ok === false ? (
              <X className="w-3.5 h-3.5 mt-0.5 shrink-0 text-danger" />
            ) : (
              <CircleDashed className="w-3.5 h-3.5 mt-0.5 shrink-0 text-ink-muted" />
            )}
            <span className="flex-1 min-w-0 flex flex-col gap-0.5">
              <span className="font-sans text-[12.5px] font-medium text-ink">{t(`label.${row.key}`)}</span>
              <span className={cn('font-sans text-[12px] leading-[1.4] text-ink-soft', row.ok === false && 'text-danger')}>
                {detail(row)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
