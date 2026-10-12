'use client'

import React, { useEffect, useState } from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { RaisedButton } from '@/components/ui/raised-button'
import { useAuth } from '@/components/auth/auth-context'
import { reportHandledError } from '@/lib/error-reporting'
import { mediaDisplayUrl } from '@/lib/media/media-display'
import {
  ALT_TEXT_MAX_LENGTH,
  ALT_TEXT_PLATFORM_LIMITS,
  altTextPlatformsOverLimit,
  type AltTextPlatform,
} from '@/lib/media/alt-text'

const PLATFORM_NAMES: Record<AltTextPlatform, string> = {
  x: 'X',
  instagram: 'Instagram',
  pinterest: 'Pinterest',
  linkedin: 'LinkedIn',
  facebook: 'Facebook',
}

export interface AltTextTarget {
  url: string
  /** The library doc, when the caller has it. Otherwise it is found by URL. */
  mediaId?: string
  /** Known current value. Undefined makes the dialog read it on open. */
  altText?: string | null
}

interface AltTextDialogProps {
  workspaceId: string
  target: AltTextTarget | null
  onOpenChange: (open: boolean) => void
  onSaved?: (target: AltTextTarget, altText: string | null) => void
}

/**
 * Edit one image's alt text, from the media library or from compose.
 *
 * It saves to the image's library doc, so the description follows the image
 * into every post that attaches it. Over-limit platforms are named while you
 * type: the publisher refuses rather than truncates, and this is the same rule.
 */
export function AltTextDialog({ workspaceId, target, onOpenChange, onSaved }: AltTextDialogProps) {
  const t = useTranslations('altText')
  return (
    <Dialog open={target !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        {/* Keyed so each image starts from its own state, not the last one's. */}
        {target && (
          <AltTextEditor
            key={target.url}
            workspaceId={workspaceId}
            target={target}
            onOpenChange={onOpenChange}
            onSaved={onSaved}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function AltTextEditor({
  workspaceId,
  target,
  onOpenChange,
  onSaved,
}: AltTextDialogProps & { target: AltTextTarget }) {
  const t = useTranslations('altText')
  const { user } = useAuth()
  const [value, setValue] = useState(target.altText ?? '')
  // Undefined means the caller does not know it, so it is read on mount.
  const [loading, setLoading] = useState(target.altText === undefined)
  const [saving, setSaving] = useState(false)
  const [notInLibrary, setNotInLibrary] = useState(false)

  useEffect(() => {
    if (target.altText !== undefined || !user) return
    let cancelled = false
    void (async () => {
      try {
        const token = await user.getIdToken()
        const res = await fetch(
          `/api/workspace/${workspaceId}/media?url=${encodeURIComponent(target.url)}`,
          { headers: { Authorization: `Bearer ${token}` } }
        )
        if (cancelled) return
        if (res.status === 404) {
          setNotInLibrary(true)
          return
        }
        if (!res.ok) throw new Error(`alt text read failed (${res.status})`)
        const { media } = (await res.json()) as { media?: { altText?: string | null } }
        if (!cancelled) setValue(media?.altText ?? '')
      } catch (error) {
        reportHandledError(error, 'alt_text_dialog.load')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [target, user, workspaceId])

  const overLimit = altTextPlatformsOverLimit(value)

  const save = async () => {
    if (!user) return
    setSaving(true)
    try {
      const token = await user.getIdToken()
      const res = await fetch(`/api/workspace/${workspaceId}/media`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(
          target.mediaId
            ? { mediaId: target.mediaId, altText: value }
            : { url: target.url, altText: value }
        ),
      })
      if (res.status === 404) {
        setNotInLibrary(true)
        return
      }
      if (!res.ok) throw new Error(`alt text save failed (${res.status})`)
      const { altText } = (await res.json()) as { altText: string | null }
      onSaved?.(target, altText)
      toast.success(t('saved'))
      onOpenChange(false)
    } catch (error) {
      reportHandledError(error, 'alt_text_dialog.save')
      toast.error(t('saveError'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="flex flex-col gap-3">
        <div className="relative h-40 w-full overflow-hidden rounded-[4px] border border-rule bg-band">
          <Image
            src={mediaDisplayUrl(target.url)}
            alt={value || t('previewAlt')}
            fill
            sizes="520px"
            className="object-contain"
            unoptimized
          />
        </div>

        {notInLibrary ? (
          <p className="font-sans text-[13px] text-danger">{t('notInLibrary')}</p>
        ) : (
          <>
            <label htmlFor="alt-text-input" className="sr-only">
              {t('title')}
            </label>
            <textarea
              id="alt-text-input"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              maxLength={ALT_TEXT_MAX_LENGTH}
              disabled={loading}
              placeholder={loading ? t('loading') : t('placeholder')}
              rows={4}
              className="w-full rounded-[4px] border border-rule bg-paper px-3 py-2 font-sans text-[13px] text-ink placeholder:text-ink-muted focus:border-ink focus:outline-none"
            />
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col gap-1">
                {overLimit.map((platform) => (
                  <p key={platform} className="font-sans text-[12px] text-danger">
                    {t('overLimit', {
                      platform: PLATFORM_NAMES[platform],
                      limit: ALT_TEXT_PLATFORM_LIMITS[platform],
                    })}
                  </p>
                ))}
              </div>
              <span className="shrink-0 font-mono text-[10px] tabular-nums text-ink-muted">
                {t('counter', { count: value.trim().length, max: ALT_TEXT_MAX_LENGTH })}
              </span>
            </div>
          </>
        )}
      </div>

      <DialogFooter>
        <RaisedButton onClick={() => onOpenChange(false)} className="px-[13px] py-2 text-[13px] font-semibold rounded-[4px]">
          {t('cancel')}
        </RaisedButton>
        <RaisedButton
          variant="primary"
          onClick={save}
          disabled={saving || loading || notInLibrary}
          className="px-[13px] py-2 text-[13px] font-semibold rounded-[4px]"
        >
          {saving ? t('saving') : t('save')}
        </RaisedButton>
      </DialogFooter>
    </>
  )
}
