'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { reportHandledError } from '@/lib/error-reporting'
import { LAST_WORKSPACE } from '@/lib/workspace-errors'
import Image from 'next/image'
import { ChevronDown, Image as ImageIcon, Loader2, Trash2, Upload, X } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslations } from 'next-intl'
import { useRouter } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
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
import { DatabaseService } from '@/services/database-service'
import { StorageService } from '@/services/storage-service'
import { auth } from '@/lib/firebase'
import { resolveLocalZone, timezoneOptions, zoneLabel } from '@/lib/timezones'
import { cn } from '@/lib/utils'
import { WORKSPACE_NAME_MAX_LENGTH } from '@/lib/workspace-name-limit'
import { WorkspaceMembersSection } from '@/components/workspace/workspace-members-section'
import { WorkspaceApprovalsSection } from '@/components/workspace/workspace-approvals-section'
import { useWorkspaceAccess } from '@/hooks/use-workspace-access'
import { ClientLinksSection } from '@/components/workspace/client-links-section'

const MAX_LOGO_BYTES = 5 * 1024 * 1024
const ALLOWED_LOGO_MIME = ['image/png', 'image/jpeg', 'image/jpg', 'image/svg+xml', 'image/gif', 'image/webp']

const isValidUrl = (raw: string): boolean => {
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

const stripProtocol = (raw: string): string => raw.trim().replace(/^https?:\/\//i, '')

interface WorkspaceIdentityModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** A field label: mono, small caps, with an optional qualifier beside it. */
function FieldLabel({
  htmlFor,
  children,
  qualifier,
}: {
  htmlFor?: string
  children: React.ReactNode
  qualifier?: string
}) {
  return (
    <div className="flex items-center gap-1.5">
      <label
        htmlFor={htmlFor}
        className="font-sans text-[12.5px] font-semibold text-ink-soft"
      >
        {children}
      </label>
      {qualifier && (
        <span className="font-sans text-[12px] text-ink-muted">
          {qualifier}
        </span>
      )}
    </div>
  )
}

/**
 * One number about the workspace, in the strip above the danger zone.
 *
 * These are here because deleting a workspace is the last control on this
 * screen, and "34 posts, 18 files" is the only thing that answers "is this the
 * empty one I meant to delete" without leaving the dialog.
 */
function Stat({ value, label, last }: { value: string; label: string; last?: boolean }) {
  return (
    <div
      className={cn(
        'flex-1 min-w-0 flex flex-col gap-[3px] px-4 first:pl-0 last:pr-0',
        !last && 'border-r border-rule'
      )}
    >
      <span className="font-mono text-[15px] font-semibold text-ink tabular-nums truncate">
        {value}
      </span>
      <span className="font-sans text-[12.5px] font-semibold text-ink-soft truncate">
        {label}
      </span>
    </div>
  )
}

export function WorkspaceIdentityModal({ open, onOpenChange }: WorkspaceIdentityModalProps) {
  const { currentWorkspace, workspaces, setCurrentWorkspace, refreshData, scheduledPosts } =
    useWorkspace()
  const { user } = useAuth()
  const { socialAccounts } = useSocialAccounts()
  const router = useRouter()
  const t = useTranslations('settings.workspace')

  const [form, setForm] = useState({ name: '', website: '', timezone: '', tagOutboundLinks: false })
  const [logoUrl, setLogoUrl] = useState<string | undefined>(undefined)
  const [logoPreview, setLogoPreview] = useState<string | null>(null)
  const [pendingFile, setPendingFile] = useState<File | null>(null)
  const [shouldDelete, setShouldDelete] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [websiteError, setWebsiteError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteConfirmText, setDeleteConfirmText] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [mediaCount, setMediaCount] = useState<number | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const isOwner = !!(user?.uid && currentWorkspace?.ownerId === user.uid)
  // On Agency an editor sees the settings but cannot change them (the PATCH
  // answers `role_forbidden`), so the fields say so instead of failing on Save.
  const { access, refresh: refreshAccess } = useWorkspaceAccess(open)
  const readOnly = !!access && !access.canEditSettings

  // An account must always keep one workspace. Deleting the last one soft-
  // deletes everything in it and then lands the user in a brand-new empty
  // workspace, because /home sends an empty list to /workspace/new, which
  // provisions one. That reads as "delete did nothing" while the posts,
  // accounts and media are in fact gone. The list here is active-only
  // (getWorkspacesByUser filters isActive), so its length is the real count.
  const isOnlyWorkspace = workspaces.length <= 1

  // The zone the workspace was created with. Blank means it predates the
  // field, in which case the browser's own zone is the honest default to show.
  const savedTimezone = currentWorkspace?.settings?.defaultPostingSchedule?.timezone || ''
  const savedTagLinks = currentWorkspace?.settings?.tagOutboundLinks ?? false

  // Hydrate form whenever the modal opens (or workspace changes while open).
  // Source of truth is the workspace doc itself (website + logoUrl live there
  // since brand_dna was removed).
  useEffect(() => {
    if (!open || !currentWorkspace) return
    setForm({
      name: currentWorkspace.name || '',
      website: currentWorkspace.website?.trim() || '',
      timezone: savedTimezone || resolveLocalZone(),
      tagOutboundLinks: savedTagLinks,
    })
    setLogoUrl(currentWorkspace.logoUrl)
    setLogoPreview(currentWorkspace.logoUrl || null)
    setPendingFile(null)
    setShouldDelete(false)
    setWebsiteError(null)
    setDeleteOpen(false)
    setDeleteConfirmText('')
  }, [open, currentWorkspace, savedTimezone])

  // The one stat the client does not already hold. `?count=1` is an
  // aggregation, so this is a single read rather than one per file.
  useEffect(() => {
    if (!open || !currentWorkspace) return
    let cancelled = false
    const load = async () => {
      try {
        const token = await auth.currentUser?.getIdToken()
        if (!token) return
        const res = await fetch(`/api/workspace/${currentWorkspace.id}/media?count=1`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!res.ok) return
        const data = await res.json()
        if (!cancelled && typeof data.count === 'number') setMediaCount(data.count)
      } catch {
        // error-reporting: log-only — a missing number renders as "—" and the
        // dialog's actual job (editing identity) is unaffected.
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [open, currentWorkspace])

  // ~400 entries, each costing an Intl format. Only pay for it once the dialog
  // is actually open.
  const zones = useMemo(() => (open ? timezoneOptions() : []), [open])

  const createdLabel = useMemo(() => {
    const created = currentWorkspace?.createdAt
    if (!created) return '—'
    const date = created instanceof Date ? created : new Date(created)
    if (Number.isNaN(date.getTime())) return '—'
    return date.toLocaleDateString('en', { month: 'short', year: 'numeric' }).toUpperCase()
  }, [currentWorkspace?.createdAt])

  const trimmedName = form.name.trim()
  const normalizedWebsite = stripProtocol(form.website)
  const isDirty =
    !!currentWorkspace &&
    (trimmedName !== (currentWorkspace.name || '') ||
      normalizedWebsite !== stripProtocol(currentWorkspace.website || '') ||
      form.timezone !== (savedTimezone || resolveLocalZone()) ||
      form.tagOutboundLinks !== savedTagLinks ||
      !!pendingFile ||
      shouldDelete)

  const handleFileSelected = (file: File) => {
    if (!ALLOWED_LOGO_MIME.includes(file.type)) {
      toast.error(t('logoInvalidType'))
      return
    }
    if (file.size > MAX_LOGO_BYTES) {
      toast.error(t('logoTooLarge'))
      return
    }
    setPendingFile(file)
    setShouldDelete(false)
    const reader = new FileReader()
    reader.onload = () => setLogoPreview(reader.result as string)
    reader.readAsDataURL(file)
  }

  const handleRemove = () => {
    setPendingFile(null)
    setShouldDelete(true)
    setLogoPreview(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleDelete = async () => {
    if (!currentWorkspace || deleting || isOnlyWorkspace) return
    setDeleting(true)
    try {
      const deletedId = currentWorkspace.id
      await DatabaseService.deleteWorkspace(deletedId)

      const next = workspaces.find((ws) => ws.id !== deletedId) ?? null
      if (next) {
        await setCurrentWorkspace(next)
        router.push(`/workspace/${next.id}/analytics`)
      } else {
        await setCurrentWorkspace(null)
        router.push('/home')
      }
      await refreshData()

      setDeleteOpen(false)
      onOpenChange(false)
      toast.success(t('deleteSuccess'))
    } catch (error) {
      // A server-side refusal is not a defect, so it must not file an
      // $exception — it would file one per click. Only unexplained failures
      // are worth a PostHog issue.
      if (DatabaseService.workspaceErrorCode(error) === LAST_WORKSPACE) {
        setDeleteOpen(false)
        toast.error(t('deleteOnlyWorkspace'))
        return
      }
      reportHandledError(error, 'workspace_identity_modal.handle_delete');
      console.error('[WorkspaceIdentityModal] Delete failed:', error)
      toast.error(t('deleteError'))
    } finally {
      setDeleting(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!currentWorkspace) return

    if (!trimmedName) {
      toast.error(t('saveError'))
      return
    }
    if (!isValidUrl(form.website)) {
      setWebsiteError(t('websiteInvalid'))
      return
    }
    setWebsiteError(null)

    setSaving(true)
    try {
      const wid = currentWorkspace.id

      let nextLogoUrl = logoUrl
      // `logoUrl` goes out only when it changed: '' clears it, a new upload
      // replaces it, and an untouched logo is not sent at all.
      let logoEdit: string | undefined
      if (shouldDelete && logoUrl) {
        try { await StorageService.deleteWorkspaceLogo(logoUrl) } catch (err) {
          // error-reporting: log-only — this is a Firebase Storage delete, not
          // browser storage. Failing it orphans one object in the bucket; the
          // workspace record below still clears `logoUrl`, so the user sees the
          // logo removed either way.
          console.warn('[WorkspaceIdentityModal] Failed to delete old logo:', err)
        }
        nextLogoUrl = undefined
        logoEdit = ''
      } else if (pendingFile) {
        if (logoUrl) {
          try { await StorageService.deleteWorkspaceLogo(logoUrl) } catch (err) {
            // error-reporting: log-only — orphans the previous logo object; the
            // upload on the next line is what the user is waiting on.
            console.warn('[WorkspaceIdentityModal] Failed to delete prior logo:', err)
          }
        }
        nextLogoUrl = await StorageService.uploadWorkspaceLogo(wid, pendingFile)
        logoEdit = nextLogoUrl
      }

      // Settings go out per field and only when changed: the server writes
      // each by its own path, so a save cannot stamp a stale copy of the rest.
      await DatabaseService.updateWorkspace(wid, {
        name: trimmedName,
        website: normalizedWebsite,
        logoUrl: logoEdit,
        timezone: form.timezone !== savedTimezone ? form.timezone : undefined,
        tagOutboundLinks: form.tagOutboundLinks !== savedTagLinks ? form.tagOutboundLinks : undefined,
      })

      setLogoUrl(nextLogoUrl)
      setLogoPreview(nextLogoUrl || null)
      setPendingFile(null)
      setShouldDelete(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
      setForm((prev) => ({ ...prev, website: normalizedWebsite }))

      await refreshData()
      toast.success(t('saveSuccess'))
      onOpenChange(false)
    } catch (error) {
      // The server refusing the website is the form's own check, answered in
      // the field; it is not a defect, so it files no $exception.
      const code = DatabaseService.workspaceErrorCode(error)
      if (code === 'invalid_website') {
        setWebsiteError(t('websiteInvalid'))
        return
      }
      reportHandledError(error, 'workspace_identity_modal.handle_submit');
      console.error('[WorkspaceIdentityModal] Save failed:', error)
      toast.error(code === 'permission-denied' ? t('savePermissionError') : t('saveError'))
    } finally {
      setSaving(false)
    }
  }

  // Drag-and-drop on the logo square. Bonus affordance over the file picker
  // and matches what users expect from modern upload UIs.
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    const file = e.dataTransfer.files?.[0]
    if (file) handleFileSelected(file)
  }

  const proxiedPreview =
    logoPreview && logoPreview.includes('firebasestorage.googleapis.com')
      ? `/api/image/proxy?url=${encodeURIComponent(logoPreview)}`
      : logoPreview

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && !deleting && onOpenChange(next)}>
      <DialogContent
        className={cn(
          'w-[528px] max-w-[calc(100vw-2rem)] sm:max-w-[528px] max-h-[90vh] overflow-y-auto',
          'p-0 gap-0 bg-paper border-[1.5px] border-ink rounded-[4px]',
          'shadow-[0_6px_0_0_theme(colors.lift)]',
          // DialogContent always appends its own close button. The design puts
          // one in the header instead, so the built-in is hidden rather than
          // left floating over the eyebrow.
          '[&>button]:hidden'
        )}
      >
        {/* min-w-0: DialogContent is a grid, and a grid item never shrinks below
            its content, so a long client-link line would widen the whole form. */}
        <form onSubmit={handleSubmit} className="min-w-0">
          {/* Header */}
          <div className="flex items-start justify-between gap-5 px-6 py-[19px] border-b-[1.5px] border-ink">
            <div className="flex flex-col items-start gap-[7px]">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.13em] text-[#8C857D]">
                {t('eyebrow')}
              </span>
              <DialogTitle className="font-ibm-plex text-[21px] font-bold leading-none text-ink">
                {t('title')}
              </DialogTitle>
              <DialogDescription className="sr-only">{t('description')}</DialogDescription>
              {/* Which workspace this edits. The dialog can be opened from a
                  switcher listing several, and every field below is unlabelled
                  as to owner. */}
              <div className="flex items-center gap-[7px] py-1 pl-1 pr-2 bg-band rounded-[3px]">
                <span className="w-4 h-4 shrink-0 flex items-center justify-center overflow-hidden bg-flame rounded-[2px]">
                  {proxiedPreview ? (
                    <Image
                      src={proxiedPreview}
                      alt=""
                      width={16}
                      height={16}
                      className="h-full w-full object-cover"
                      unoptimized
                    />
                  ) : (
                    <span className="font-ibm-plex text-[9px] font-bold text-white">
                      {(currentWorkspace?.name || '?').charAt(0).toUpperCase()}
                    </span>
                  )}
                </span>
                <span className="font-mono text-[10px] text-ink-muted truncate max-w-[280px]">
                  {t('editingChip', { name: currentWorkspace?.name || '' })}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              disabled={saving || deleting}
              aria-label={t('close')}
              className="w-8 h-8 shrink-0 flex items-center justify-center bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] text-[#8C857D] hover:border-ink hover:text-ink transition-colors disabled:opacity-50"
            >
              <X className="w-[15px] h-[15px]" />
            </button>
          </div>

          {/* Body */}
          <div className="flex flex-col gap-5 p-6">
            {readOnly && (
              <p className="px-3 py-2.5 bg-band border border-rule rounded-[4px] font-sans text-[12.5px] text-ink-soft">
                {t('editorReadOnly')}
              </p>
            )}
            {/* Logo */}
            <div className="flex flex-wrap items-center gap-[15px]">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault()
                  setIsDragging(true)
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={readOnly ? (e) => e.preventDefault() : handleDrop}
                disabled={saving || readOnly}
                aria-label={logoPreview ? t('logoReplace') : t('logoUpload')}
                className={cn(
                  'w-[58px] h-[58px] shrink-0 flex items-center justify-center overflow-hidden rounded-[4px] transition-colors disabled:opacity-50',
                  isDragging
                    ? 'bg-flame-tint border-[1.5px] border-dashed border-flame'
                    : 'bg-band border-[1.5px] border-[#D8D3C9] hover:border-ink'
                )}
              >
                {proxiedPreview ? (
                  <Image
                    src={proxiedPreview}
                    alt=""
                    width={58}
                    height={58}
                    className="h-full w-full object-cover"
                    unoptimized
                  />
                ) : (
                  <ImageIcon className="w-5 h-5 text-[#8C857D]" />
                )}
              </button>
              <div className="flex-1 min-w-[160px] flex flex-col gap-1">
                <span className="font-sans text-[13px] font-semibold text-ink">{t('logo')}</span>
                <span className="font-sans text-[12px] text-ink-muted">{t('logoHelp')}</span>
              </div>
              <div className="flex items-center gap-2">
                {logoPreview && (
                  <button
                    type="button"
                    onClick={handleRemove}
                    disabled={saving || readOnly}
                    className="flex items-center gap-[7px] px-3.5 py-[9px] bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] font-sans text-[12px] font-semibold text-ink-soft hover:border-danger hover:text-danger transition-colors disabled:opacity-50"
                  >
                    <X className="w-[13px] h-[13px]" />
                    {t('logoRemove')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={saving || readOnly}
                  className="flex items-center gap-[7px] px-3.5 py-[9px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[12px] font-semibold text-ink hover:bg-band transition-colors disabled:opacity-50"
                >
                  <Upload className="w-[13px] h-[13px]" />
                  {logoPreview ? t('logoReplace') : t('logoUploadShort')}
                </button>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept={ALLOWED_LOGO_MIME.join(',')}
                className="sr-only"
                tabIndex={-1}
                aria-label={t('logoUploadShort')}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) handleFileSelected(file)
                }}
              />
            </div>

            {/* Name — the one raised field, because it is the only one the app
                cannot fill in for you. */}
            <div className="flex flex-col gap-[7px]">
              <FieldLabel htmlFor="ws-modal-name">{t('name')}</FieldLabel>
              <input
                id="ws-modal-name"
                type="text"
                value={form.name}
                onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                placeholder={t('namePlaceholder')}
                maxLength={WORKSPACE_NAME_MAX_LENGTH}
                disabled={!currentWorkspace || saving || readOnly}
                className="w-full px-[13px] py-[11px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[14px] text-ink placeholder:text-ink-faint caret-flame focus:outline-none focus:ring-2 focus:ring-flame/25 disabled:opacity-50"
              />
              <p className="font-sans text-[11.5px] leading-[17px] text-ink-muted">
                {t('nameHelp')}
              </p>
            </div>

            {/* Website */}
            <div className="flex flex-col gap-[7px]">
              <FieldLabel htmlFor="ws-modal-website" qualifier={t('websiteOptional')}>
                {t('website')}
              </FieldLabel>
              <div
                className={cn(
                  'flex items-center gap-[9px] px-[13px] py-[11px] bg-paper border-[1.5px] rounded-[4px] transition-colors',
                  websiteError ? 'border-danger' : 'border-[#D8D3C9] focus-within:border-ink'
                )}
              >
                <span className="shrink-0 font-mono text-[12px] text-ink-muted">https://</span>
                <input
                  id="ws-modal-website"
                  type="text"
                  value={form.website}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, website: stripProtocol(e.target.value) }))
                    if (websiteError) setWebsiteError(null)
                  }}
                  onBlur={(e) => {
                    const v = e.target.value
                    if (v && !isValidUrl(v)) setWebsiteError(t('websiteInvalid'))
                  }}
                  placeholder={t('websitePlaceholder')}
                  inputMode="url"
                  disabled={!currentWorkspace || saving || readOnly}
                  className="w-full bg-transparent font-sans text-[14px] text-ink placeholder:text-ink-faint focus:outline-none disabled:opacity-50"
                />
              </div>
              <p
                className={cn(
                  'font-sans text-[11.5px] leading-[17px]',
                  websiteError ? 'text-danger' : 'text-ink-muted'
                )}
              >
                {websiteError || t('websiteHelp')}
              </p>
            </div>

            {/* Link tagging. Directly under the website, because that field is
                what defines "our own links" — and the toggle does nothing
                without it, which is why it disables itself when it is blank. */}
            <div className="flex flex-col gap-[7px]">
              <label
                htmlFor="ws-modal-tag-links"
                className={cn(
                  'flex items-start gap-[11px] cursor-pointer',
                  (!form.website || saving || readOnly) && 'opacity-50 cursor-not-allowed'
                )}
              >
                <input
                  id="ws-modal-tag-links"
                  type="checkbox"
                  checked={form.tagOutboundLinks}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, tagOutboundLinks: e.target.checked }))
                  }
                  disabled={!currentWorkspace || saving || readOnly || !form.website}
                  className="mt-[3px] w-[15px] h-[15px] shrink-0 accent-flame cursor-pointer disabled:cursor-not-allowed"
                />
                <span className="flex flex-col gap-[3px]">
                  <span className="font-sans text-[14px] text-ink">{t('tagLinksLabel')}</span>
                  <span className="font-sans text-[11.5px] leading-[17px] text-ink-muted">
                    {form.website ? t('tagLinksHelp') : t('tagLinksNeedsWebsite')}
                  </span>
                </span>
              </label>
            </div>

            {/* Timezone — set at creation and, until now, nowhere afterwards.
                Every scheduled post on this workspace is read in it. */}
            <div className="flex flex-col gap-[7px]">
              <FieldLabel htmlFor="ws-modal-timezone">{t('timezoneLabel')}</FieldLabel>
              <div className="relative">
                <select
                  id="ws-modal-timezone"
                  value={form.timezone}
                  onChange={(e) => setForm((prev) => ({ ...prev, timezone: e.target.value }))}
                  disabled={!currentWorkspace || saving || readOnly}
                  className="w-full appearance-none px-[13px] py-[11px] pr-10 bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] font-sans text-[14px] text-ink focus:outline-none focus:border-ink transition-colors disabled:opacity-50"
                >
                  {/* A zone the runtime cannot enumerate still has to render as
                      the current value rather than silently becoming another. */}
                  {form.timezone && !zones.some((zone) => zone.id === form.timezone) && (
                    <option value={form.timezone}>{zoneLabel(form.timezone)}</option>
                  )}
                  {zones.map((zone) => (
                    <option key={zone.id} value={zone.id}>
                      {zone.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-[13px] top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#8C857D]" />
              </div>
              <p className="font-sans text-[11.5px] leading-[17px] text-ink-muted">
                {t('timezoneHelp')}
              </p>
            </div>

            {open && (
              <>
                {/* Approvals sit right above the team they hold back. */}
                {access && (access.approvalsOn || access.canEditSettings) && (
                  <>
                    <div className="h-px w-full bg-rule" />
                    <WorkspaceApprovalsSection access={access} onChanged={refreshAccess} />
                  </>
                )}
                <ClientLinksSection />
                <div className="h-px w-full bg-rule" />
                <WorkspaceMembersSection />
              </>
            )}

            <div className="h-px w-full bg-rule" />

            {/* What is in here, for the decision below */}
            <div className="flex items-center">
              <Stat value={String(socialAccounts.length)} label={t('statAccounts')} />
              <Stat value={String(scheduledPosts.length)} label={t('statPosts')} />
              <Stat
                value={mediaCount === null ? '—' : String(mediaCount)}
                label={t('statMedia')}
              />
              <Stat value={createdLabel} label={t('statCreated')} last />
            </div>

            {/* Danger zone — only owners see it. */}
            {isOwner && (
              <>
                <div className="h-px w-full bg-rule" />
                <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-[14px] bg-paper border border-danger rounded-[4px]">
                  <div className="flex-1 min-w-[200px] flex flex-col gap-[3px]">
                    <span className="font-sans text-[13px] font-semibold text-ink">
                      {t('deleteCta')}
                    </span>
                    <span className="font-sans text-[12px] leading-[17px] text-ink-muted">
                      {isOnlyWorkspace ? t('deleteOnlyWorkspaceHelp') : t('deleteHelp')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDeleteOpen(true)}
                    disabled={saving || deleting || isOnlyWorkspace}
                    title={isOnlyWorkspace ? t('deleteOnlyWorkspaceHelp') : undefined}
                    className={
                      isOnlyWorkspace
                        ? 'flex items-center gap-[7px] px-3.5 py-[9px] bg-paper border-[1.5px] border-danger rounded-[4px] font-sans text-[12px] font-semibold text-danger opacity-50 cursor-not-allowed'
                        : 'flex items-center gap-[7px] px-3.5 py-[9px] bg-paper border-[1.5px] border-danger rounded-[4px] font-sans text-[12px] font-semibold text-danger hover:bg-danger hover:text-white transition-colors disabled:opacity-50 group'
                    }
                  >
                    <Trash2
                      className={
                        isOnlyWorkspace
                          ? 'w-[13px] h-[13px] text-danger'
                          : 'w-[13px] h-[13px] text-danger group-hover:text-white'
                      }
                    />
                    {t('deleteShort')}
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-[15px] bg-band border-t-[1.5px] border-ink">
            {/* Says whether Save has anything to do, so the button is never the
                only way to find out. */}
            <span className="flex items-center gap-2">
              {isDirty && <span className="w-[7px] h-[7px] shrink-0 rounded-full bg-flame" />}
              <span className="font-sans text-[12.5px] text-ink-soft">
                {isDirty ? t('unsaved') : t('saved')}
              </span>
            </span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                disabled={saving}
                className="px-[17px] py-[11px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[13px] font-semibold text-ink hover:bg-band transition-colors disabled:opacity-50"
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                disabled={!currentWorkspace || saving || readOnly || !trimmedName || !isDirty}
                className="flex items-center gap-2 px-[18px] py-[11px] bg-flame border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[13px] font-semibold text-white transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saving ? t('saving') : t('save')}
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              </button>
            </div>
          </div>
        </form>

        <AlertDialog open={deleteOpen} onOpenChange={(v) => !deleting && setDeleteOpen(v)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {t('deleteDialogTitle')}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {t('deleteDialogDescription', { name: currentWorkspace?.name ?? '' })}
              </AlertDialogDescription>
            </AlertDialogHeader>

            <div className="flex flex-col gap-[7px]">
              <FieldLabel htmlFor="ws-delete-confirm">
                {t('deleteConfirmLabel', { name: currentWorkspace?.name ?? '' })}
              </FieldLabel>
              <input
                id="ws-delete-confirm"
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                disabled={deleting}
                autoComplete="off"
                className="w-full px-[13px] py-[11px] bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] font-sans text-[14px] text-ink caret-flame focus:outline-none focus:border-ink transition-colors disabled:opacity-50"
              />
            </div>

            <AlertDialogFooter>
              <AlertDialogCancel disabled={deleting}>
                {t('cancel')}
              </AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={(e) => {
                  e.preventDefault()
                  handleDelete()
                }}
                disabled={
                  deleting ||
                  !currentWorkspace ||
                  deleteConfirmText.trim() !== (currentWorkspace?.name ?? '').trim()
                }
              >
                {deleting ? t('deleteConfirming') : t('deleteShort')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  )
}
