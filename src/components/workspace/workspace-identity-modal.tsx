'use client'

import { useEffect, useRef, useState } from 'react'
import { reportHandledError } from '@/lib/error-reporting';
import Image from 'next/image'
import { AlertTriangle, Building2, Loader2, Trash2, Upload, X } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslations } from 'next-intl'
import { useRouter } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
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
import { cn } from '@/lib/utils'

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

// Shared input class — flat, warm, focus state in orange to match the rest of
// the Antwork chrome (consent screen, top bar, etc.).
const inputClass =
  'w-full h-11 px-3 bg-[#FDFCF9] border border-[#E5E2DC] text-[14px] text-[#1A1A1A] font-sans placeholder:text-[#999999] focus:outline-none focus:border-[#1A1A1A] transition-colors disabled:opacity-50'

export function WorkspaceIdentityModal({ open, onOpenChange }: WorkspaceIdentityModalProps) {
  const { currentWorkspace, workspaces, setCurrentWorkspace, refreshData } = useWorkspace()
  const { user } = useAuth()
  const router = useRouter()
  const t = useTranslations('settings.workspace')

  const [form, setForm] = useState({ name: '', website: '' })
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
  const fileInputRef = useRef<HTMLInputElement>(null)

  const isOwner = !!(user?.uid && currentWorkspace?.ownerId === user.uid)

  // Hydrate form whenever the modal opens (or workspace changes while open).
  // Source of truth is the workspace doc itself (website + logoUrl live there
  // since brand_dna was removed).
  useEffect(() => {
    if (!open || !currentWorkspace) return
    setForm({
      name: currentWorkspace.name || '',
      website: currentWorkspace.website?.trim() || '',
    })
    setLogoUrl(currentWorkspace.logoUrl)
    setLogoPreview(currentWorkspace.logoUrl || null)
    setPendingFile(null)
    setShouldDelete(false)
    setWebsiteError(null)
    setDeleteOpen(false)
    setDeleteConfirmText('')
  }, [open, currentWorkspace])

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
    if (!currentWorkspace || deleting) return
    setDeleting(true)
    try {
      const deletedId = currentWorkspace.id
      await DatabaseService.deleteWorkspace(deletedId)

      const next = workspaces.find((ws) => ws.id !== deletedId) ?? null
      if (next) {
        await setCurrentWorkspace(next)
        router.push(`/workspace/${next.id}/dashboard`)
      } else {
        await setCurrentWorkspace(null)
        router.push('/home')
      }
      await refreshData()

      setDeleteOpen(false)
      onOpenChange(false)
      toast.success(t('deleteSuccess'))
    } catch (error) {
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

    const trimmedName = form.name.trim()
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
      // Only the explicit-removal case needs a Firestore field delete; the
      // "never had a logo, not touching it" case must not send `logoUrl` at
      // all (DatabaseService.updateWorkspace drops plain `undefined`s).
      const deleteFields: 'logoUrl'[] = []
      if (shouldDelete && logoUrl) {
        try { await StorageService.deleteWorkspaceLogo(logoUrl) } catch (err) {
          // error-reporting: log-only — this is a Firebase Storage delete, not
          // browser storage. Failing it orphans one object in the bucket; the
          // workspace record below still clears `logoUrl`, so the user sees the
          // logo removed either way.
          console.warn('[WorkspaceIdentityModal] Failed to delete old logo:', err)
        }
        nextLogoUrl = undefined
        deleteFields.push('logoUrl')
      } else if (pendingFile) {
        if (logoUrl) {
          try { await StorageService.deleteWorkspaceLogo(logoUrl) } catch (err) {
            // error-reporting: log-only — orphans the previous logo object; the
            // upload on the next line is what the user is waiting on.
            console.warn('[WorkspaceIdentityModal] Failed to delete prior logo:', err)
          }
        }
        nextLogoUrl = await StorageService.uploadWorkspaceLogo(wid, pendingFile)
      }

      const normalizedWebsite = stripProtocol(form.website)
      await DatabaseService.updateWorkspace(
        wid,
        {
          name: trimmedName,
          website: normalizedWebsite,
          logoUrl: nextLogoUrl,
        },
        deleteFields
      )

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
      reportHandledError(error, 'workspace_identity_modal.handle_submit');
      console.error('[WorkspaceIdentityModal] Save failed:', error)
      const isPermissionError =
        typeof error === 'object' && error !== null && 'code' in error &&
        (error as { code?: string }).code === 'permission-denied'
      toast.error(isPermissionError ? t('savePermissionError') : t('saveError'))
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[540px] p-0 gap-0 bg-[#FDFCF9] border border-[#E5E2DC] rounded-none overflow-hidden">
        {/* Header */}
        <DialogHeader className="relative px-7 pt-7 pb-6 border-b border-[#E5E2DC] space-y-2 text-left">
          <span className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#FF6D1F] to-transparent" />
          <div className="flex items-center gap-2.5">
            <span className="w-5 h-px bg-[#FF6D1F]" />
            <span className="font-sans text-[10px] font-bold tracking-[0.25em] uppercase text-[#FF6D1F]">
              Workspace identity
            </span>
          </div>
          <DialogTitle className="text-[26px] font-semibold text-[#1A1A1A] tracking-[-0.01em] leading-[1.1]">
            {currentWorkspace?.name || t('title')}
          </DialogTitle>
          <p className="font-sans text-[13px] text-[#555555] leading-[1.55] max-w-[440px]">
            {t('description')}
          </p>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col">
          <div className="px-7 py-6 space-y-6">
            {/* Workspace name */}
            <div className="space-y-1.5">
              <label
                htmlFor="ws-modal-name"
                className="block font-sans text-[12.5px] font-semibold text-[#1A1A1A]"
              >
                {t('name')}
              </label>
              <input
                id="ws-modal-name"
                type="text"
                value={form.name}
                onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                placeholder={t('namePlaceholder')}
                className={inputClass}
                maxLength={50}
                disabled={!currentWorkspace || saving}
              />
              <p className="font-sans text-[11.5px] text-[#777777]">{t('nameHelp')}</p>
            </div>

            {/* Logo */}
            <div className="space-y-1.5">
              <label className="block font-sans text-[12.5px] font-semibold text-[#1A1A1A]">
                {t('logo')}
              </label>
              <div className="flex items-stretch gap-4 p-4 bg-[#FAF7F1] border border-[#E5E2DC]">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault()
                    setIsDragging(true)
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDrop}
                  disabled={saving}
                  className={cn(
                    'relative w-24 h-24 flex items-center justify-center overflow-hidden transition-colors shrink-0 group',
                    isDragging
                      ? 'bg-[#FFF7F2] border-2 border-dashed border-[#FF6D1F]'
                      : 'bg-[#FDFCF9] border border-[#E5E2DC] hover:border-[#1A1A1A]'
                  )}
                  aria-label={logoPreview ? t('logoReplace') : t('logoUpload')}
                >
                  {logoPreview ? (
                    <Image
                      src={
                        logoPreview.includes('firebasestorage.googleapis.com')
                          ? `/api/image/proxy?url=${encodeURIComponent(logoPreview)}`
                          : logoPreview
                      }
                      alt={t('logo')}
                      fill
                      className="object-contain p-2"
                      unoptimized
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-1 text-[#C4BFB6] group-hover:text-[#FF6D1F] transition-colors">
                      <Building2 className="w-6 h-6" strokeWidth={1.5} />
                      <span className="font-sans text-[10px] font-semibold tracking-wider uppercase">
                        Drop here
                      </span>
                    </div>
                  )}
                </button>
                <div className="flex-1 min-w-0 flex flex-col justify-between">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#E5E2DC] bg-[#FDFCF9] text-[#1A1A1A] font-sans text-[12px] font-semibold tracking-[0.05em] uppercase hover:border-[#1A1A1A] hover:bg-[#FAF7F1] transition-colors disabled:opacity-50"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {logoPreview ? t('logoReplace') : t('logoUpload')}
                    </button>
                    {logoPreview && (
                      <button
                        type="button"
                        onClick={handleRemove}
                        disabled={saving}
                        className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#F5C2C2] bg-[#FDFCF9] text-[#B91C1C] font-sans text-[12px] font-semibold tracking-[0.05em] uppercase hover:bg-[#FDF2F2] transition-colors disabled:opacity-50"
                      >
                        <X className="w-3.5 h-3.5" />
                        {t('logoRemove')}
                      </button>
                    )}
                  </div>
                  <p className="font-sans text-[11.5px] text-[#777777] leading-[1.5]">
                    {t('logoHelp')}
                  </p>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ALLOWED_LOGO_MIME.join(',')}
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) handleFileSelected(file)
                  }}
                />
              </div>
            </div>

            {/* Website */}
            <div className="space-y-1.5">
              <label
                htmlFor="ws-modal-website"
                className="font-sans text-[12.5px] font-semibold text-[#1A1A1A] flex items-baseline gap-2"
              >
                <span>{t('website')}</span>
                <span className="font-normal text-[11px] text-[#999999]">
                  {t('websiteOptional')}
                </span>
              </label>
              <input
                id="ws-modal-website"
                type="text"
                value={form.website}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, website: e.target.value }))
                  if (websiteError) setWebsiteError(null)
                }}
                onBlur={(e) => {
                  const v = e.target.value
                  if (v && !isValidUrl(v)) setWebsiteError(t('websiteInvalid'))
                }}
                placeholder={t('websitePlaceholder')}
                className={cn(inputClass, websiteError && 'border-[#B91C1C] focus:border-[#B91C1C]')}
                disabled={!currentWorkspace || saving}
              />
              {websiteError ? (
                <p className="font-sans text-[11.5px] text-[#B91C1C]">{websiteError}</p>
              ) : (
                <p className="font-sans text-[11.5px] text-[#777777]">{t('websiteHelp')}</p>
              )}
            </div>

            {/* Danger zone — only owners see it. Distinct card so the visual
                weight matches the consequence. */}
            {isOwner && (
              <div className="pt-2">
                <div className="p-4 bg-[#FDF2F2] border border-[#F5C2C2] space-y-3">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 text-[#B91C1C]" strokeWidth={2.25} />
                    <span className="font-sans text-[10px] font-bold tracking-[0.25em] uppercase text-[#B91C1C]">
                      {t('dangerZone')}
                    </span>
                  </div>
                  <p className="font-sans text-[12.5px] text-[#1A1A1A] leading-[1.55]">
                    {t('deleteHelp')}
                  </p>
                  <button
                    type="button"
                    onClick={() => setDeleteOpen(true)}
                    disabled={saving || deleting}
                    className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#F5C2C2] bg-[#FDFCF9] text-[#B91C1C] font-sans text-[12px] font-semibold tracking-[0.05em] uppercase hover:bg-[#B91C1C] hover:text-[#FDFCF9] hover:border-[#B91C1C] transition-colors disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {t('deleteCta')}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-2 px-7 py-4 border-t border-[#E5E2DC] bg-[#FAF7F1]">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              disabled={saving}
              className="px-4 h-10 border border-[#E5E2DC] bg-[#FDFCF9] text-[#1A1A1A] font-sans text-[12px] font-semibold tracking-[0.05em] uppercase hover:border-[#1A1A1A] hover:bg-[#FAF7F1] transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!currentWorkspace || saving || !form.name.trim()}
              className="inline-flex items-center justify-center gap-2 px-5 h-10 bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[12px] font-bold tracking-[0.05em] uppercase hover:bg-[#FF6D1F] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  {t('saving')}
                </>
              ) : (
                t('save')
              )}
            </button>
          </div>
        </form>

        <AlertDialog open={deleteOpen} onOpenChange={(v) => !deleting && setDeleteOpen(v)}>
          <AlertDialogContent className="rounded-none bg-[#FDFCF9] border border-[#E5E2DC]">
            <AlertDialogHeader>
              <AlertDialogTitle className="text-[20px] font-semibold text-[#1A1A1A]">
                {t('deleteDialogTitle')}
              </AlertDialogTitle>
              <AlertDialogDescription className="font-sans text-[13px] text-[#555555] leading-[1.55]">
                {t('deleteDialogDescription', { name: currentWorkspace?.name ?? '' })}
              </AlertDialogDescription>
            </AlertDialogHeader>

            <div className="space-y-1.5">
              <label
                htmlFor="ws-delete-confirm"
                className="block font-sans text-[12px] font-semibold text-[#1A1A1A]"
              >
                {t('deleteConfirmLabel', { name: currentWorkspace?.name ?? '' })}
              </label>
              <input
                id="ws-delete-confirm"
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                className={inputClass}
                disabled={deleting}
                autoComplete="off"
              />
            </div>

            <AlertDialogFooter className="gap-2">
              <AlertDialogCancel
                disabled={deleting}
                className="rounded-none border-[#E5E2DC] bg-[#FDFCF9] text-[#1A1A1A] font-sans text-[12px] font-semibold tracking-[0.05em] uppercase hover:bg-[#FAF7F1] hover:border-[#1A1A1A]"
              >
                Cancel
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault()
                  handleDelete()
                }}
                disabled={
                  deleting ||
                  !currentWorkspace ||
                  deleteConfirmText.trim() !== (currentWorkspace?.name ?? '').trim()
                }
                className="rounded-none bg-[#B91C1C] text-[#FDFCF9] font-sans text-[12px] font-semibold tracking-[0.05em] uppercase hover:bg-[#991616]"
              >
                {deleting ? t('deleteConfirming') : t('deleteCta')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  )
}
