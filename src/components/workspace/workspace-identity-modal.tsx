'use client'

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import { Building2, Upload, X } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslations } from 'next-intl'
import { useWorkspace } from '@/contexts/workspace-context'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { CorporateButton } from '@/components/ui/corporate-button'
import { db } from '@/lib/firebase'
import { doc, getDoc, setDoc } from 'firebase/firestore'
import { DatabaseService } from '@/services/database-service'
import { StorageService } from '@/services/storage-service'
import type { BrandDNA, BrandIdentity } from '@/types/database'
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
    return false
  }
}

const stripProtocol = (raw: string): string => raw.trim().replace(/^https?:\/\//i, '')

interface WorkspaceIdentityModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function WorkspaceIdentityModal({ open, onOpenChange }: WorkspaceIdentityModalProps) {
  const { currentWorkspace, refreshData } = useWorkspace()
  const t = useTranslations('settings.workspace')

  const inputClass =
    'h-10 border-gray-200 dark:border-[#2a2a2a] dark:bg-[#0F0F0F] dark:text-[#FAFAFA] focus:border-gray-400 dark:focus:border-palette-orange/40 placeholder:text-gray-400 dark:placeholder:text-[#4B5563] rounded-none font-jetbrains text-[13px]'

  const [form, setForm] = useState({ name: '', website: '' })
  const [logoUrl, setLogoUrl] = useState<string | undefined>(undefined)
  const [logoPreview, setLogoPreview] = useState<string | null>(null)
  const [pendingFile, setPendingFile] = useState<File | null>(null)
  const [shouldDelete, setShouldDelete] = useState(false)
  const [websiteError, setWebsiteError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Hydrate form whenever the modal opens (or workspace changes while open).
  useEffect(() => {
    if (!open || !currentWorkspace) return
    let cancelled = false
    ;(async () => {
      let website = ''
      let logo: string | undefined
      try {
        const snap = await getDoc(doc(db, 'brand_dna', currentWorkspace.id))
        if (snap.exists()) {
          const data = snap.data() as BrandDNA
          website = data.brandIdentity?.website?.trim() || ''
          logo = data.brandIdentity?.branding?.logo
        }
      } catch (error) {
        console.error('[WorkspaceIdentityModal] Error loading brand DNA:', error)
      }
      if (cancelled) return
      setForm({ name: currentWorkspace.name || '', website })
      setLogoUrl(logo)
      setLogoPreview(logo || null)
      setPendingFile(null)
      setShouldDelete(false)
      setWebsiteError(null)
    })()
    return () => { cancelled = true }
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
      if (shouldDelete && logoUrl) {
        try { await StorageService.deleteWorkspaceLogo(logoUrl) } catch (err) {
          console.warn('[WorkspaceIdentityModal] Failed to delete old logo:', err)
        }
        nextLogoUrl = undefined
      } else if (pendingFile) {
        if (logoUrl) {
          try { await StorageService.deleteWorkspaceLogo(logoUrl) } catch (err) {
            console.warn('[WorkspaceIdentityModal] Failed to delete prior logo:', err)
          }
        }
        nextLogoUrl = await StorageService.uploadWorkspaceLogo(wid, pendingFile)
      }

      if (trimmedName !== currentWorkspace.name) {
        await DatabaseService.updateWorkspace(wid, { name: trimmedName })
      }

      const normalizedWebsite = stripProtocol(form.website)
      const brandRef = doc(db, 'brand_dna', wid)
      const existingSnap = await getDoc(brandRef)
      const existing = existingSnap.exists() ? (existingSnap.data() as BrandDNA) : null
      const existingIdentity: BrandIdentity = existing?.brandIdentity || {}
      const nextIdentity: BrandIdentity = {
        ...existingIdentity,
        brandName: trimmedName,
        website: normalizedWebsite,
        branding: { ...(existingIdentity.branding || {}), logo: nextLogoUrl },
      }
      await setDoc(brandRef, { workspaceId: wid, brandIdentity: nextIdentity }, { merge: true })

      setLogoUrl(nextLogoUrl)
      setLogoPreview(nextLogoUrl || null)
      setPendingFile(null)
      setShouldDelete(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
      setForm(prev => ({ ...prev, website: normalizedWebsite }))

      await refreshData()
      toast.success(t('saveSuccess'))
      onOpenChange(false)
    } catch (error) {
      console.error('[WorkspaceIdentityModal] Save failed:', error)
      toast.error(t('saveError'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px] p-0 gap-0 bg-[#FDFCF9] border-[#E5E2DC] rounded-none">
        <DialogHeader className="px-6 pt-5 pb-3 border-b border-[#E5E2DC]">
          <DialogTitle className="font-playfair text-[20px] font-bold text-[#1A1A1A] tracking-tight">
            {t('title')}
          </DialogTitle>
          <p className="text-xs text-gray-500 mt-1">{t('description')}</p>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="px-6 py-5 space-y-5 bg-white">
          <div className="space-y-1.5">
            <Label htmlFor="ws-modal-name" className="font-jetbrains text-[10px] font-semibold text-gray-500 tracking-wider uppercase">
              {t('name')}
            </Label>
            <Input
              id="ws-modal-name"
              value={form.name}
              onChange={(e) => setForm(prev => ({ ...prev, name: e.target.value }))}
              placeholder={t('namePlaceholder')}
              className={inputClass}
              maxLength={50}
              disabled={!currentWorkspace || saving}
            />
            <p className="text-xs text-gray-400">{t('nameHelp')}</p>
          </div>

          <div className="space-y-1.5">
            <Label className="font-jetbrains text-[10px] font-semibold text-gray-500 tracking-wider uppercase">
              {t('logo')}
            </Label>
            <div className="flex items-center gap-4">
              <div className="relative w-16 h-16 border border-gray-200 bg-gray-50 flex items-center justify-center overflow-hidden">
                {logoPreview ? (
                  <Image
                    src={logoPreview.includes('firebasestorage.googleapis.com')
                      ? `/api/image/proxy?url=${encodeURIComponent(logoPreview)}`
                      : logoPreview}
                    alt={t('logo')}
                    fill
                    className="object-contain p-1"
                    unoptimized
                  />
                ) : (
                  <Building2 className="w-6 h-6 text-gray-300" />
                )}
              </div>
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="border-gray-200 text-xs h-8 px-3 rounded-sm"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={saving}
                  >
                    <Upload className="w-3.5 h-3.5 mr-1.5" />
                    {logoPreview ? t('logoReplace') : t('logoUpload')}
                  </Button>
                  {logoPreview && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="border-gray-200 text-red-600 hover:text-red-700 text-xs h-8 px-3 rounded-sm"
                      onClick={handleRemove}
                      disabled={saving}
                    >
                      <X className="w-3.5 h-3.5 mr-1.5" />
                      {t('logoRemove')}
                    </Button>
                  )}
                </div>
                <p className="text-xs text-gray-400">{t('logoHelp')}</p>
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

          <div className="space-y-1.5">
            <Label htmlFor="ws-modal-website" className="font-jetbrains text-[10px] font-semibold text-gray-500 tracking-wider uppercase flex items-center gap-2">
              <span>{t('website')}</span>
              <span className="font-sans normal-case text-[10px] tracking-normal text-gray-400">
                {t('websiteOptional')}
              </span>
            </Label>
            <Input
              id="ws-modal-website"
              value={form.website}
              onChange={(e) => {
                setForm(prev => ({ ...prev, website: e.target.value }))
                if (websiteError) setWebsiteError(null)
              }}
              onBlur={(e) => {
                const v = e.target.value
                if (v && !isValidUrl(v)) setWebsiteError(t('websiteInvalid'))
              }}
              placeholder={t('websitePlaceholder')}
              className={cn(inputClass, websiteError && 'border-red-400')}
              disabled={!currentWorkspace || saving}
            />
            {websiteError ? (
              <p className="text-xs text-red-600">{websiteError}</p>
            ) : (
              <p className="text-xs text-gray-400">{t('websiteHelp')}</p>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E5E2DC]">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel
            </Button>
            <CorporateButton
              type="submit"
              disabled={!currentWorkspace || saving || !form.name.trim()}
              loading={saving}
            >
              {saving ? t('saving') : t('save')}
            </CorporateButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
