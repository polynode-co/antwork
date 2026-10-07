'use client'

import { useCallback, useMemo, useState } from 'react'
import Image from 'next/image'
import { reportHandledError } from '@/lib/error-reporting'
import { useAuth } from '@/components/auth/auth-context'
import { ArrowRight, Bell, Code2, Download, Globe, Lock, Trash2, User, X } from 'lucide-react'
import { toast } from 'sonner'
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
import { RaisedButton } from '@/components/ui/raised-button'
import { Link, useRouter, usePathname } from '@/i18n/routing'
import { useParams } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { localeConfig, locales } from '@/i18n/config'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { accountInitials } from '@/lib/socials/account-initials'
import { cn } from '@/lib/utils'
import {
  DELETION_REASONS,
  DELETION_REASON_OTHER_MAX,
  type DeletionReason,
} from '@/lib/account-deletion-reasons'

type SettingsTab = 'account' | 'language' | 'notifications' | 'privacy' | 'developer'

const NAV_ITEMS: { id: SettingsTab; icon: typeof User; labelKey: string }[] = [
  { id: 'account', icon: User, labelKey: 'tabs.account' },
  { id: 'language', icon: Globe, labelKey: 'tabs.language' },
  { id: 'notifications', icon: Bell, labelKey: 'tabs.notifications' },
  { id: 'privacy', icon: Download, labelKey: 'tabs.privacy' },
  { id: 'developer', icon: Code2, labelKey: 'tabs.developer' },
]

/** The editable half of the profile. Compared field-by-field to decide dirty. */
interface ProfileForm {
  displayName: string
  company: string
  role: string
}

const FIELD_LABEL =
  'font-mono text-[10px] font-semibold tracking-[0.12em] uppercase text-[#8C857D]'
const FIELD_HINT = 'font-sans text-[11.5px] leading-[17px] text-ink-muted'
const FIELD_INPUT =
  'w-full px-[13px] py-[11px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[14px] text-ink placeholder:text-ink-faint outline-none focus:border-flame'

interface UserSettingsModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/**
 * Account settings, as one dialog.
 *
 * Two structural changes from the version this replaces, both from the canvas:
 *
 * Delete is no longer a rail item. It was a fifth destination sitting under
 * Privacy, which made "somewhere I might go" out of "the thing I must not
 * click by accident". It is now a bordered danger block at the foot of
 * Account, where it reads as the end of the page rather than a tab.
 *
 * Saving moved to the dialog footer. Account had its own submit button while
 * Language wrote through on change, so the same dialog had two different
 * answers to "is my change saved yet". One footer, one dirty indicator, one
 * Save — and Cancel now actually discards.
 */
