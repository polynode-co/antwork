'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Image from 'next/image'
import { ArrowUpRight, Cookie, Lock, Mail, RotateCw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useLocale, useTranslations } from 'next-intl'
import { useAuth } from '@/components/auth/auth-context'
import { Link, usePathname, useRouter } from '@/i18n/routing'
import { localeConfig, locales } from '@/i18n/config'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { flatButtonClass } from '@/components/ui/flat-button'
import { reportHandledError } from '@/lib/error-reporting'
import { reopenCookieSettings } from '@/lib/cookie-consent'
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  notificationPanelState,
  type NotificationPanelState,
  type NotificationSetting,
} from '@/lib/notification-settings'
import {
  DELETION_REASONS,
  DELETION_REASON_OTHER_MAX,
  type DeletionReason,
} from '@/lib/account-deletion-reasons'
import { cn, getInitials } from '@/lib/utils'
import {
  InitialsDisc,
  InkSwitch,
  SettingsCard,
  SettingsFooter,
  SettingsRow,
  SettingsSection,
  fieldInputClass,
} from './settings-ui'

/**
 * Settings · [YOU] (antwork.pen cEn6N): what follows the person into every
 * workspace. Profile, language, email notifications, privacy and deleting the
 * account, stacked on one page in that order.
 */

/** Whether the person signs in with Google, which is where their photo comes from. */
export function useSignsInWithGoogle(): boolean {
  const { user } = useAuth()
  return !!user?.providerData?.some((p) => p.providerId === 'google.com')
}

// ── Profile ──────────────────────────────────────────────────────────────────

interface ProfileForm {
  displayName: string
  role: string
  company: string
}

export function ProfileSection() {
  const t = useTranslations('settings.page.profile')
  const { user, userProfile, updateUserProfile } = useAuth()
  const google = useSignsInWithGoogle()

  const saved = useMemo<ProfileForm>(
    () => ({
      displayName: userProfile?.displayName || user?.displayName || '',
      role: userProfile?.role || '',
      company: userProfile?.company || '',
    }),
    [userProfile?.displayName, userProfile?.role, userProfile?.company, user?.displayName],
  )
  // The edit is kept apart from the saved profile; null means "nothing typed".
  const [draft, setDraft] = useState<ProfileForm | null>(null)
  const form = draft ?? saved
  const [saving, setSaving] = useState(false)

  const dirty =
    form.displayName !== saved.displayName || form.role !== saved.role || form.company !== saved.company

  const setField = (field: keyof ProfileForm, value: string) => setDraft({ ...form, [field]: value })

  const save = async () => {
    if (!dirty || saving) return
    setSaving(true)
    try {
      await updateUserProfile(form)
      setDraft(null)
      toast.success(t('saveSuccess'))
    } catch (error) {
      reportHandledError(error, 'settings_page.profile_save')
      toast.error(t('saveError'))
    } finally {
      setSaving(false)
    }
  }

  const email = user?.email || ''
  const photo = userProfile?.photoURL || user?.photoURL || ''

  return (
    <SettingsSection id="profile" title={t('title')} description={t('description')}>
      <SettingsCard>
        {/* No upload: `photoURL` comes from the provider the person signs in
            with, and nothing in the app stores a picture. The row says where
            to change it instead of offering a picker that does nothing. */}
        <SettingsRow label={t('pictureLabel')} hint={google ? t('pictureHintGoogle') : t('pictureHint')}>
          <div className="flex items-center gap-3">
            {photo ? (
              <Image src={photo} alt="" width={36} height={36} unoptimized className="w-9 h-9 rounded-full object-cover shrink-0" />
            ) : (
              <InitialsDisc initials={getInitials(form.displayName || email)} className="w-9 h-9 text-[11px]" />
            )}
            {google && (
              <a
                href="https://myaccount.google.com/personal-info"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-sans text-[13px] text-ink hover:underline underline-offset-2"
              >
                {t('pictureGoogleLink')}
                <ArrowUpRight className="w-3.5 h-3.5 text-ink-warm" aria-hidden />
              </a>
            )}
          </div>
        </SettingsRow>
        <SettingsRow label={t('displayName')} labelFor="settings-display-name" hint={t('displayNameHint')}>
          <input
            id="settings-display-name"
            value={form.displayName}
            onChange={(e) => setField('displayName', e.target.value)}
            placeholder={t('displayNamePlaceholder')}
            className={cn(fieldInputClass, 'md:max-w-[320px]')}
          />
        </SettingsRow>
        <SettingsRow label={t('email')} hint={t('emailHint')}>
          <div className="w-full md:max-w-[320px] h-[34px] flex items-center gap-2 px-3 bg-band border border-rule rounded-[6px]">
            <Mail className="w-3.5 h-3.5 shrink-0 text-ink-warm" aria-hidden />
            <span className="flex-1 min-w-0 truncate font-sans text-[13.5px] text-ink-soft">{email || '—'}</span>
            <span className="shrink-0 inline-flex items-center gap-1 font-mono text-[9.5px] uppercase tracking-[0.12em] text-ink-warm">
              <Lock className="w-[11px] h-[11px]" aria-hidden />
              {t('locked')}
            </span>
          </div>
        </SettingsRow>
        {/* Role and company are what `linkedin-preview.tsx` prints under the
            name ("Role at Company"); these are their only editors. */}
        <SettingsRow label={t('role')} labelFor="settings-role" hint={t('roleHint')}>
          <input
            id="settings-role"
            value={form.role}
            onChange={(e) => setField('role', e.target.value)}
            placeholder={t('rolePlaceholder')}
            className={cn(fieldInputClass, 'md:max-w-[320px]')}
          />
        </SettingsRow>
        <SettingsRow label={t('company')} labelFor="settings-company">
          <input
            id="settings-company"
            value={form.company}
            onChange={(e) => setField('company', e.target.value)}
            placeholder={t('companyPlaceholder')}
            className={cn(fieldInputClass, 'md:max-w-[320px]')}
          />
        </SettingsRow>
        <SettingsFooter status={dirty ? t('unsaved') : t('saved')}>
          <button type="button" onClick={() => setDraft(null)} disabled={!dirty || saving} className={flatButtonClass()}>
            {t('discard')}
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={!dirty || saving}
            className={flatButtonClass(dirty ? 'primary' : 'neutral')}
          >
            {saving ? t('saving') : t('save')}
          </button>
        </SettingsFooter>
      </SettingsCard>
    </SettingsSection>
  )
}

