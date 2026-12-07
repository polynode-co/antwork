'use client'

import { isStorageDownloadUrl } from '@/lib/media/storage-origin'
import { useEffect, useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import { ChevronsUpDown, Globe, Loader2, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { useLocale, useTranslations } from 'next-intl'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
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
import { DatabaseService } from '@/services/database-service'
import { StorageService } from '@/services/storage-service'
import { auth } from '@/lib/firebase'
import { reportHandledError } from '@/lib/error-reporting'
import { LAST_WORKSPACE } from '@/lib/workspace-errors'
import { resolveLocalZone, timezoneOptions, zoneLabel } from '@/lib/timezones'
import { WORKSPACE_NAME_MAX_LENGTH } from '@/lib/workspace-name-limit'
import { cn } from '@/lib/utils'
import type { WorkspaceAccessView } from '@/hooks/use-workspace-access'
import {
  InkSwitch,
  SettingsCard,
  SettingsFooter,
  SettingsRow,
  SettingsSection,
  fieldInputClass,
} from './settings-ui'

/**
 * Settings · [WORKSPACE] (antwork.pen j7zyel): the workspace's identity, what
 * is in it, and deleting it. Members and approvals are their own files.
 * Every edit goes through `PATCH /api/workspace/[id]` (`editWorkspace`) via
 * `DatabaseService.updateWorkspace`, as the dialog this replaces did.
 */

const MAX_LOGO_BYTES = 5 * 1024 * 1024
const ALLOWED_LOGO_MIME = ['image/png', 'image/jpeg', 'image/jpg', 'image/svg+xml', 'image/gif', 'image/webp']

export function isValidWebsite(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed) return true
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  try {
    const u = new URL(candidate)
    return /\./.test(u.hostname) && u.hostname.length > 2
  } catch {
    // error-reporting: log-only — this IS the URL-validity predicate; an
    // unparseable candidate is simply not a valid website.
    return false
  }
}

export const stripProtocol = (raw: string): string => raw.trim().replace(/^https?:\/\//i, '')

/** Firebase Storage logos go through the proxy, as everywhere else in the app. */
export function proxiedLogo(url: string | null | undefined): string | null {
  if (!url) return null
  return isStorageDownloadUrl(url) ? `/api/image/proxy?url=${encodeURIComponent(url)}` : url
}

/** The workspace's mark: its logo, or its initial on ink. */
export function WorkspaceLogo({ name, logoUrl, className }: { name: string; logoUrl?: string | null; className?: string }) {
  const src = proxiedLogo(logoUrl)
  return (
    <span className={cn('shrink-0 flex items-center justify-center overflow-hidden rounded-[6px] bg-ink', className)}>
      {src ? (
        <Image src={src} alt="" width={44} height={44} unoptimized className="w-full h-full object-cover" />
      ) : (
        <span className="font-ibm-plex font-semibold text-flame">{(name || '?').charAt(0).toUpperCase()}</span>
      )}
    </span>
  )
}

interface IdentityForm {
  name: string
  website: string
  timezone: string
  tagOutboundLinks: boolean
}

export function WorkspaceIdentitySection({ access }: { access: WorkspaceAccessView | null }) {
  const t = useTranslations('settings.workspace')
  const tp = useTranslations('settings.page.workspace')
  const { currentWorkspace, refreshData } = useWorkspace()
  // On Agency an editor sees the settings but cannot change them (the PATCH
  // answers `role_forbidden`), so the fields say so instead of failing on Save.
  const readOnly = !!access && !access.canEditSettings

  const savedTimezone = currentWorkspace?.settings?.defaultPostingSchedule?.timezone || ''
  const saved = useMemo<IdentityForm>(
    () => ({
      name: currentWorkspace?.name || '',
      website: stripProtocol(currentWorkspace?.website || ''),
      // Blank means the workspace predates the field; the browser's own zone
      // is the honest value to show.
      timezone: savedTimezone || resolveLocalZone(),
      tagOutboundLinks: currentWorkspace?.settings?.tagOutboundLinks ?? false,
    }),
    [currentWorkspace?.name, currentWorkspace?.website, currentWorkspace?.settings?.tagOutboundLinks, savedTimezone],
  )

  // Edits are keyed to the workspace they were typed in, so switching
  // workspace on this page never carries a half-typed name across.
  const [draft, setDraft] = useState<{ wid: string; form: IdentityForm } | null>(null)
  const form = draft && draft.wid === currentWorkspace?.id ? draft.form : saved
  const [logo, setLogo] = useState<{ wid: string; file: File | null; preview: string | null; remove: boolean } | null>(null)
  const logoEdit = logo && logo.wid === currentWorkspace?.id ? logo : null
  const [websiteError, setWebsiteError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [dragging, setDragging] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const zones = useMemo(() => timezoneOptions(), [])

  if (!currentWorkspace) return null
  const wid = currentWorkspace.id

  const setField = <K extends keyof IdentityForm>(field: K, value: IdentityForm[K]) =>
    setDraft({ wid, form: { ...form, [field]: value } })

  const trimmedName = form.name.trim()
  const dirty =
    trimmedName !== saved.name ||
    stripProtocol(form.website) !== saved.website ||
    form.timezone !== saved.timezone ||
    form.tagOutboundLinks !== saved.tagOutboundLinks ||
    !!logoEdit
  const shownLogo = logoEdit ? logoEdit.preview : currentWorkspace.logoUrl || null

  const pickFile = (file: File) => {
    if (!ALLOWED_LOGO_MIME.includes(file.type)) return void toast.error(t('logoInvalidType'))
    if (file.size > MAX_LOGO_BYTES) return void toast.error(t('logoTooLarge'))
    const reader = new FileReader()
    reader.onload = () => setLogo({ wid, file, preview: reader.result as string, remove: false })
    reader.readAsDataURL(file)
  }

  const removeLogo = () => {
    setLogo({ wid, file: null, preview: null, remove: true })
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const discard = () => {
    setDraft(null)
    setLogo(null)
    setWebsiteError(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const save = async () => {
    if (!trimmedName) return void toast.error(t('saveError'))
    if (!isValidWebsite(form.website)) return void setWebsiteError(t('websiteInvalid'))
    setWebsiteError(null)
    setSaving(true)
    try {
      const current = currentWorkspace.logoUrl
      // `logoUrl` goes out only when it changed: '' clears it, a new upload
      // replaces it, and an untouched logo is not sent at all.
      let logoUrl: string | undefined
      if (logoEdit?.remove && current) {
        try {
          await StorageService.deleteWorkspaceLogo(current)
        } catch (err) {
          // error-reporting: log-only — a Firebase Storage delete; failing it
          // orphans one object, and the record below still clears the logo.
          console.warn('[WorkspaceIdentitySection] Failed to delete old logo:', err)
        }
        logoUrl = ''
      } else if (logoEdit?.file) {
        if (current) {
          try {
            await StorageService.deleteWorkspaceLogo(current)
          } catch (err) {
            // error-reporting: log-only — orphans the previous logo object; the
            // upload below is what the person is waiting on.
            console.warn('[WorkspaceIdentitySection] Failed to delete prior logo:', err)
          }
        }
        logoUrl = await StorageService.uploadWorkspaceLogo(wid, logoEdit.file)
      }

      // Settings go out per field and only when changed: the server writes
      // each by its own path, so a save cannot stamp a stale copy of the rest.
      await DatabaseService.updateWorkspace(wid, {
        name: trimmedName,
        website: stripProtocol(form.website),
        logoUrl,
        timezone: form.timezone !== savedTimezone ? form.timezone : undefined,
        tagOutboundLinks: form.tagOutboundLinks !== saved.tagOutboundLinks ? form.tagOutboundLinks : undefined,
      })
      await refreshData()
      discard()
      toast.success(t('saveSuccess'))
    } catch (error) {
      // The server refusing the website is the form's own check, answered in
      // the field; it is not a defect, so it files no $exception.
      const code = DatabaseService.workspaceErrorCode(error)
      if (code === 'invalid_website') return void setWebsiteError(t('websiteInvalid'))
      reportHandledError(error, 'settings_page.workspace_save')
      toast.error(code === 'permission-denied' ? t('savePermissionError') : t('saveError'))
    } finally {
      setSaving(false)
    }
  }

  const locked = saving || readOnly
  const site = stripProtocol(form.website)

  return (
    <SettingsSection
      id="workspace"
      title={tp('title')}
      description={tp('description', { name: currentWorkspace.name })}
    >
      {readOnly && (
        <p className="px-3 py-2.5 bg-band border border-rule rounded-[6px] font-sans text-[12.5px] text-ink-soft">
          {t('editorReadOnly')}
        </p>
      )}
      <SettingsCard>
        <SettingsRow label={t('logo')} hint={tp('logoHint')}>
          <div
            className={cn('flex items-center gap-2 rounded-[8px] transition-colors', dragging && 'ring-2 ring-flame/40')}
            onDragOver={(e) => {
              e.preventDefault()
              if (!locked) setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault()
              setDragging(false)
              const file = e.dataTransfer.files?.[0]
              if (file && !locked) pickFile(file)
            }}
          >
            <WorkspaceLogo name={currentWorkspace.name} logoUrl={shownLogo} className="w-11 h-11 text-[20px]" />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={locked}
              className={flatButtonClass('neutral', 'sm', 'ml-1')}
            >
              <Upload className="w-3.5 h-3.5" aria-hidden />
              {shownLogo ? t('logoReplace') : t('logoUploadShort')}
            </button>
            {shownLogo && (
              <button type="button" onClick={removeLogo} disabled={locked} className={flatButtonClass()}>
                {t('logoRemove')}
              </button>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept={ALLOWED_LOGO_MIME.join(',')}
              className="sr-only"
              tabIndex={-1}
              aria-label={t('logoUploadShort')}
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) pickFile(file)
              }}
            />
          </div>
        </SettingsRow>
        <SettingsRow label={t('name')} labelFor="settings-ws-name" hint={t('nameHelp')}>
          <input
            id="settings-ws-name"
            value={form.name}
            onChange={(e) => setField('name', e.target.value)}
            placeholder={t('namePlaceholder')}
            maxLength={WORKSPACE_NAME_MAX_LENGTH}
            disabled={locked}
            className={cn(fieldInputClass, 'md:max-w-[320px]')}
          />
        </SettingsRow>
        <SettingsRow
          label={t('website')}
          labelFor="settings-ws-website"
          qualifier={t('websiteOptional')}
          hint={websiteError ? <span className="text-danger">{websiteError}</span> : t('websiteHelp')}
        >
          <div
            className={cn(
              'w-full md:max-w-[320px] h-[34px] flex items-center gap-2 px-3 bg-white border rounded-[6px] transition-colors',
              websiteError ? 'border-danger' : 'border-rule-strong focus-within:border-ink',
              locked && 'opacity-50',
            )}
          >
            <span className="shrink-0 font-sans text-[13px] text-ink-muted">https://</span>
            <input
              id="settings-ws-website"
              value={form.website}
              onChange={(e) => {
                setField('website', stripProtocol(e.target.value))
                if (websiteError) setWebsiteError(null)
              }}
              onBlur={(e) => {
                if (e.target.value && !isValidWebsite(e.target.value)) setWebsiteError(t('websiteInvalid'))
              }}
              placeholder={t('websitePlaceholder')}
              inputMode="url"
              disabled={locked}
              className="flex-1 min-w-0 bg-transparent font-sans text-[13.5px] text-ink placeholder:text-ink-faint outline-none disabled:cursor-not-allowed"
            />
          </div>
        </SettingsRow>
        {/* Directly under the website: that field is what defines "my links",
            and the switch does nothing without it. */}
        <SettingsRow
          label={tp('tagLinksLabel')}
          labelFor="settings-ws-tag-links"
          hint={site ? tp('tagLinksHint', { site }) : t('tagLinksNeedsWebsite')}
          stack={false}
        >
          <span className="flex items-center gap-2.5">
            <InkSwitch
              id="settings-ws-tag-links"
              checked={form.tagOutboundLinks}
              onCheckedChange={(next) => setField('tagOutboundLinks', next)}
              disabled={locked || !site}
            />
            <span className="font-sans text-[13px] text-ink-soft">{form.tagOutboundLinks ? tp('on') : tp('off')}</span>
          </span>
        </SettingsRow>
        <SettingsRow label={t('timezoneLabel')} labelFor="settings-ws-timezone" hint={tp('timezoneHint')}>
          <div className="relative w-full md:max-w-[320px]">
            <Globe className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-ink-warm" aria-hidden />
            <select
              id="settings-ws-timezone"
              value={form.timezone}
              onChange={(e) => setField('timezone', e.target.value)}
              disabled={locked}
              className={cn(fieldInputClass, 'appearance-none pl-8 pr-8')}
            >
              {/* A zone the runtime cannot enumerate still renders as the
                  current value rather than silently becoming another. */}
              {form.timezone && !zones.some((z) => z.id === form.timezone) && (
                <option value={form.timezone}>{zoneLabel(form.timezone)}</option>
              )}
              {zones.map((zone) => (
                <option key={zone.id} value={zone.id}>
                  {zone.label}
                </option>
              ))}
            </select>
            <ChevronsUpDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-ink-warm" aria-hidden />
          </div>
        </SettingsRow>
        <SettingsFooter status={dirty ? t('unsaved') : t('saved')}>
          {dirty && (
            <button type="button" onClick={discard} disabled={saving} className={flatButtonClass()}>
              {tp('discard')}
            </button>
          )}
          <button
            type="button"
            onClick={() => void save()}
            disabled={!dirty || saving || readOnly || !trimmedName}
            className={flatButtonClass(dirty ? 'primary' : 'neutral')}
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />}
            {saving ? t('saving') : t('save')}
          </button>
        </SettingsFooter>
      </SettingsCard>
    </SettingsSection>
  )
}

// ── What is in this workspace ────────────────────────────────────────────────

/**
 * Four numbers about the workspace, right above deleting it: "38 posts, 32
 * files" is what answers "is this the empty one I meant to delete".
 */
export function WorkspaceStatsSection() {
  const t = useTranslations('settings.workspace')
  const tp = useTranslations('settings.page.workspace')
  const locale = useLocale()
  const { currentWorkspace, scheduledPosts } = useWorkspace()
  const { socialAccounts } = useSocialAccounts()
  const [media, setMedia] = useState<{ wid: string; count: number } | null>(null)
  const wid = currentWorkspace?.id

  // The one number the client does not already hold. `?count=1` is an
  // aggregation, so this is a single read rather than one per file.
  useEffect(() => {
    if (!wid) return
    let cancelled = false
    ;(async () => {
      try {
        const token = await auth.currentUser?.getIdToken()
        if (!token) return
        const res = await fetch(`/api/workspace/${wid}/media?count=1`, { headers: { Authorization: `Bearer ${token}` } })
        if (!res.ok) return
        const data = await res.json()
        if (!cancelled && typeof data.count === 'number') setMedia({ wid, count: data.count })
      } catch {
        // error-reporting: log-only — a missing number renders as "—"; the
        // page's actual job is unaffected.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [wid])

  if (!currentWorkspace) return null
  const created = formatCreated(currentWorkspace.createdAt, locale)
  const stats = [
    { value: String(socialAccounts.length), label: t('statAccounts') },
    { value: String(scheduledPosts.length), label: t('statPosts') },
    { value: media && media.wid === wid ? String(media.count) : '—', label: t('statMedia') },
    { value: created ?? '—', label: t('statCreated') },
  ]

  return (
    <SettingsSection id="contents" title={tp('statsTitle')}>
      <div className="grid grid-cols-2 md:grid-cols-4 border-y border-rule">
        {stats.map((stat, i) => (
          <div
            key={stat.label}
            className={cn(
              'flex flex-col gap-1.5 px-4 py-3.5',
              i % 2 === 1 && 'border-l border-rule',
              i >= 2 && 'border-t md:border-t-0 border-rule',
              i === 2 && 'md:border-l',
            )}
          >
            <span className="font-ibm-plex text-[22px] font-light leading-none text-ink tabular-nums truncate">
              {stat.value}
            </span>
            <span className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-ink-warm">{stat.label}</span>
          </div>
        ))}
      </div>
    </SettingsSection>
  )
}

/** "3 Mar 2026", or null for a workspace with no readable creation date. */
export function formatCreated(created: unknown, locale: string): string | null {
  if (!created) return null
  const date = created instanceof Date ? created : new Date(created as string)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(date)
}

// ── Delete workspace ─────────────────────────────────────────────────────────

/** Owners only. An account always keeps one workspace, so the last cannot go. */
export function DeleteWorkspaceSection() {
  const t = useTranslations('settings.workspace')
  const tp = useTranslations('settings.page.workspace')
  const { user } = useAuth()
  const { currentWorkspace, workspaces, leaveWorkspace } = useWorkspace()
  const [open, setOpen] = useState(false)
  const [confirmText, setConfirmText] = useState('')
  const [deleting, setDeleting] = useState(false)

  if (!currentWorkspace || !user || currentWorkspace.ownerId !== user.uid) return null
  // The list is active-only, so its length is the real count. Deleting the
  // last one would land the person in a fresh empty workspace, which reads
  // as "delete did nothing" while everything in it is gone.
  const onlyOne = workspaces.length <= 1

  const remove = async () => {
    if (deleting || onlyOne) return
    setDeleting(true)
    try {
      const deletedId = currentWorkspace.id
      await DatabaseService.deleteWorkspace(deletedId)
      // Drops it and makes the next one current in one render; the workspace
      // layout then moves this page to that one's home. Switching first and
      // navigating after let the layout switch back to the deleted one, and
      // every hook on this page read it again: 404s (#3584). No list refresh
      // either: it re-read the deleted workspace's posts over the next one's.
      leaveWorkspace(deletedId)
      setOpen(false)
      toast.success(t('deleteSuccess'))
    } catch (error) {
      // A server-side refusal is not a defect: it would file one per click.
      if (DatabaseService.workspaceErrorCode(error) === LAST_WORKSPACE) {
        setOpen(false)
        toast.error(t('deleteOnlyWorkspace'))
        return
      }
      reportHandledError(error, 'settings_page.workspace_delete')
      toast.error(t('deleteError'))
    } finally {
      setDeleting(false)
    }
  }

  return (
    <SettingsSection id="delete-workspace" title={t('deleteCta')} description={tp('deleteDescription')}>
      <SettingsCard danger>
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 px-4 py-3.5">
          <div className="flex-1 min-w-0 flex flex-col gap-0.5">
            <span className="font-sans text-[13.5px] font-medium text-ink">
              {tp('deleteRowLabel', { name: currentWorkspace.name })}
            </span>
            <span className="font-sans text-[12px] leading-[17px] text-ink-muted">
              {onlyOne ? t('deleteOnlyWorkspaceHelp') : tp('deleteRowHint')}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setConfirmText('')
              setOpen(true)
            }}
            disabled={deleting || onlyOne}
            className={flatButtonClass('neutral', 'sm', 'self-start sm:self-auto border-danger text-danger hover:bg-[#FDF2F2] hover:border-danger')}
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden />
            {t('deleteCta')}
          </button>
        </div>
      </SettingsCard>

      <AlertDialog open={open} onOpenChange={(v) => !deleting && setOpen(v)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('deleteDialogTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('deleteDialogDescription', { name: currentWorkspace.name })}</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex flex-col gap-[7px]">
            <label htmlFor="settings-ws-delete-confirm" className="font-sans text-[12.5px] font-semibold text-ink-soft">
              {t('deleteConfirmLabel', { name: currentWorkspace.name })}
            </label>
            <input
              id="settings-ws-delete-confirm"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              disabled={deleting}
              autoComplete="off"
              className={fieldInputClass}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={(e) => {
                e.preventDefault()
                void remove()
              }}
              disabled={deleting || confirmText.trim() !== currentWorkspace.name.trim()}
            >
              {deleting ? t('deleteConfirming') : t('deleteShort')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  )
}
