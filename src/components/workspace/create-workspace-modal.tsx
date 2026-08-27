'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { ArrowRight, Image as ImageIcon, Info, Loader2, Upload, X } from 'lucide-react'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { StorageService } from '@/services/storage-service'
import { DatabaseService } from '@/services/database-service'
import { reportHandledError } from '@/lib/error-reporting'
import { cn } from '@/lib/utils'

const MAX_LOGO_BYTES = 5 * 1024 * 1024
const ALLOWED_LOGO_MIME = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/svg+xml',
  'image/gif',
  'image/webp',
]

/** Same predicate the identity modal uses, so edit and create agree. */
function isValidUrl(raw: string): boolean {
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

const stripProtocol = (raw: string) => raw.trim().replace(/^https?:\/\//i, '')

/**
 * Every IANA zone the runtime knows, each labelled with its current offset.
 *
 * Built once and lazily: the list is ~400 entries and each label costs an Intl
 * format, which is not something to pay on a render that may never open the
 * modal.
 */
let zoneCache: Array<{ id: string; label: string }> | null = null

/**
 * `Intl.supportedValuesOf` is not in this project's TS lib target, and widening
 * the target to reach one function is a bigger change than naming it here.
 */
type IntlWithSupportedValues = typeof Intl & {
  supportedValuesOf?: (key: 'timeZone') => string[]
}

function timezoneOptions(): Array<{ id: string; label: string }> {
  if (zoneCache) return zoneCache

  const enumerate = (Intl as IntlWithSupportedValues).supportedValuesOf
  const supported =
    typeof enumerate === 'function'
      ? enumerate('timeZone')
      : // A runtime without the enumeration still gets the zone it is in, which
        // is the one nearly everybody wants.
        [resolveLocalZone()]

  const built = supported.map((id: string) => {
    try {
      const parts = new Intl.DateTimeFormat('en', {
        timeZone: id,
        timeZoneName: 'shortOffset',
      }).formatToParts(new Date())
      const offset = parts.find((part) => part.type === 'timeZoneName')?.value
      return { id, label: offset ? `${id} · ${offset}` : id }
    } catch {
      // error-reporting: log-only — a zone the formatter rejects still belongs
      // in the list under its own name.
      return { id, label: id }
    }
  })

  zoneCache = built
  return built
}

function resolveLocalZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    // error-reporting: log-only — UTC is a correct answer, just not a local one.
    return 'UTC'
  }
}

/**
 * Creating a workspace asks first.
 *
 * It used to not ask at all: the switcher's "Create workspace" pushed to
 * `/workspace/new`, a page whose only job is to POST on mount. So the click
 * produced a workspace called "Workspace 3" with no name, no website and no
 * timezone, and no screen in between where any of that could be said. Worse,
 * the page's re-entry guard was a `useRef`, which a remount re-creates — so a
 * double mount created the workspace twice.
 *
 * Nothing is written until Create is pressed.
 */