// ── Language ─────────────────────────────────────────────────────────────────

/**
 * Saved the moment a language is picked: there is nothing else on the card to
 * batch it with, and the page re-renders in the new language right after.
 */
export function LanguageSection() {
  const t = useTranslations('settings.page.language')
  const locale = useLocale()
  const router = useRouter()
  const pathname = usePathname()
  const { updateUserProfile } = useAuth()
  const [saving, setSaving] = useState(false)

  const pick = async (next: string) => {
    if (next === locale || saving) return
    setSaving(true)
    try {
      await updateUserProfile({ preferredLocale: next })
      // After the write, so a failed save does not move the person to a
      // language their preference was never recorded in.
      router.replace(`${pathname}?section=language` as never, { locale: next })
    } catch (error) {
      reportHandledError(error, 'settings_page.language_save')
      toast.error(t('saveError'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <SettingsSection id="language" title={t('title')} description={t('description')}>
      <SettingsCard>
        <SettingsRow label={t('label')} hint={t('hint')}>
          <div role="radiogroup" aria-label={t('label')} className="inline-flex p-0.5 bg-band border border-rule rounded-[6px]">
            {locales.map((loc) => {
              const active = loc === locale
              return (
                <button
                  key={loc}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={saving}
                  onClick={() => void pick(loc)}
                  className={cn(
                    'inline-flex items-center gap-2 h-7 px-3 rounded-[5px] font-sans text-[13px] transition-colors disabled:opacity-60',
                    active ? 'bg-white border border-rule font-medium text-ink shadow-[0_1px_0_0_rgba(0,0,0,0.03)]' : 'text-ink-soft hover:text-ink',
                  )}
                >
                  {localeConfig[loc as keyof typeof localeConfig].label}
                  {active && (
                    <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-flame">{t('current')}</span>
                  )}
                </button>
              )
            })}
          </div>
        </SettingsRow>
      </SettingsCard>
    </SettingsSection>
  )
}

// ── Email notifications ──────────────────────────────────────────────────────

const ENDPOINT = '/api/user/notification-preferences'

/** The rows in the design's order: what needs fixing first, tips last. */
const NOTIFICATION_ROWS: { setting: NotificationSetting; key: 'publishFailed' | 'connectionExpiring' | 'approvalDecided' | 'marketing' }[] = [
  { setting: 'publish_failed', key: 'publishFailed' },
  { setting: 'connection_expiring', key: 'connectionExpiring' },
  { setting: 'approval_decided', key: 'approvalDecided' },
  { setting: 'marketing', key: 'marketing' },
]

export interface NotificationPreferencesView {
  state: NotificationPanelState | null
  pending: NotificationSetting | null
  toggle: (setting: NotificationSetting, enabled: boolean) => Promise<void>
  /** Read the switches again, after a failed load. */
  reload: () => void
  /** How many switches are on, for the sub-nav and the heading. */
  onCount: number
}

/**
 * The email switches, read once for the page: the sub-nav shows how many are
 * on, and the section flips them. They live in PostHog, not on the profile,
 * so each switch writes through on its own.
 */
export function useNotificationPreferences(): NotificationPreferencesView {
  const { user } = useAuth()
  const t = useTranslations('settings.notifications')
  const [state, setState] = useState<NotificationPanelState | null>(null)
  const [pending, setPending] = useState<NotificationSetting | null>(null)
  // Bumped by `reload`; the read below runs again for each value.
  const [attempt, setAttempt] = useState(0)
  const reload = useCallback(() => {
    setState(null)
    setAttempt((n) => n + 1)
  }, [])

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
        // error-reporting: log-only — the section shows every switch on and
        // disabled with a note, which is the safe way to fail.
        if (!cancelled) setState(notificationPanelState(0, null))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [user, attempt])

  const toggle = useCallback(
    async (setting: NotificationSetting, enabled: boolean) => {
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
        // was ours; here the person just needs the switch back where it was.
        setState((s) => (s ? { ...s, values: { ...s.values, [setting]: previous } } : s))
        toast.error(t('saveError'))
      } finally {
        setPending(null)
      }
    },
    [user, state, t],
  )

  const values = state?.values ?? DEFAULT_NOTIFICATION_PREFERENCES
  const onCount = NOTIFICATION_ROWS.filter((r) => values[r.setting]).length
  return { state, pending, toggle, reload, onCount }
}

export function NotificationsSection({ prefs }: { prefs: NotificationPreferencesView }) {
  const t = useTranslations('settings.page.notifications')
  const tRow = useTranslations('settings.notifications')
  const { state, pending, toggle, reload, onCount } = prefs
  const values = state?.values ?? DEFAULT_NOTIFICATION_PREFERENCES
  const disabled = state?.status !== 'ready'

  return (
    <SettingsSection
      id="notifications"
      title={t('title')}
      tag={t('onCount', { count: onCount })}
      description={t('description')}
    >
      <SettingsCard>
        {NOTIFICATION_ROWS.map(({ setting, key }) => (
          <label
            key={setting}
            className={cn('flex items-center gap-4 px-4 py-3', disabled ? 'cursor-not-allowed' : 'cursor-pointer')}
          >
            <span className="flex-1 min-w-0 flex flex-col gap-0.5">
              <span className="font-sans text-[13.5px] font-medium text-ink">{tRow(`${key}.label`)}</span>
              <span className="font-sans text-[12px] leading-[17px] text-ink-muted">{tRow(`${key}.hint`)}</span>
            </span>
            <InkSwitch
              checked={values[setting]}
              disabled={disabled || pending === setting}
              onCheckedChange={(next) => void toggle(setting, next)}
              aria-label={tRow(`${key}.label`)}
            />
          </label>
        ))}
      </SettingsCard>
      {state === null && <p className="font-sans text-[12px] text-ink-muted">{tRow('loading')}</p>}
      {state?.status === 'unavailable' && state.note === 'unconfigured' && (
        <p className="font-sans text-[12px] text-ink-muted">{tRow('unavailable')}</p>
      )}
      {state?.status === 'unavailable' && state.note === 'error' && (
        <div role="alert" className="flex items-center gap-3">
          <p className="flex-1 min-w-0 font-sans text-[12px] text-ink-muted">{tRow('loadError')}</p>
          <button type="button" onClick={reload} className={flatButtonClass()}>
            <RotateCw className="w-3.5 h-3.5" aria-hidden />
            {tRow('retry')}
          </button>
        </div>
      )}
    </SettingsSection>
  )
}

// ── Privacy & data ───────────────────────────────────────────────────────────

export function PrivacySection({ workspaceId }: { workspaceId: string }) {
  const t = useTranslations('settings.page.privacy')
  return (
    <SettingsSection id="privacy" title={t('title')} description={t('description')}>
      <SettingsCard>
        {/* No export endpoint exists, so the row says support assembles it
            and sends the person to the Support page's form, which already
            carries who they are. */}
        <SettingsRow label={t('exportLabel')} hint={t('exportHint')}>
          <Link href={`/workspace/${workspaceId}/support` as never} className={flatButtonClass()}>
            <Mail className="w-3.5 h-3.5" aria-hidden />
            {t('exportCta')}
            <ArrowUpRight className="w-3 h-3 text-ink-warm" aria-hidden />
          </Link>
        </SettingsRow>
        <SettingsRow label={t('cookiesLabel')} hint={t('cookiesHint')}>
          <button type="button" onClick={() => reopenCookieSettings()} className={flatButtonClass()}>
            <Cookie className="w-3.5 h-3.5" aria-hidden />
            {t('cookiesCta')}
          </button>
        </SettingsRow>
      </SettingsCard>
    </SettingsSection>
  )
}

// ── Delete account ───────────────────────────────────────────────────────────

export function DeleteAccountSection() {
  const t = useTranslations('settings.page.deleteAccount')
  const tDelete = useTranslations('settings.deleteAccount')
  const { user, logout } = useAuth()
  const [deleting, setDeleting] = useState(false)
  // Optional "why are you leaving?" answer, sent with the deletion.
  const [reason, setReason] = useState<DeletionReason | null>(null)
  const [reasonOther, setReasonOther] = useState('')

  const remove = async () => {
    if (!user?.uid) {
      toast.error(tDelete('unableToDelete'))
      return
    }
    setDeleting(true)
    try {
      const token = await user.getIdToken()
      const response = await fetch('/api/user/delete-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          userId: user.uid,
          reason,
          reasonOther: reason === 'other' ? reasonOther : undefined,
        }),
      })
      if (!response.ok) throw new Error('Failed to delete account')
      toast.success(tDelete('deleteSuccess'))
      await logout()
    } catch (error) {
      reportHandledError(error, 'settings_page.delete_account')
      toast.error(tDelete('deleteError'))
    } finally {
      setDeleting(false)
    }
  }

  return (
    <SettingsSection id="delete-account" title={t('title')} description={t('description')}>
      <SettingsCard danger>
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 px-4 py-3.5">
          <div className="flex-1 min-w-0 flex flex-col gap-0.5">
            <span className="font-sans text-[13.5px] font-medium text-ink">{t('rowLabel')}</span>
            <span className="font-sans text-[12px] leading-[17px] text-ink-muted">{t('rowHint')}</span>
          </div>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <button
                type="button"
                disabled={deleting}
                className={flatButtonClass('neutral', 'sm', 'self-start sm:self-auto border-danger text-danger hover:bg-[#FDF2F2] hover:border-danger')}
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden />
                {deleting ? tDelete('deleting') : t('button')}
              </button>
            </AlertDialogTrigger>
            <AlertDialogContent className="max-w-lg">
              <AlertDialogHeader>
                <AlertDialogTitle className="text-[18px]">{tDelete('confirmTitle')}</AlertDialogTitle>
                <AlertDialogDescription>{tDelete('confirmQuestion')}</AlertDialogDescription>
              </AlertDialogHeader>
              <ul className="flex flex-col gap-1.5 px-4 py-3 bg-band border border-rule rounded-[4px]">
                {(['account', 'workspaces', 'subscription', 'settings'] as const).map((item) => (
                  <li key={item} className="flex items-center gap-2 font-sans text-[12.5px] text-ink-soft">
                    <span className="w-1 h-1 rounded-full bg-danger shrink-0" />
                    {tDelete(`confirmItems.${item}`)}
                  </li>
                ))}
              </ul>
              <fieldset className="flex flex-col gap-2">
                <legend className="font-sans text-[12.5px] font-semibold text-ink mb-1">
                  {tDelete('reasonLabel')} <span className="font-normal text-ink-muted">{tDelete('reasonOptional')}</span>
                </legend>
                <div className="flex flex-wrap gap-1.5">
                  {DELETION_REASONS.map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={reason === value}
                      onClick={() => setReason(reason === value ? null : value)}
                      className={cn(
                        'px-2.5 py-[5px] rounded-[4px] border font-sans text-[12px] transition-colors',
                        reason === value ? 'border-ink bg-ink text-paper' : 'border-rule bg-paper text-ink-soft hover:border-ink',
                      )}
                    >
                      {tDelete(`reasons.${value}`)}
                    </button>
                  ))}
                </div>
                {reason === 'other' && (
                  <textarea
                    value={reasonOther}
                    onChange={(e) => setReasonOther(e.target.value.slice(0, DELETION_REASON_OTHER_MAX))}
                    placeholder={tDelete('reasonOtherPlaceholder')}
                    rows={2}
                    className="w-full px-3 py-2 rounded-[4px] border border-rule bg-paper font-sans text-[12.5px] text-ink placeholder:text-ink-muted focus:outline-none focus:border-ink"
                  />
                )}
              </fieldset>
              <p className="font-sans text-[12.5px] font-semibold text-danger">{tDelete('cannotUndone')}</p>
              <AlertDialogFooter>
                <AlertDialogCancel>{tDelete('cancel')}</AlertDialogCancel>
                <AlertDialogAction variant="destructive" onClick={() => void remove()} disabled={deleting}>
                  {deleting ? tDelete('deletingConfirm') : tDelete('deleteConfirm')}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </SettingsCard>
    </SettingsSection>
  )
}
