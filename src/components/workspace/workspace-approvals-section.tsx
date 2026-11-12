'use client'

import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslations } from 'next-intl'
import { Link } from '@/i18n/routing'
import { useWorkspace } from '@/contexts/workspace-context'
import { flatButtonClass } from '@/components/ui/flat-button'
import { billingHref } from '@/lib/billing/billing-link'
import { InkSwitch, SettingsCard, SettingsRow, SettingsSection } from '@/components/settings/settings-ui'
import { ClientLinksRow } from '@/components/workspace/client-links-section'
import { DatabaseService } from '@/services/database-service'
import { reportHandledError } from '@/lib/error-reporting'
import type { WorkspaceAccessView } from '@/hooks/use-workspace-access'

/**
 * Settings · Approvals & client links (Agency, antwork.pen j7zyel).
 *
 * The switch is "Posts need approval before they go out": on, every send
 * from the app, the AI or the API waits for a person's yes
 * (`lib/posts/approval-gate.ts`). It saves the moment it flips. Client links
 * (`client-links-section.tsx`) sit under it in the same card.
 *
 * - Owner's plan without approvals: the switch shows off and disabled, and the
 *   client-links row offers the Agency card on /billing, to people who can
 *   change settings (an editor cannot buy the owner a plan).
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
  const tp = useTranslations('settings.page.approvals')
  const tLinks = useTranslations('settings.workspace.clientLinks')
  const { currentWorkspace, refreshData } = useWorkspace()
  const saved = currentWorkspace?.settings?.requireApproval === true
  // The flip shows at once; the workspace document takes over once it reloads.
  const [flipped, setFlipped] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)

  if (!currentWorkspace) return null
  const onPlan = !!access?.approvalsOn
  const on = onPlan && (flipped ?? saved)
  const canEdit = !!access?.canEditSettings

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

  const switchHint = onPlan && access && !canEdit ? `${tp('approvalHint')} ${t('readOnly')}` : tp('approvalHint')

  return (
    <SettingsSection id="approvals" title={tp('title')} tag={tp('tag')} description={tp('description')}>
      <SettingsCard>
        <SettingsRow label={t('title')} labelFor="settings-require-approval" hint={switchHint} stack={false}>
          <span className="flex items-center gap-2.5">
            <InkSwitch
              id="settings-require-approval"
              checked={on}
              onCheckedChange={(next) => void toggle(next)}
              disabled={!access || !onPlan || !canEdit || saving}
            />
            <span className="font-sans text-[13px] text-ink-soft">{on ? tp('on') : tp('off')}</span>
          </span>
        </SettingsRow>
        {access && !onPlan ? (
          <SettingsRow label={tLinks('heading')} hint={tLinks('help')} stack={false}>
            {canEdit && (
              <Link href={billingHref({ plan: 'agency', workspaceId: currentWorkspace.id }) as never} className={flatButtonClass('neutral', 'sm', 'ml-auto')}>
                {t('upsellCta')}
                <ArrowRight className="w-3.5 h-3.5" aria-hidden />
              </Link>
            )}
          </SettingsRow>
        ) : (
          access && <ClientLinksRow />
        )}
      </SettingsCard>
    </SettingsSection>
  )
}
