'use client'

import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslations } from 'next-intl'
import { Link } from '@/i18n/routing'
import { useWorkspace } from '@/contexts/workspace-context'
import { Switch } from '@/components/ui/switch'
import { DatabaseService } from '@/services/database-service'
import { reportHandledError } from '@/lib/error-reporting'
import type { WorkspaceAccessView } from '@/hooks/use-workspace-access'

/**
 * The approvals switch (Agency): "Posts need approval before they go out".
 * On, every send from the app, the AI or the API waits for a person's yes
 * (`lib/posts/approval-gate.ts`). The [APPROVALS] block of the "Team &
 * clients" frame in Pencil (ZSedL).
 *
 * Saved the moment it flips, apart from the identity form's Save: it is a
 * switch, and the form's dirty state is about the fields above it.
 *
 * - Owner's plan without approvals: one line saying it is part of Agency,
 *   linking to that card on /billing.
 * - Owners and admins flip it; editors see it, disabled, and why.
 */
export function WorkspaceApprovalsSection({
  access,
  onChanged,
}: {
  access: WorkspaceAccessView | null
  onChanged: () => void
}) {
  const t = useTranslations('settings.workspace.approvals')
  const { currentWorkspace, refreshData } = useWorkspace()
  const saved = currentWorkspace?.settings?.requireApproval === true
  // The flip shows at once; the workspace document takes over once it reloads.
  const [flipped, setFlipped] = useState<boolean | null>(null)
  const on = flipped ?? saved
  const [saving, setSaving] = useState(false)

  // Until the role and plan are known nothing is offered, rather than a
  // switch that may turn out to be an upsell.
  if (!access || !currentWorkspace) return null

  if (!access.approvalsOn) {
    // Only someone who can change settings can act on the upsell, and an
    // editor cannot buy the owner a plan.
    if (!access.canEditSettings) return null
    return (
      <div className="flex flex-col gap-2">
        <SectionLabel>{t('label')}</SectionLabel>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-sans text-[13px] text-ink-soft">
          {t('upsell')}
          <Link
            href="/billing?plan=agency&reason=approvals"
            className="inline-flex items-center gap-1 font-semibold text-flame hover:underline underline-offset-2"
          >
            {t('upsellCta')}
            <ArrowRight className="w-3 h-3" />
          </Link>
        </p>
      </div>
    )
  }

  const toggle = async (next: boolean) => {
    setFlipped(next)
    setSaving(true)
    try {
      await DatabaseService.updateWorkspace(currentWorkspace.id, { requireApproval: next })
      await refreshData()
      onChanged()
      toast.success(next ? t('turnedOn') : t('turnedOff'))
    } catch (error) {
      // The plan and the role are product refusals, answered in words; anything
      // else is ours to look at.
      const code = DatabaseService.workspaceErrorCode(error)
      if (code === 'approvals_not_on_plan') toast.error(t('notOnPlan'))
      else if (code === 'permission-denied') toast.error(t('readOnly'))
      else {
        reportHandledError(error, 'workspace_approvals.toggle')
        toast.error(t('saveError'))
      }
    } finally {
      setFlipped(null)
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-2.5">
      <SectionLabel>{t('label')}</SectionLabel>
      <div className="flex items-start justify-between gap-5">
        <label htmlFor="ws-modal-require-approval" className="flex-1 min-w-0 flex flex-col gap-1 cursor-pointer">
          <span className="font-sans text-[14px] font-semibold text-ink">{t('title')}</span>
          <span className="font-sans text-[12.5px] leading-[18px] text-ink-muted">
            {access.canEditSettings ? t('help') : `${t('help')} ${t('readOnly')}`}
          </span>
        </label>
        <Switch
          id="ws-modal-require-approval"
          checked={on}
          onCheckedChange={toggle}
          disabled={saving || !access.canEditSettings}
          className="mt-0.5"
        />
      </div>
    </div>
  )
}

/** "[APPROVALS]": the mono bracketed label the design heads each block with. */
function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.13em] text-[#8C857D]">
      [{children}]
    </span>
  )
}
