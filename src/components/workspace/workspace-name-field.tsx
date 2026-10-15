'use client'

import React, { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { Check, Pencil } from 'lucide-react'
import { DatabaseService } from '@/services/database-service'
import { useWorkspace } from '@/contexts/workspace-context'
import { reportClientFailure } from '@/lib/client-failure'
import { trackEvent } from '@/lib/analytics'
import { EVENTS } from '@/lib/events'
import { WORKSPACE_NAME_MAX_LENGTH } from '@/lib/workspace-name-limit'

const EYEBROW = 'font-mono text-[10px] font-semibold uppercase tracking-[0.14em]'

/**
 * The workspace's name, editable in place, on the step's connected screen.
 *
 * A workspace is named after its first account automatically (#1720), so it
 * reads `_example_brand` rather than "My brand". That is what the AI calls
 * the brand, and the handle is close but not the name. This lets the user fix
 * it in one click, at the moment they are looking at the account, without a
 * separate onboarding step AI-first signups may never see.
 *
 * Refreshes the workspace list on mount: the connect callback renamed the
 * workspace on the server a moment ago, and the context may still hold the
 * placeholder it loaded before.
 */
export function WorkspaceNameField({ client }: { client: string }) {
  const t = useTranslations('firstAccount.connected.workspace')
  const { currentWorkspace, refreshData } = useWorkspace()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void refreshData()
    // Once per mount: only the callback's rename can have changed it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (editing) inputRef.current?.select()
  }, [editing])

  if (!currentWorkspace) return null
  const name = currentWorkspace.name

  const start = () => {
    setDraft(name)
    setEditing(true)
  }

  const save = async () => {
    const next = draft.trim().slice(0, WORKSPACE_NAME_MAX_LENGTH)
    if (!next || next === name) {
      setEditing(false)
      return
    }
    setSaving(true)
    try {
      await DatabaseService.updateWorkspace(currentWorkspace.id, { name: next })
      await refreshData()
      trackEvent(EVENTS.WORKSPACE_RENAMED, { surface: 'first_account_connected', client_name: client })
      toast.success(t('saved'))
      setEditing(false)
    } catch (error) {
      reportClientFailure(error, 'workspace_name_field.save')
      toast.error(t('failed'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="w-full flex flex-col gap-1.5 px-4 py-3 bg-paper border border-rule-strong rounded-[4px]">
      <p className={`${EYEBROW} text-[#8C857D]`}>{t('label')}</p>
      {editing ? (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <input
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setEditing(false)
            }}
            maxLength={WORKSPACE_NAME_MAX_LENGTH}
            placeholder={t('placeholder')}
            aria-label={t('label')}
            disabled={saving}
            className="flex-1 min-w-0 h-8 px-2.5 bg-paper border border-ink rounded-[3px] text-[14px] text-ink focus:outline-none focus:ring-1 focus:ring-flame"
          />
          <button
            type="submit"
            disabled={saving || !draft.trim()}
            className="flex items-center gap-1 h-8 px-3 bg-ink text-paper rounded-[3px] text-[12.5px] font-semibold disabled:opacity-50"
          >
            <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
            {t('save')}
          </button>
          <button
            type="button"
            onClick={() => setEditing(false)}
            disabled={saving}
            className="h-8 px-2 text-[12.5px] font-semibold text-ink-muted hover:text-ink"
          >
            {t('cancel')}
          </button>
        </form>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <p className="text-[14.5px] font-semibold text-ink truncate">{name}</p>
          <button
            type="button"
            onClick={start}
            className="flex items-center gap-1.5 text-[12.5px] font-semibold text-flame hover:text-ink transition-colors shrink-0"
          >
            <Pencil className="w-3.5 h-3.5" />
            {t('edit')}
          </button>
        </div>
      )}
      <p className="text-[12px] text-ink-muted">{t('hint', { client })}</p>
    </div>
  )
}