export function CreateWorkspaceModal({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const t = useTranslations('workspace.create')
  const { user } = useAuth()
  const { refreshData } = useWorkspace()

  const [name, setName] = React.useState('')
  const [website, setWebsite] = React.useState('')
  const [timezone, setTimezone] = React.useState('UTC')
  const [logoFile, setLogoFile] = React.useState<File | null>(null)
  const [logoPreview, setLogoPreview] = React.useState<string | null>(null)
  const [submitting, setSubmitting] = React.useState(false)
  const fileInputRef = React.useRef<HTMLInputElement>(null)

  // Reset on open rather than on close, so a failed attempt keeps what was
  // typed while the next deliberate open starts clean. The zone is resolved
  // here and not at module scope: the server's zone is not the reader's, and
  // reading it during render is a hydration mismatch.
  React.useEffect(() => {
    if (!open) return
    setName('')
    setWebsite('')
    setTimezone(resolveLocalZone())
    setLogoFile(null)
    setLogoPreview(null)
    setSubmitting(false)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }, [open])

  const websiteInvalid = website.trim().length > 0 && !isValidUrl(website)
  const canSubmit = name.trim().length > 0 && !websiteInvalid && !submitting

  const handleLogoPicked = (file: File) => {
    if (!ALLOWED_LOGO_MIME.includes(file.type)) {
      toast.error(t('logoInvalidType'))
      return
    }
    if (file.size > MAX_LOGO_BYTES) {
      toast.error(t('logoTooLarge'))
      return
    }
    setLogoFile(file)
    const reader = new FileReader()
    reader.onload = () => setLogoPreview(reader.result as string)
    reader.readAsDataURL(file)
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!canSubmit || !user?.uid) return

    setSubmitting(true)
    try {
      const token = await user.getIdToken()
      const response = await fetch('/api/workspaces', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: name.trim(),
          website: website.trim() ? `https://${stripProtocol(website)}` : undefined,
          settings: { defaultPostingSchedule: { timezone, preferredTimes: [] } },
        }),
      })

      // error-reporting: log-only — the throw below carries the failure; this
      // only decides whether we can name a reason in it.
      const data = await response.json().catch(() => ({}))
      if (!response.ok || !data.workspaceId) {
        throw new Error(data.error || 'Failed to create workspace')
      }

      // After creation, because the upload path is keyed by workspace id. A
      // failure here loses the logo, not the workspace — which is why it is
      // caught separately and only warns.
      if (logoFile) {
        try {
          const logoUrl = await StorageService.uploadWorkspaceLogo(data.workspaceId, logoFile)
          await DatabaseService.updateWorkspace(data.workspaceId, { logoUrl })
        } catch (error) {
          reportHandledError(error, 'create_workspace_modal.logo')
          toast.warning(t('logoFailed'))
        }
      }

      await refreshData()
      toast.success(t('created', { name: name.trim() }))
      onOpenChange(false)
      // A full load, not a client push: the workspace context, the sidebar and
      // every page below it are keyed off the id in the URL.
      window.location.href = `/workspace/${data.workspaceId}/connections`
    } catch (error) {
      // Reported: the user pressed Create and nothing exists; the toast cannot
      // say why.
      reportHandledError(error, 'create_workspace_modal.create')
      toast.error(t('failed'))
      setSubmitting(false)
    }
  }

  const zones = React.useMemo(() => (open ? timezoneOptions() : []), [open])

  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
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
        <form onSubmit={handleSubmit}>
          {/* Header */}
          <div className="flex items-start justify-between gap-5 px-6 py-[19px] border-b-[1.5px] border-ink">
            <div className="flex flex-col gap-[5px]">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.13em] text-[#8C857D]">
                {t('eyebrow')}
              </span>
              <DialogTitle className="font-sans text-[21px] font-bold leading-none text-ink">
                {t('title')}
              </DialogTitle>
              <DialogDescription className="sr-only">{t('description')}</DialogDescription>
            </div>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
              aria-label={t('close')}
              className="w-8 h-8 shrink-0 flex items-center justify-center bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] text-[#8C857D] hover:border-ink hover:text-ink transition-colors disabled:opacity-50"
            >
              <X className="w-[15px] h-[15px]" />
            </button>
          </div>

          {/* Body */}
          <div className="flex flex-col gap-5 p-6">
            {/* Logo */}
            <div className="flex flex-wrap items-center gap-[15px]">
              <div className="w-[58px] h-[58px] shrink-0 flex items-center justify-center overflow-hidden bg-band border-[1.5px] border-[#D8D3C9] rounded-[4px]">
                {logoPreview ? (
                  <Image
                    src={logoPreview}
                    alt=""
                    width={58}
                    height={58}
                    className="h-full w-full object-cover"
                    unoptimized
                  />
                ) : (
                  <ImageIcon className="w-5 h-5 text-[#8C857D]" />
                )}
              </div>
              <div className="flex-1 min-w-[160px] flex flex-col gap-1">
                <span className="font-sans text-[13px] font-semibold text-ink">
                  {t('logoLabel')}
                </span>
                <span className="font-sans text-[12px] text-ink-muted">{t('logoHint')}</span>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={submitting}
                className="flex items-center gap-[7px] px-3.5 py-[9px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[12px] font-semibold text-ink hover:bg-band transition-colors disabled:opacity-50"
              >
                <Upload className="w-[13px] h-[13px]" />
                {t('logoUpload')}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept={ALLOWED_LOGO_MIME.join(',')}
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) handleLogoPicked(file)
                }}
              />
            </div>

            <div className="h-px w-full bg-rule" />

            {/* Name */}
            <div className="flex flex-col gap-[7px]">
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="workspace-name"
                  className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8C857D]"
                >
                  {t('nameLabel')}
                </label>
                <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.08em] text-flame">
                  {t('required')}
                </span>
              </div>
              {/* The one raised field on the form: this is the only answer the
                  page cannot supply for you. */}
              <input
                id="workspace-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={submitting}
                autoFocus
                maxLength={60}
                placeholder={t('namePlaceholder')}
                className="w-full px-3 py-[11px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[14px] text-ink placeholder:text-ink-faint caret-flame focus:outline-none focus:ring-2 focus:ring-flame/25 disabled:opacity-50"
              />
              <p className="font-sans text-[11px] leading-4 text-ink-muted">{t('nameHint')}</p>
            </div>

            {/* Website */}
            <div className="flex flex-col gap-[7px]">
              <label
                htmlFor="workspace-website"
                className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8C857D]"
              >
                {t('websiteLabel')}
              </label>
              <div
                className={cn(
                  'flex items-center gap-[9px] px-3 py-[11px] bg-paper border-[1.5px] rounded-[4px] transition-colors',
                  websiteInvalid ? 'border-danger' : 'border-[#D8D3C9] focus-within:border-ink'
                )}
              >
                <span className="shrink-0 font-mono text-[12px] text-ink-muted">https://</span>
                <input
                  id="workspace-website"
                  value={website}
                  onChange={(e) => setWebsite(stripProtocol(e.target.value))}
                  disabled={submitting}
                  inputMode="url"
                  placeholder={t('websitePlaceholder')}
                  className="w-full bg-transparent font-sans text-[14px] text-ink placeholder:text-ink-faint focus:outline-none disabled:opacity-50"
                />
              </div>
              <p
                className={cn(
                  'font-sans text-[11px] leading-4',
                  websiteInvalid ? 'text-danger' : 'text-ink-muted'
                )}
              >
                {websiteInvalid ? t('websiteInvalid') : t('websiteHint')}
              </p>
            </div>

            {/* Timezone */}
            <div className="flex flex-col gap-[7px]">
              <label
                htmlFor="workspace-timezone"
                className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8C857D]"
              >
                {t('timezoneLabel')}
              </label>
              <select
                id="workspace-timezone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                disabled={submitting}
                className="w-full px-3 py-[11px] bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] font-sans text-[14px] text-ink focus:outline-none focus:border-ink transition-colors disabled:opacity-50"
              >
                {zones.map((zone) => (
                  <option key={zone.id} value={zone.id}>
                    {zone.label}
                  </option>
                ))}
              </select>
              <p className="font-sans text-[11px] leading-4 text-ink-muted">{t('timezoneHint')}</p>
            </div>

            {/* What a workspace costs, said before the button rather than after */}
            <div className="flex items-start gap-[11px] px-[15px] py-[13px] bg-flame-tint border border-[#D8D3C9] rounded-[4px]">
              <Info className="w-[15px] h-[15px] shrink-0 mt-px text-flame" />
              <div className="flex flex-col gap-[3px]">
                <span className="font-sans text-[13px] font-semibold text-ink">
                  {t('billingTitle')}
                </span>
                <span className="font-sans text-[12px] leading-[18px] text-ink-soft">
                  {t('billingBody')}
                </span>
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 bg-band border-t-[1.5px] border-ink">
            <span className="font-sans text-[12px] text-ink-muted">{t('footerNote')}</span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                disabled={submitting}
                className="px-[17px] py-[11px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[13px] font-semibold text-ink hover:bg-band transition-colors disabled:opacity-50"
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                disabled={!canSubmit}
                className="flex items-center gap-2 px-[18px] py-[11px] bg-flame border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[13px] font-semibold text-white transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {submitting ? t('creating') : t('submit')}
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ArrowRight className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
