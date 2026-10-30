'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { useAuth } from '@/components/auth/auth-context'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  NOTIFICATION_SETTINGS,
  notificationPanelState,
  type NotificationPanelState,
  type NotificationSetting,
} from '@/lib/notification-settings'

const ENDPOINT = '/api/user/notification-preferences'

const ROW_KEY: Record<NotificationSetting, 'marketing' | 'publishFailed' | 'connectionExpiring' | 'approvalDecided'> = {
  marketing: 'marketing',
  publish_failed: 'publishFailed',
  connection_expiring: 'connectionExpiring',
  approval_decided: 'approvalDecided',
}

/**
 * Settings → Notifications: the email switches, all default on.
 *
 * Each switch writes through on change rather than waiting for the dialog's
 * Save. These live in PostHog, not on the profile the footer saves, and an
 * unsubscribe that only happens if you also press Save is a trap.
 */
export function NotificationsPanel() {
  const { user } = useAuth()
  const t = useTranslations('settings.notifications')
  const [state, setState] = useState<NotificationPanelState | null>(null)
  const [pending, setPending] = useState<NotificationSetting | null>(null)

  useEffect(() => {
    if (!user) return
    let cancelled = false
    ;(async () => {
      try {
        const token = await user.getIdToken()
        const res = await fetch(ENDPOINT, { headers: { Authorization: `Bearer ${token}` } })
        const body = await res.json().catch(() => {
          // error-reporting: log-only — an unreadable body maps to the
          // disabled, all-on state below.
          return null
        })
        if (!cancelled) setState(notificationPanelState(res.status, body))
      } catch {
        // error-reporting: log-only — the panel shows every switch on and
        // disabled with a note, which is the safe way to fail.
        if (!cancelled) setState(notificationPanelState(0, null))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [user])

  const toggle = async (setting: NotificationSetting, enabled: boolean) => {
    if (!user || state?.status !== 'ready') return
    const previous = state.values[setting]
    setState({ ...state, values: { ...state.values, [setting]: enabled } })
    setPending(setting)
    try {
      const token = await user.getIdToken()
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ setting, enabled }),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
    } catch {
      // error-reporting: log-only — the route already reported anything that
      // was ours; here the user just needs the switch back where it was.
      setState((s) => (s ? { ...s, values: { ...s.values, [setting]: previous } } : s))
      toast.error(t('saveError'))
    } finally {
      setPending(null)
    }
  }

  const values = state?.values ?? DEFAULT_NOTIFICATION_PREFERENCES
  const disabled = state?.status !== 'ready'

  return (
    <div className="flex flex-col gap-4 max-w-[568px]">
      <p className="font-sans text-[13px] leading-[1.6] text-ink-soft">{t('intro')}</p>
      <div className="flex flex-col divide-y divide-rule border border-rule rounded-[4px] bg-paper">
        {NOTIFICATION_SETTINGS.map((setting) => (
          <label
            key={setting}
            className={cn(
              'flex items-start gap-3 px-4 py-3.5',
              disabled ? 'cursor-not-allowed' : 'cursor-pointer'
            )}
          >
            <span className="flex-1 min-w-0 flex flex-col gap-[3px]">
              <span className="font-sans text-[13px] font-semibold text-ink">
                {t(`${ROW_KEY[setting]}.label`)}
              </span>
              <span className="font-sans text-[11.5px] leading-[17px] text-ink-muted">
                {t(`${ROW_KEY[setting]}.hint`)}
              </span>
            </span>
            <Switch
              checked={values[setting]}
              disabled={disabled || pending === setting}
              onCheckedChange={(next) => toggle(setting, next)}
              aria-label={t(`${ROW_KEY[setting]}.label`)}
              className="mt-px"
            />
          </label>
        ))}
      </div>
      {state === null && (
        <p className="font-sans text-[11.5px] leading-[17px] text-ink-muted">{t('loading')}</p>
      )}
      {state?.status === 'unavailable' && (
        <p className="font-sans text-[11.5px] leading-[17px] text-ink-muted">
          {state.note === 'unconfigured' ? t('unavailable') : t('loadError')}
        </p>
      )}
    </div>
  )
}
