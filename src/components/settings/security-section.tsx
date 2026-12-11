'use client'

import { useState } from 'react'
import { ArrowUpRight, KeyRound, LogOut } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/components/auth/auth-context'
import { Link } from '@/i18n/routing'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { flatButtonClass } from '@/components/ui/flat-button'
import { useAuthedJson } from '@/components/developer/use-authed-json'
import { reportHandledError } from '@/lib/error-reporting'
import { SettingsCard, SettingsRow, SettingsSection } from './settings-ui'

/**
 * Settings · Security: "Sign out everywhere", for someone who thinks another
 * person is in their account (`POST /api/user/sign-out-everywhere`). Every
 * browser session ends, this one included, and every AI assistant has to
 * connect again.
 *
 * API keys keep working, because they run integrations nobody is watching;
 * the confirmation says so and links to where they are deleted.
 */
export function SecuritySection({ workspaceId }: { workspaceId: string }) {
  const t = useTranslations('settings.page.security')
  const { logout } = useAuth()
  const call = useAuthedJson()
  const [open, setOpen] = useState(false)
  const [working, setWorking] = useState(false)

  const signOutEverywhere = async () => {
    if (working) return
    setWorking(true)
    try {
      await call('/api/user/sign-out-everywhere', { method: 'POST' })
    } catch (error) {
      reportHandledError(error, 'ui.settings.security.sign_out_everywhere')
      toast.error(t('failed'))
      setWorking(false)
      return
    }
    toast.success(t('done'))
    try {
      // This browser's session was revoked with the rest; signing out here
      // sends the person to sign in now instead of on their next action.
      await logout()
    } catch {
      // error-reporting: log-only — `logout` reported it, and the session is
      // already revoked on the server whatever this browser still holds.
    }
  }

  return (
    <SettingsSection id="security" title={t('title')} description={t('description')}>
      <SettingsCard>
        <SettingsRow label={t('rowLabel')} hint={t('rowHint')} stack={false}>
          <button type="button" onClick={() => setOpen(true)} className={flatButtonClass('neutral', 'sm', 'shrink-0')}>
            <LogOut className="w-3.5 h-3.5" aria-hidden />
            {t('button')}
          </button>
        </SettingsRow>
      </SettingsCard>

      <AlertDialog open={open} onOpenChange={(next) => !working && setOpen(next)}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[18px]">{t('confirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('confirmBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex flex-col gap-2 px-4 py-3 bg-band border border-rule rounded-[4px]">
            <p className="font-sans text-[12.5px] leading-[18px] text-ink-soft">{t('apiKeysNote')}</p>
            <Link
              href={`/workspace/${workspaceId}/api-keys` as never}
              className="inline-flex items-center gap-1 self-start font-sans text-[12.5px] font-medium text-ink hover:underline underline-offset-2"
            >
              <KeyRound className="w-3.5 h-3.5" aria-hidden />
              {t('apiKeysLink')}
              <ArrowUpRight className="w-3 h-3 text-ink-warm" aria-hidden />
            </Link>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={working}>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={working}
              onClick={(event) => {
                // Stays open until the server answers, so a failure is seen here.
                event.preventDefault()
                void signOutEverywhere()
              }}
            >
              {working ? t('working') : t('confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  )
}