export function UserSettingsModal({ open, onOpenChange }: UserSettingsModalProps) {
  const { user, userProfile, updateUserProfile, logout } = useAuth()
  const router = useRouter()
  const pathname = usePathname()
  const locale = useLocale()
  const t = useTranslations('settings')
  // The API keys page lives under a workspace URL; the modal opens inside one.
  const workspaceId = (useParams()?.workspaceId as string | undefined) ?? undefined
  const tAccount = useTranslations('settings.account')
  const tBasicInfo = useTranslations('settings.account.basicInfo')
  const tProfessionalInfo = useTranslations('settings.account.professionalInfo')
  const tPrivacy = useTranslations('settings.privacy')
  const tNotifications = useTranslations('settings.notifications')
  const tDeleteAccount = useTranslations('settings.deleteAccount')

  const [activeTab, setActiveTab] = useState<SettingsTab>('account')
  const [isSaving, setIsSaving] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  // Optional "why are you leaving?" answer, sent with the deletion.
  const [deletionReason, setDeletionReason] = useState<DeletionReason | null>(null)
  const [deletionReasonOther, setDeletionReasonOther] = useState('')

  const savedForm = useMemo<ProfileForm>(
    () => ({
      displayName: userProfile?.displayName || user?.displayName || '',
      company: userProfile?.company || '',
      role: userProfile?.role || '',
    }),
    [userProfile?.displayName, userProfile?.company, userProfile?.role, user?.displayName]
  )
  const savedLocale = userProfile?.preferredLocale || locale || 'en'

  const [form, setForm] = useState<ProfileForm>(savedForm)
  const [selectedLocale, setSelectedLocale] = useState<string>(savedLocale)

  // Re-hydrate when the dialog opens, so a profile changed elsewhere shows up
  // and a cancelled edit does not survive to the next open.
  //
  // Adjusted during render rather than in an effect. This is React's own
  // "adjusting state when a prop changes" pattern: it re-renders before
  // committing, so the seeded values paint on the first frame instead of a
  // stale form flashing and then correcting. The effect version also had to
  // list `savedForm` as a dependency and call setState from inside — the exact
  // shape that has already cost this codebase one render loop.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setForm(savedForm)
      setSelectedLocale(savedLocale)
      setActiveTab('account')
    }
  }

  const isDirty =
    form.displayName !== savedForm.displayName ||
    form.company !== savedForm.company ||
    form.role !== savedForm.role ||
    selectedLocale !== savedLocale

  const setField = (field: keyof ProfileForm, value: string) =>
    setForm((prev) => ({ ...prev, [field]: value }))

  const handleSave = useCallback(async () => {
    if (!isDirty || isSaving) return
    setIsSaving(true)
    const localeChanged = selectedLocale !== savedLocale
    try {
      await updateUserProfile({ ...form, preferredLocale: selectedLocale })
      toast.success(tAccount('saveSuccess'))
      // After the profile write, so a failed save does not move the user to a
      // locale their preference was never recorded in.
      if (localeChanged) router.replace(pathname, { locale: selectedLocale })
      onOpenChange(false)
    } catch (error) {
      reportHandledError(error, 'user_settings_modal.save')
      toast.error(tAccount('saveError'))
    } finally {
      setIsSaving(false)
    }
  }, [
    isDirty,
    isSaving,
    form,
    selectedLocale,
    savedLocale,
    updateUserProfile,
    router,
    pathname,
    onOpenChange,
    tAccount,
  ])

  const handleCancel = () => {
    setForm(savedForm)
    setSelectedLocale(savedLocale)
    onOpenChange(false)
  }

  const handleDeleteAccount = async () => {
    if (!user?.uid) {
      toast.error(tDeleteAccount('unableToDelete'))
      return
    }
    setIsDeleting(true)
    try {
      const token = await user.getIdToken()
      const response = await fetch('/api/user/delete-account', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          userId: user.uid,
          reason: deletionReason,
          reasonOther: deletionReason === 'other' ? deletionReasonOther : undefined,
        }),
      })
      if (!response.ok) throw new Error('Failed to delete account')
      toast.success(tDeleteAccount('deleteSuccess'))
      await logout()
    } catch (error) {
      reportHandledError(error, 'user_settings_modal.handle_delete_account')
      toast.error(tDeleteAccount('deleteError'))
    } finally {
      setIsDeleting(false)
    }
  }

  const email = user?.email || ''
  const avatarUrl = userProfile?.photoURL || user?.photoURL || ''
  const initials = accountInitials(form.displayName || email)

  const panelTitle: Record<SettingsTab, string> = {
    account: tAccount('title'),
    language: t('language.title'),
    notifications: tNotifications('title'),
    privacy: tPrivacy('title'),
    developer: t('developer.title'),
  }
  const panelSub: Record<SettingsTab, string> = {
    account: t('panels.accountSub'),
    language: t('language.description'),
    notifications: t('panels.notificationsSub'),
    privacy: t('panels.privacySub'),
    developer: t('panels.developerSub'),
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* `[&>button:last-child]:hidden` drops DialogContent's own floating close
          — the design puts a bordered one in the header, and two would sit on
          top of each other. */}
      <DialogContent
        className={cn(
          'w-[92vw] sm:max-w-[920px] h-[624px] max-h-[88vh] p-0 gap-0 flex flex-col',
          'bg-paper border-[1.5px] border-ink rounded-[4px]',
          'shadow-[0_6px_0_0_theme(colors.lift)] overflow-hidden',
          '[&>button:last-child]:hidden'
        )}
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-5 px-[22px] py-[17px] border-b-[1.5px] border-ink">
          <div className="flex items-center gap-3.5 min-w-0">
            <DialogTitle className="font-ibm-plex text-[20px] font-bold text-ink shrink-0">
              {t('title')}
            </DialogTitle>
            {email && (
              <span className="hidden sm:flex items-center gap-[7px] px-[9px] py-[5px] rounded-[3px] bg-band min-w-0">
                {avatarUrl ? (
                  <Image
                    src={avatarUrl}
                    alt=""
                    width={14}
                    height={14}
                    className="w-3.5 h-3.5 rounded-full object-cover shrink-0"
                    unoptimized
                  />
                ) : (
                  <span className="w-3.5 h-3.5 rounded-full bg-[#D8D3C9] shrink-0" />
                )}
                <span className="font-mono text-[10px] text-ink-muted truncate">{email}</span>
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={handleCancel}
            aria-label={t('close')}
            className="shrink-0 flex items-center justify-center w-[31px] h-[31px] bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] hover:border-ink transition-colors"
          >
            <X className="w-[15px] h-[15px] text-[#8C857D]" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 flex flex-col sm:flex-row">
          {/* Rail */}
          <nav className="sm:w-[216px] shrink-0 flex sm:flex-col gap-0.5 px-3 py-3.5 bg-band border-b sm:border-b-0 sm:border-r border-[#D8D3C9] overflow-x-auto">
            {NAV_ITEMS.map(({ id, icon: Icon, labelKey }) => {
              const isActive = activeTab === id
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={cn(
                    'flex items-center gap-[11px] px-2.5 py-[9px] rounded-[4px] text-left whitespace-nowrap transition-colors',
                    isActive
                      ? 'bg-flame-tint border-l-2 border-flame'
                      : 'border-l-2 border-transparent hover:bg-[#F0EBE0]'
                  )}
                >
                  <Icon
                    className={cn(
                      'w-[15px] h-[15px] shrink-0',
                      isActive ? 'text-flame' : 'text-ink-muted'
                    )}
                  />
                  <span
                    className={cn(
                      'font-sans text-[13.5px]',
                      isActive ? 'font-semibold text-ink' : 'font-normal text-ink-soft'
                    )}
                  >
                    {t(labelKey)}
                  </span>
                </button>
              )
            })}
          </nav>

          {/* Panel */}
          <div className="flex-1 min-w-0 flex flex-col gap-[22px] px-[26px] pt-6 pb-[26px] overflow-y-auto">
            <div className="shrink-0 flex flex-col gap-1">
              <h2 className="font-sans text-[16px] font-semibold text-ink">
                {panelTitle[activeTab]}
              </h2>
              <p className="font-sans text-[13px] text-ink-muted">{panelSub[activeTab]}</p>
            </div>

            {activeTab === 'account' && (
              <>
                {/* Avatar. No "Change" control: nothing in the app can upload
                    one — `photoURL` arrives from the provider you signed in
                    with and there is no endpoint, no storage path and no
                    writer. A button that opened a file picker and then did
                    nothing would be worse than saying where the picture comes
                    from. */}
                <div className="shrink-0 flex items-center gap-[15px]">
                  <span className="w-[52px] h-[52px] shrink-0 flex items-center justify-center bg-band border-[1.5px] border-[#D8D3C9] rounded-[4px] overflow-hidden">
                    {avatarUrl ? (
                      <Image
                        src={avatarUrl}
                        alt=""
                        width={52}
                        height={52}
                        className="w-full h-full object-cover"
                        unoptimized
                      />
                    ) : (
                      <span className="font-mono text-[15px] font-semibold text-ink-soft">
                        {initials}
                      </span>
                    )}
                  </span>
                  <div className="flex-1 min-w-0 flex flex-col gap-[3px]">
                    <span className="font-sans text-[13px] font-semibold text-ink">
                      {tAccount('avatar.label')}
                    </span>
                    <span className="font-sans text-[12px] text-ink-muted">
                      {tAccount('avatar.source')}
                    </span>
                  </div>
                </div>

                <Field
                  label={tBasicInfo('displayName')}
                  hint={tBasicInfo('tooltips.displayName')}
                >
                  <input
                    value={form.displayName}
                    onChange={(e) => setField('displayName', e.target.value)}
                    placeholder={tBasicInfo('displayNamePlaceholder')}
                    className={FIELD_INPUT}
                  />
                </Field>

                <Field
                  label={tBasicInfo('email')}
                  hint={tBasicInfo('emailCannotChange')}
                  locked={t('locked')}
                >
                  <div className="w-full px-[13px] py-[11px] bg-band border-[1.5px] border-[#D8D3C9] rounded-[4px] font-sans text-[14px] text-ink-soft truncate">
                    {email || '—'}
                  </div>
                </Field>

                {/* Company and role are not on the canvas, but they are not
                    decoration: `linkedin-preview.tsx` builds the headline under
                    your name from them ("Role at Company"). Dropping the only
                    editors would leave a live preview field nobody could set. */}
                <div className="shrink-0 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Field label={tProfessionalInfo('role')}>
                    <input
                      value={form.role}
                      onChange={(e) => setField('role', e.target.value)}
                      placeholder={tProfessionalInfo('rolePlaceholder')}
                      className={FIELD_INPUT}
                    />
                  </Field>
                  <Field label={tProfessionalInfo('company')}>
                    <input
                      value={form.company}
                      onChange={(e) => setField('company', e.target.value)}
                      placeholder={tProfessionalInfo('companyPlaceholder')}
                      className={FIELD_INPUT}
                    />
                  </Field>
                </div>
                <p className={cn(FIELD_HINT, 'shrink-0 -mt-3')}>
                  {tProfessionalInfo('previewHint')}
                </p>

                <div className="shrink-0 h-px w-full bg-rule" />

                {/* Danger zone */}
                <div className="shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-4 py-3.5 border border-danger rounded-[4px]">
                  <div className="flex-1 min-w-0 flex flex-col gap-[3px]">
                    <span className="font-sans text-[13px] font-semibold text-ink">
                      {tDeleteAccount('title')}
                    </span>
                    <span className="font-sans text-[12px] leading-[17px] text-ink-muted">
                      {tDeleteAccount('shortWarning')}
                    </span>
                  </div>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <button
                        type="button"
                        disabled={isDeleting}
                        className="shrink-0 inline-flex items-center gap-[7px] px-3.5 py-[9px] bg-paper border-[1.5px] border-danger rounded-[4px] font-sans text-[12px] font-semibold text-danger hover:bg-[#FDF2F2] transition-colors disabled:opacity-60"
                      >
                        <Trash2 className="w-[13px] h-[13px] shrink-0" />
                        {isDeleting ? tDeleteAccount('deleting') : tDeleteAccount('delete')}
                      </button>
                    </AlertDialogTrigger>
                    <AlertDialogContent className="max-w-lg">
                      <AlertDialogHeader>
                        <AlertDialogTitle className="text-[18px]">
                          {tDeleteAccount('confirmTitle')}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                          {tDeleteAccount('confirmQuestion')}
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <ul className="flex flex-col gap-1.5 px-4 py-3 bg-band border border-rule rounded-[4px]">
                        {(['account', 'workspaces', 'subscription', 'settings'] as const).map(
                          (item) => (
                            <li
                              key={item}
                              className="flex items-center gap-2 font-sans text-[12.5px] text-ink-soft"
                            >
                              <span className="w-1 h-1 rounded-full bg-danger shrink-0" />
                              {tDeleteAccount(`confirmItems.${item}`)}
                            </li>
                          )
                        )}
                      </ul>
                      <fieldset className="flex flex-col gap-2">
                        <legend className="font-sans text-[12.5px] font-semibold text-ink mb-1">
                          {tDeleteAccount('reasonLabel')}{' '}
                          <span className="font-normal text-ink-muted">{tDeleteAccount('reasonOptional')}</span>
                        </legend>
                        <div className="flex flex-wrap gap-1.5">
                          {DELETION_REASONS.map((value) => (
                            <button
                              key={value}
                              type="button"
                              aria-pressed={deletionReason === value}
                              onClick={() => setDeletionReason(deletionReason === value ? null : value)}
                              className={cn(
                                'px-2.5 py-[5px] rounded-[4px] border font-sans text-[12px] transition-colors',
                                deletionReason === value
                                  ? 'border-ink bg-ink text-paper'
                                  : 'border-rule bg-paper text-ink-soft hover:border-ink',
                              )}
                            >
                              {tDeleteAccount(`reasons.${value}`)}
                            </button>
                          ))}
                        </div>
                        {deletionReason === 'other' && (
                          <textarea
                            value={deletionReasonOther}
                            onChange={(e) => setDeletionReasonOther(e.target.value.slice(0, DELETION_REASON_OTHER_MAX))}
                            placeholder={tDeleteAccount('reasonOtherPlaceholder')}
                            rows={2}
                            className="w-full px-3 py-2 rounded-[4px] border border-rule bg-paper font-sans text-[12.5px] text-ink placeholder:text-ink-muted focus:outline-none focus:border-ink"
                          />
                        )}
                      </fieldset>
                      <p className="font-sans text-[12.5px] font-semibold text-danger">
                        {tDeleteAccount('cannotUndone')}
                      </p>
                      <AlertDialogFooter>
                        <AlertDialogCancel>
                          {tDeleteAccount('cancel')}
                        </AlertDialogCancel>
                        <AlertDialogAction
                          variant="destructive"
                          onClick={handleDeleteAccount}
                          disabled={isDeleting}
                        >
                          {isDeleting
                            ? tDeleteAccount('deletingConfirm')
                            : tDeleteAccount('deleteConfirm')}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </>
            )}

            {activeTab === 'language' && (
              <Field label={t('language.label')} hint={t('language.help')}>
                <div className="flex flex-col gap-2 max-w-[320px]">
                  {locales.map((loc) => {
                    const config = localeConfig[loc as keyof typeof localeConfig]
                    const isActive = selectedLocale === loc
                    return (
                      <button
                        key={loc}
                        type="button"
                        onClick={() => setSelectedLocale(loc)}
                        aria-pressed={isActive}
                        className={cn(
                          'flex items-center gap-2.5 px-[13px] py-[11px] rounded-[4px] border-[1.5px] transition-colors text-left',
                          isActive
                            ? 'bg-flame-tint border-ink shadow-[0_2px_0_0_theme(colors.lift)]'
                            : 'bg-paper border-[#D8D3C9] hover:border-ink'
                        )}
                      >
                        <span className="text-[15px] leading-none">{config.flag}</span>
                        <span
                          className={cn(
                            'font-sans text-[14px] flex-1',
                            isActive ? 'font-semibold text-ink' : 'text-ink-soft'
                          )}
                        >
                          {config.label}
                        </span>
                        {isActive && (
                          <span className="font-mono text-[10px] font-semibold tracking-[0.1em] uppercase text-flame">
                            {t('language.current')}
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              </Field>
            )}

            {activeTab === 'notifications' && (
              <div className="flex flex-col gap-5">
                <ComingSoon
                  title={tNotifications('email.title')}
                  note={tNotifications('email.comingSoon')}
                  items={(['publishing', 'performance', 'security', 'updates'] as const).map(
                    (i) => tNotifications(`email.items.${i}`)
                  )}
                />
                <ComingSoon
                  title={tNotifications('push.title')}
                  note={tNotifications('push.comingSoon')}
                  items={(['publishing', 'milestones', 'maintenance', 'features'] as const).map(
                    (i) => tNotifications(`push.items.${i}`)
                  )}
                />
              </div>
            )}

            {activeTab === 'developer' && (
              <div className="flex flex-col gap-4">
                <p className="font-sans text-[13px] leading-[1.6] text-ink-soft">
                  {t('developer.description')}
                </p>
                <div className="flex flex-col gap-2.5 px-4 py-3.5 bg-band border border-rule rounded-[4px]">
                  <span className={FIELD_LABEL}>{t('developer.keysTitle')}</span>
                  <p className={FIELD_HINT}>{t('developer.keysHint')}</p>
                  <div className="flex flex-wrap gap-2.5">
                    {workspaceId && (
                      <Link
                        href={`/workspace/${workspaceId}/api-keys`}
                        onClick={() => onOpenChange(false)}
                        className="inline-flex items-center gap-1.5 font-sans text-[13px] font-semibold text-ink hover:text-flame"
                      >
                        {t('developer.manageKeys')}
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    )}
                    <Link
                      href="/docs/api"
                      onClick={() => onOpenChange(false)}
                      className="inline-flex items-center gap-1.5 font-sans text-[13px] text-ink-soft hover:text-ink"
                    >
                      {t('developer.docs')}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'privacy' && (
              <div className="flex flex-col gap-4">
                <p className="font-sans text-[13px] leading-[1.6] text-ink-soft">
                  {tPrivacy('exportDescription')}
                </p>
                <div className="flex flex-col gap-2.5 px-4 py-3.5 bg-band border border-rule rounded-[4px]">
                  <span className={FIELD_LABEL}>{tPrivacy('exportTitle')}</span>
                  <ul className="flex flex-col gap-1.5">
                    {(['profile', 'workspaces', 'posts', 'socialMedia', 'billing'] as const).map(
                      (item) => (
                        <li
                          key={item}
                          className="flex items-center gap-2 font-sans text-[13px] text-ink-soft"
                        >
                          <span className="w-1 h-1 rounded-full bg-[#8C857D] shrink-0" />
                          {tPrivacy(`exportItems.${item}`)}
                        </li>
                      )
                    )}
                  </ul>
                </div>
                {/* Deliberately not a button. There is no export endpoint — see
                    `api/user/` — so a Request export control would collect a
                    click and drop it. Says where to ask instead. */}
                <p className={FIELD_HINT}>{tPrivacy('exportHowTo')}</p>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="shrink-0 flex items-center justify-between gap-4 px-[22px] py-[15px] bg-band border-t-[1.5px] border-ink">
          <span className="flex items-center gap-2 min-w-0">
            {isDirty && (
              <>
                <span className="w-[7px] h-[7px] rounded-full bg-flame shrink-0" />
                <span className="font-sans text-[12.5px] text-ink-soft truncate">
                  {t('unsavedChanges')}
                </span>
              </>
            )}
          </span>
          <div className="flex items-center gap-2.5 shrink-0">
            <RaisedButton
              onClick={handleCancel}
              className="px-4 py-2.5 rounded-[4px] font-sans text-[13px] font-semibold"
            >
              {tDeleteAccount('cancel')}
            </RaisedButton>
            <RaisedButton
              variant="primary"
              onClick={handleSave}
              disabled={!isDirty || isSaving}
              className="px-[17px] py-2.5 rounded-[4px] font-sans text-[13px] font-semibold"
            >
              {isSaving ? tAccount('savingChanges') : tAccount('saveChanges')}
            </RaisedButton>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Label row (with an optional LOCKED chip), control, hint. */
function Field({
  label,
  hint,
  locked,
  children,
}: {
  label: string
  hint?: string
  locked?: string
  children: React.ReactNode
}) {
  return (
    <div className="shrink-0 flex flex-col gap-[7px] max-w-[568px]">
      <div className="flex items-center gap-[7px]">
        <span className={FIELD_LABEL}>{label}</span>
        {locked && (
          <span className="inline-flex items-center gap-[5px] px-[7px] py-[3px] bg-band rounded-[3px]">
            <Lock className="w-[9px] h-[9px] text-[#8C857D]" />
            <span className="font-mono text-[9px] font-semibold tracking-[0.08em] uppercase text-ink-muted">
              {locked}
            </span>
          </span>
        )}
      </div>
      {children}
      {hint && <p className={FIELD_HINT}>{hint}</p>}
    </div>
  )
}

/** A capability that is announced but not built yet, listed honestly. */
function ComingSoon({
  title,
  note,
  items,
}: {
  title: string
  note: string
  items: string[]
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center gap-2.5">
        <span className="font-sans text-[13px] font-semibold text-ink">{title}</span>
        <span className="font-mono text-[9px] font-semibold tracking-[0.1em] uppercase text-ink-muted px-[7px] py-[3px] bg-band rounded-[3px]">
          {note}
        </span>
      </div>
      <ul className="flex flex-col gap-1.5">
        {items.map((item) => (
          <li
            key={item}
            className="flex items-center gap-2 font-sans text-[13px] text-ink-muted"
          >
            <span className="w-1 h-1 rounded-full bg-[#8C857D] shrink-0" />
            {item}
          </li>
        ))}
      </ul>
    </div>
  )
}
