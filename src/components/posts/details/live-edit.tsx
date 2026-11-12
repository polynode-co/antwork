'use client'

import { useState } from 'react'
import { Pencil } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import type { User } from 'firebase/auth'
import { cn } from '@/lib/utils'
import { apiResponseError, reportClientFailure } from '@/lib/client-failure'
import { PLATFORM_TEXT_LIMITS, type Platform } from '@/lib/platforms/common/text-validations'
import { weightedLength } from '@/lib/platforms/common/weighted-count'
import { flatButtonClass } from '@/components/ui/flat-button'

const textareaClass =
  'w-full min-h-[120px] resize-y px-2.5 py-2 bg-paper border-[1.5px] border-rule rounded-[4px] font-sans text-[14px] leading-[1.5] text-ink focus:outline-none focus:border-ink'

/**
 * "Edit text" on a published post, where the platform lets apps change a live
 * post (`live-edit-platforms.ts`). Saving changes the post on the platform
 * itself (`POST /api/posts/[postId]/live-edit`); the dialog's copy follows once
 * the platform said yes. Media stays as it was published.
 */
export function LiveEditPanel({
  postId,
  platform,
  platformName,
  text: published,
  user,
  onSaved,
}: {
  postId: string
  platform: string
  platformName: string
  text: string
  user: User | null
  onSaved: () => void | Promise<void>
}) {
  const t = useTranslations('posts.details.liveEdit')
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(published)
  const [saving, setSaving] = useState(false)

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setText(published)
          setOpen(true)
        }}
        className="self-start flex items-center gap-1.5 font-sans text-[12.5px] font-medium text-ink-soft hover:text-ink hover:underline underline-offset-2"
      >
        <Pencil className="w-[12px] h-[12px]" />
        {t('open', { platform: platformName })}
      </button>
    )
  }

  const limit = PLATFORM_TEXT_LIMITS[platform as Platform] as number | undefined
  const count = weightedLength(platform, text.trim())
  const over = typeof limit === 'number' && count > limit
  const unchanged = text.trim() === published.trim()
  const empty = text.trim().length === 0

  const save = async () => {
    if (!user || empty || over || unchanged || saving) return
    setSaving(true)
    try {
      const res = await fetch(`/api/posts/${postId}/live-edit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify({ text: text.trim() }),
      })
      if (!res.ok) throw await apiResponseError(res, t('failed', { platform: platformName }))
      toast.success(t('saved', { platform: platformName }))
      setOpen(false)
      await onSaved()
    } catch (error) {
      reportClientFailure(error, 'post_details.live_edit', { platform })
      toast.error(error instanceof Error && error.message ? error.message : t('failed', { platform: platformName }))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <p className="font-sans text-[12px] leading-[1.45] text-ink-soft">{t('note', { platform: platformName })}</p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        className={textareaClass}
        autoFocus
        aria-label={t('open', { platform: platformName })}
      />
      <div className="flex items-center justify-between gap-2">
        <span className={cn('font-mono text-[10.5px] tabular-nums', over ? 'text-danger' : 'text-ink-muted')}>
          {typeof limit === 'number' ? `${count}/${limit}` : count}
        </span>
        <span className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setOpen(false)}
            disabled={saving}
            className="font-sans text-[12px] font-semibold text-ink-soft hover:text-ink disabled:opacity-50"
          >
            {t('cancel')}
          </button>
          <button type="button" onClick={() => void save()} disabled={empty || over || unchanged || saving} className={flatButtonClass('primary')}>
            {saving ? t('saving') : t('save', { platform: platformName })}
          </button>
        </span>
      </div>
    </div>
  )
}
