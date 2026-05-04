'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { useParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import Image from 'next/image'
import {
  Globe,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Sparkles,
} from 'lucide-react'
import { validateWebsiteFormat, extractDomain, isValidDomainFormat, normalizeWebsiteUrl } from '@/lib/website-validation'
import { localeConfig, locales } from '@/i18n/config'

export interface WorkspaceSetupResult {
  workspaceName: string
  website?: string
  language: string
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

  // Form state — workspace name + logo are no longer asked of the user under the
  // AI-first reframe; we auto-derive a name from the website domain (falling back
  // to a generic placeholder) so the underlying record still has a label.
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
  const websiteValidationTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const faviconTimeoutRef = useRef<NodeJS.Timeout | null>(null)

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

  // Auto-derive workspace name from website domain (or default to "My brand")
  // since we no longer surface the field to the user. Re-runs on every website
  // change so it always tracks the latest input.
  useEffect(() => {
    if (!website || website.length < 4) {
      if (!workspaceName) setWorkspaceName('My brand')
      return
    }
    try {
      const domain = extractDomain(website)
      if (domain && isValidDomainFormat(domain)) {
        const name = domain.replace(/^www\./, '').split('.')[0]
        if (name && name.length > 1) {
          setWorkspaceName(name.charAt(0).toUpperCase() + name.slice(1))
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

  const handleSubmit = async () => {
    if (isSubmitting) return
    const finalName = workspaceName.trim() || 'My brand'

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
        workspaceName: finalName,
        website: website.trim() ? normalizeWebsiteUrl(website.trim()) : undefined,
        language,
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  const inputClass = "h-11 border-[#E5E2DC] bg-[#FDFCF9] text-[#1A1A1A] focus:border-[#FF6D1F] focus:ring-1 focus:ring-[#FF6D1F]/20 hover:border-[#1A1A1A] placeholder:text-[#999999] font-sans text-sm rounded-none"

  return (
    <div className={`space-y-6 ${className}`}>
      {/* Workspace name + logo upload removed — both surfaced the multi-tenant
          model the AI-first reframe is hiding. The underlying record still has
          a name, auto-derived from the website domain (or "My brand"). */}

      {/* Website URL */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <Label className="font-sans text-xs font-semibold text-[#1A1A1A]">
            {t('websiteUrl')}
          </Label>
          <span className="font-sans text-[10px] text-[#999999]">({t('optional')})</span>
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
              <Globe className={`w-4 h-4 ${websiteError ? 'text-red-400' : 'text-[#777777]'}`} />
            )}
            <span className={`font-sans text-xs ${websiteError ? 'text-red-400' : 'text-[#999999]'}`}>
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
            <p className="font-sans text-[11px] text-red-300">{websiteError}</p>
          </div>
        )}
        {!websiteError && website.trim() && (
          <p className="font-sans text-[11px] text-[#777777] flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-palette-orange" />
            {t('brandExtractHint')}
          </p>
        )}
      </div>

      {/* Language */}
      <div className="space-y-2">
        <Label className="font-sans text-xs font-semibold text-[#1A1A1A]">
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
          <SelectContent className="bg-[#FDFCF9] border-[#E5E2DC]">
            {locales.map((loc) => {
              const config = localeConfig[loc as keyof typeof localeConfig]
              return (
                <SelectItem key={loc} value={loc} className="cursor-pointer font-sans text-sm">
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
        disabled={isSubmitting || isValidatingWebsite}
        className="w-full bg-palette-orange text-[#1A1A1A] hover:bg-palette-orange/90 font-sans text-sm font-semibold rounded-none h-11"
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
