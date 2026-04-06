'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { useParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import Image from 'next/image'
import {
  Globe,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Sparkles,
  ImageIcon,
} from 'lucide-react'
import { validateWebsiteFormat, extractDomain, isValidDomainFormat, normalizeWebsiteUrl } from '@/lib/website-validation'
import { localeConfig, locales } from '@/i18n/config'

export interface WorkspaceSetupResult {
  workspaceName: string
  website?: string
  language: string
  logoFile?: File
}

interface WorkspaceSetupFormProps {
  onSubmit: (result: WorkspaceSetupResult) => void | Promise<void>
  submitLabel?: string
  initialWebsite?: string
  initialName?: string
  className?: string
}

export function WorkspaceSetupForm({
  onSubmit,
  submitLabel,
  initialWebsite = '',
  initialName = '',
  className = '',
}: WorkspaceSetupFormProps) {
  const params = useParams()
  const locale = (params.locale as string) || 'en'
  const t = useTranslations('workspaceSetupForm')

  // Form state
  const [workspaceName, setWorkspaceName] = useState(initialName)
  const [website, setWebsite] = useState(initialWebsite)
  const [language, setLanguage] = useState(locale)
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Website validation state
  const [websiteError, setWebsiteError] = useState<string | null>(null)
  const [isValidatingWebsite, setIsValidatingWebsite] = useState(false)
  const [websiteServerValidated, setWebsiteServerValidated] = useState(false)
  const [faviconUrl, setFaviconUrl] = useState<string | null>(null)
  const [faviconError, setFaviconError] = useState(false)
  const [logoFile, setLogoFile] = useState<File | null>(null)
  const [logoPreview, setLogoPreview] = useState<string | null>(null)
  const logoInputRef = useRef<HTMLInputElement>(null)
  const websiteValidationTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const faviconTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const nameAutoSuggestedRef = useRef(false)

  // Cleanup timeouts
  useEffect(() => {
    return () => {
      if (websiteValidationTimeoutRef.current) clearTimeout(websiteValidationTimeoutRef.current)
      if (faviconTimeoutRef.current) clearTimeout(faviconTimeoutRef.current)
    }
  }, [])

  // Client-side website validation
  const validateWebsite = useCallback((url: string): string | null => {
    const errorKey = validateWebsiteFormat(url)
    if (errorKey) return t(`validation.${errorKey}`)
    return null
  }, [t])

  // Server-side website validation
  const validateWebsiteServer = useCallback(async (url: string): Promise<{ valid: boolean; error?: string; warning?: string }> => {
    if (!url || url.trim() === '') return { valid: true }
    try {
      const response = await fetch('/api/validate-website', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ website: url }),
      })
      const data = await response.json()
      if (!data.valid) {
        switch (data.errorType) {
          case 'dns': return { valid: false, error: t('validation.domainNotFound') }
          case 'timeout': return { valid: true, warning: t('validation.websiteTimeout') }
          case 'ssl': return { valid: true, warning: t('validation.sslError') }
          case 'reachability': return { valid: true, warning: t('validation.websiteUnreachable') }
          case 'format': return { valid: false, error: t('validation.invalidUrl') }
          default: return { valid: true }
        }
      }
      return { valid: true }
    } catch {
      return { valid: true }
    }
  }, [t])

  // Fetch favicon when website changes
  useEffect(() => {
    if (!website || website.length < 4) {
      setFaviconUrl(null)
      setFaviconError(false)
      return
    }
    if (faviconTimeoutRef.current) clearTimeout(faviconTimeoutRef.current)
    faviconTimeoutRef.current = setTimeout(() => {
      try {
        const domain = extractDomain(website)
        if (!domain || !isValidDomainFormat(domain)) {
          setFaviconUrl(null)
          return
        }
        setFaviconUrl(`https://www.google.com/s2/favicons?domain=${domain}&sz=64`)
        setFaviconError(false)
      } catch {
        setFaviconUrl(null)
      }
    }, 500)
    return () => { if (faviconTimeoutRef.current) clearTimeout(faviconTimeoutRef.current) }
  }, [website])

  // Auto-suggest workspace name from domain
  useEffect(() => {
    if (workspaceName && !nameAutoSuggestedRef.current) return
    if (!website || website.length < 4) return
    try {
      const domain = extractDomain(website)
      if (domain && isValidDomainFormat(domain)) {
        const name = domain.replace(/^www\./, '').split('.')[0]
        if (name && name.length > 1) {
          const capitalized = name.charAt(0).toUpperCase() + name.slice(1)
          setWorkspaceName(capitalized)
          nameAutoSuggestedRef.current = true
        }
      }
    } catch { /* ignore */ }
  }, [website, workspaceName])

  const handleWebsiteChange = (value: string) => {
    setWebsite(value)
    setWebsiteServerValidated(false)
    if (websiteValidationTimeoutRef.current) clearTimeout(websiteValidationTimeoutRef.current)
    websiteValidationTimeoutRef.current = setTimeout(() => {
      setWebsiteError(validateWebsite(value))
    }, 300)
  }

  const handleNameChange = (value: string) => {
    setWorkspaceName(value)
    nameAutoSuggestedRef.current = false
  }

  const handleLogoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > 5 * 1024 * 1024) return
    setLogoFile(file)
    setLogoPreview(URL.createObjectURL(file))
  }

  const handleSubmit = async () => {
    if (!workspaceName.trim() || isSubmitting) return

    // Validate website if provided
    if (website.trim()) {
      const clientError = validateWebsite(website.trim())
      if (clientError) {
        setWebsiteError(clientError)
        return
      }

      if (!websiteServerValidated) {
        setIsValidatingWebsite(true)
        const result = await validateWebsiteServer(website.trim())
        setIsValidatingWebsite(false)
        if (!result.valid) {
          setWebsiteError(result.error || t('validation.invalidUrl'))
          return
        }
        setWebsiteServerValidated(true)
        setWebsiteError(null)
      }
    }

    setIsSubmitting(true)
    try {
      await onSubmit({
        workspaceName: workspaceName.trim(),
        website: website.trim() ? normalizeWebsiteUrl(website.trim()) : undefined,
        language,
        logoFile: logoFile || undefined,
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  const inputClass = "h-11 border-[#2a2a2a] bg-[#0A0A0A] text-[#FAFAFA] focus:border-palette-orange focus:ring-1 focus:ring-palette-orange/20 hover:border-[#444] placeholder:text-[#4B5563] font-jetbrains text-sm rounded-none"

  return (
    <div className={`space-y-6 ${className}`}>
      {/* Workspace Name + Logo */}
      <div className="space-y-2">
        <Label className="font-jetbrains text-xs font-semibold text-[#FAFAFA]">
          {t('workspaceName')} <span className="text-palette-orange">*</span>
        </Label>
        <div className="flex items-center gap-3">
          {/* Logo upload */}
          <input
            ref={logoInputRef}
            type="file"
            accept="image/png,image/jpeg,image/svg+xml,image/webp"
            className="hidden"
            onChange={handleLogoChange}
          />
          <button
            type="button"
            onClick={() => logoInputRef.current?.click()}
            className="flex-shrink-0 group"
          >
            <Avatar className="w-11 h-11 rounded-[8px] border border-[#2a2a2a] hover:border-[#444] transition-colors">
              {logoPreview ? (
                <AvatarImage src={logoPreview} alt="" className="object-contain p-0.5" />
              ) : null}
              <AvatarFallback className="rounded-[8px] bg-[#0A0A0A] text-[#4B5563] group-hover:text-[#6B7280] transition-colors">
                <ImageIcon className="w-4 h-4" />
              </AvatarFallback>
            </Avatar>
          </button>
          <Input
            type="text"
            value={workspaceName}
            onChange={(e) => handleNameChange(e.target.value)}
            placeholder={t('workspaceNamePlaceholder')}
            maxLength={50}
            className={inputClass}
            autoFocus
          />
        </div>
      </div>

      {/* Website URL */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <Label className="font-jetbrains text-xs font-semibold text-[#FAFAFA]">
            {t('websiteUrl')}
          </Label>
          <span className="font-jetbrains text-[10px] text-[#4B5563]">({t('optional')})</span>
        </div>
        <div className="relative">
          <div className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5 pointer-events-none z-10">
            {faviconUrl && !faviconError && !websiteError ? (
              <Image
                src={faviconUrl}
                alt=""
                width={16}
                height={16}
                className="object-contain rounded-sm"
                onError={() => { setFaviconError(true); setFaviconUrl(null) }}
                unoptimized
              />
            ) : (
              <Globe className={`w-4 h-4 ${websiteError ? 'text-red-400' : 'text-[#6B7280]'}`} />
            )}
            <span className={`font-jetbrains text-xs ${websiteError ? 'text-red-400' : 'text-[#4B5563]'}`}>
              https://
            </span>
          </div>
          <Input
            type="text"
            value={website}
            onChange={(e) => handleWebsiteChange(e.target.value)}
            onBlur={(e) => setWebsiteError(validateWebsite(e.target.value))}
            placeholder={t('websitePlaceholder')}
            className={`${inputClass} pl-[6.5rem] pr-10 ${
              websiteError ? 'border-red-500 focus:border-red-400' : ''
            }`}
          />
          {websiteError && (
            <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
              <AlertCircle className="w-4 h-4 text-red-400" />
            </div>
          )}
          {!websiteError && website && websiteServerValidated && (
            <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
              <CheckCircle2 className="w-4 h-4 text-green-400" />
            </div>
          )}
        </div>
        {websiteError && (
          <div className="flex items-start gap-2 p-2.5 bg-red-900/20 border border-red-800">
            <AlertCircle className="w-3.5 h-3.5 text-red-400 flex-shrink-0 mt-0.5" />
            <p className="font-jetbrains text-[11px] text-red-300">{websiteError}</p>
          </div>
        )}
        {!websiteError && website.trim() && (
          <p className="font-jetbrains text-[11px] text-[#6B7280] flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-palette-orange" />
            {t('brandExtractHint')}
          </p>
        )}
      </div>

      {/* Language */}
      <div className="space-y-2">
        <Label className="font-jetbrains text-xs font-semibold text-[#FAFAFA]">
          {t('language')}
        </Label>
        <Select value={language} onValueChange={setLanguage}>
          <SelectTrigger className={inputClass}>
            <SelectValue>
              {localeConfig[language as keyof typeof localeConfig] ? (
                <span className="flex items-center gap-2">
                  <span>{localeConfig[language as keyof typeof localeConfig].flag}</span>
                  <span>{localeConfig[language as keyof typeof localeConfig].label}</span>
                </span>
              ) : language}
            </SelectValue>
          </SelectTrigger>
          <SelectContent className="bg-[#0F0F0F] border-[#2a2a2a]">
            {locales.map((loc) => {
              const config = localeConfig[loc as keyof typeof localeConfig]
              return (
                <SelectItem key={loc} value={loc} className="cursor-pointer font-jetbrains text-sm">
                  <span className="flex items-center gap-2">
                    <span>{config.flag}</span>
                    <span>{config.label}</span>
                  </span>
                </SelectItem>
              )
            })}
          </SelectContent>
        </Select>
      </div>

      {/* Submit */}
      <Button
        onClick={handleSubmit}
        disabled={!workspaceName.trim() || isSubmitting || isValidatingWebsite}
        className="w-full bg-palette-orange text-[#0A0A0A] hover:bg-palette-orange/90 font-jetbrains text-sm font-semibold rounded-none h-11"
      >
        {isValidatingWebsite ? (
          <><Loader2 className="w-4 h-4 animate-spin mr-2" />{t('validating')}</>
        ) : isSubmitting ? (
          <><Loader2 className="w-4 h-4 animate-spin mr-2" />{t('creating')}</>
        ) : (
          submitLabel || t('continue')
        )}
      </Button>
    </div>
  )
}
