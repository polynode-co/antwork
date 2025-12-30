"use client"

import React, { useState, useRef, useCallback, useEffect } from 'react'
import { BrandDNA, BrandIdentity, BrandingInfo } from '@/types/database'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { DatabaseService } from '@/services/database-service'
import { StorageService } from '@/services/storage-service'
import { useWorkspace } from '@/contexts/workspace-context'
import { toast } from 'sonner'
import { 
  Building2, Target, Brain, Shield, Camera, 
  X, Palette, FileText, Copy, Check, AlertCircle
} from 'lucide-react'
import Image from 'next/image'
import { MultiSelectChips } from './multi-select-chips'
import { useTranslations } from 'next-intl'

const INDUSTRY_OPTIONS = [
  'Technology', 'Healthcare', 'Finance', 'E-commerce', 'SaaS', 'Education',
  'Real Estate', 'Fashion', 'Food & Beverage', 'Travel', 'Entertainment',
  'Professional Services', 'Manufacturing', 'Marketing & Advertising', 'Non-profit', 'Other'
]

const VALUES_OPTIONS = [
  'Innovation', 'Integrity', 'Sustainability', 'Customer-first', 'Quality',
  'Transparency', 'Collaboration', 'Excellence', 'Diversity', 'Growth'
]

const MAX_CHIP_SELECTIONS = 5

const COMMON_FONTS = [
  'Arial', 'Helvetica', 'Times New Roman', 'Courier New', 'Verdana', 'Georgia',
  'Palatino', 'Garamond', 'Bookman', 'Comic Sans MS', 'Trebuchet MS', 'Impact',
  'Roboto', 'Open Sans', 'Lato', 'Montserrat', 'Raleway', 'Poppins', 'Inter',
  'Playfair Display', 'Merriweather', 'Source Sans Pro', 'Oswald', 'Ubuntu',
  'Satoshi', 'P22 Mackinac Pro Book', 'Futura', 'Bodoni', 'Baskerville'
]

interface FontInputWithSuggestionsProps {
  value: string
  onChange: (value: string) => void
  onAdd: (fontName: string) => void
  existingFonts: string[]
  placeholder?: string
}

function FontInputWithSuggestions({ value, onChange, onAdd, existingFonts, placeholder }: FontInputWithSuggestionsProps) {
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [selectedSuggestionIndex, setSelectedSuggestionIndex] = useState(-1)
  
  const filteredSuggestions = value.trim()
    ? COMMON_FONTS.filter(font => 
        font.toLowerCase().includes(value.toLowerCase()) && 
        !existingFonts.includes(font)
      ).slice(0, 5)
    : []
  
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      if (selectedSuggestionIndex >= 0 && selectedSuggestionIndex < filteredSuggestions.length) {
        onAdd(filteredSuggestions[selectedSuggestionIndex])
        setShowSuggestions(false)
        setSelectedSuggestionIndex(-1)
      } else if (value.trim()) {
        onAdd(value.trim())
        setShowSuggestions(false)
      }
    } else if (e.key === 'ArrowDown' && filteredSuggestions.length > 0) {
      e.preventDefault()
      setShowSuggestions(true)
      setSelectedSuggestionIndex(prev => 
        prev < filteredSuggestions.length - 1 ? prev + 1 : prev
      )
    } else if (e.key === 'ArrowUp' && filteredSuggestions.length > 0) {
      e.preventDefault()
      setSelectedSuggestionIndex(prev => prev > 0 ? prev - 1 : -1)
    } else if (e.key === 'Escape') {
      setShowSuggestions(false)
      setSelectedSuggestionIndex(-1)
    }
  }
  
  return (
    <div className="relative">
      <Input
        type="text"
        value={value}
        onChange={(e) => {
          onChange(e.target.value)
          if (e.target.value.trim()) {
            setShowSuggestions(true)
            setSelectedSuggestionIndex(-1)
          } else {
            setShowSuggestions(false)
            setSelectedSuggestionIndex(-1)
          }
        }}
        onBlur={() => {
          setTimeout(() => setShowSuggestions(false), 200)
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-sm transition-all shadow-none"
        style={{ fontFamily: value || 'inherit' }}
      />
      {showSuggestions && filteredSuggestions.length > 0 && (
        <div className="absolute z-10 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-48 overflow-y-auto">
          {filteredSuggestions.map((font, index) => (
            <button
              key={font}
              type="button"
              onClick={() => {
                onAdd(font)
                setShowSuggestions(false)
                setSelectedSuggestionIndex(-1)
              }}
              className={`w-full text-left px-3 py-2 hover:bg-gray-50 transition-colors ${
                selectedSuggestionIndex === index ? 'bg-gray-50' : ''
              }`}
              style={{ fontFamily: font }}
            >
              {font}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

interface BrandIdentityStepProps {
  brandDna: BrandDNA
  onDataChange: (updatedBrandDna: BrandDNA) => void
  workspaceId: string
  onWebsiteChange?: (value: string) => void
  onExtractFromWebsite?: () => void
  websiteError?: string | null
  isExtracting?: boolean
  disableAutosave?: boolean
}

export function BrandIdentityStep({ 
  brandDna, 
  onDataChange,
  onWebsiteChange,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onExtractFromWebsite: _onExtractFromWebsite,
  websiteError,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  isExtracting: _isExtracting,
  disableAutosave = false
}: BrandIdentityStepProps) {
  const { currentWorkspace, refreshData } = useWorkspace()
  const t = useTranslations('dashboard.brandDna.forms.brandIdentity')
  
  // Normalize a value that might be a translation key back to English
  const normalizeValue = (value: string): string => {
    // Check if it's a translation key (contains dots and 'coreValues.options')
    if (value.includes('.') && value.includes('coreValues.options.')) {
      // Extract the key part after 'coreValues.options.'
      const keyMatch = value.match(/coreValues\.options\.([^.]+)/)
      if (keyMatch) {
        const key = keyMatch[1]
        // Convert key back to English value by looking it up in VALUES_OPTIONS or using the key
        // Map common keys to their English values
        const keyToEnglish: Record<string, string> = {
          'automation': 'Automation',
          'usercentric': 'User-centric',
          'efficiency': 'Efficiency',
          'innovation': 'Innovation',
          'integrity': 'Integrity',
          'sustainability': 'Sustainability',
          'customerfirst': 'Customer-first',
          'quality': 'Quality',
          'transparency': 'Transparency',
          'collaboration': 'Collaboration',
          'excellence': 'Excellence',
          'diversity': 'Diversity',
          'growth': 'Growth',
        }
        return keyToEnglish[key] || key.charAt(0).toUpperCase() + key.slice(1)
      }
    }
    // If it's already an English value, return as-is
    return value
  }
  
  // Create translation mapping for values
  const translateValue = (englishValue: string): string => {
    // First normalize in case it's a translation key
    const normalized = normalizeValue(englishValue)
    const key = normalized.toLowerCase().replace(/\s+/g, '').replace(/-/g, '')
    const translated = t(`coreValues.options.${key}`, { defaultValue: normalized })
    // If translation returns a key path (contains dots), return the normalized English value instead
    if (translated.includes('.') && translated.includes('coreValues.options.')) {
      return normalized
    }
    return translated
  }
  
  const getEnglishValue = (translatedValue: string): string => {
    // First check if it's already a translation key
    if (translatedValue.includes('.') && translatedValue.includes('coreValues.options.')) {
      return normalizeValue(translatedValue)
    }
    // Find the English key that translates to this value
    // Check all possible values including custom ones that might be extracted
    const allPossibleValues = [...VALUES_OPTIONS, 'Automation', 'User-centric', 'Efficiency']
    const found = allPossibleValues.find(opt => {
      const translated = translateValue(opt)
      return translated === translatedValue || translated.toLowerCase() === translatedValue.toLowerCase()
    })
    if (found) return found
    // If not found, check if the translated value matches any English value directly
    const directMatch = allPossibleValues.find(opt => opt === translatedValue || opt.toLowerCase() === translatedValue.toLowerCase())
    return directMatch || translatedValue // Fallback to original if not found (for custom values)
  }
  
  // Create translated options for display
  const translatedValuesOptions = VALUES_OPTIONS.map(translateValue)
  
  const [logoUrl, setLogoUrl] = useState<string | undefined>(brandDna.brandIdentity?.branding?.logo)
  const [logoPreview, setLogoPreview] = useState<string | null>(brandDna.brandIdentity?.branding?.logo || null)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [shouldDeleteLogo, setShouldDeleteLogo] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  // Initialize selectedValues - normalize translation keys to English values
  const getInitialSelectedValues = (): string[] => {
    const rawValues = Array.isArray(brandDna.brandIdentity?.values) 
      ? brandDna.brandIdentity.values 
      : brandDna.brandIdentity?.values 
        ? String(brandDna.brandIdentity.values).split(',').map(v => v.trim()).filter(v => v)
        : []
    // Normalize values that might be translation keys back to English
    return rawValues.map(normalizeValue)
  }
  
  const [selectedValues, setSelectedValues] = useState<string[]>(getInitialSelectedValues())
  const [valuesInput, setValuesInput] = useState<string>('')
  const [industryOtherValue, setIndustryOtherValue] = useState<string>(
    brandDna.brandIdentity?.industry && !INDUSTRY_OPTIONS.includes(brandDna.brandIdentity.industry)
      ? brandDna.brandIdentity.industry
      : ''
  )
  const [typographyInputs, setTypographyInputs] = useState<{ primary?: string; heading?: string }>({})
  const [copiedHex, setCopiedHex] = useState<string | null>(null)
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const isInitialMount = useRef(true)
  const skipNextAutosave = useRef(false)
  const isSaving = useRef(false)

  const normalizeWebsiteUrl = (url: string): string => {
    if (!url || url.trim() === '') return ''
    return url.trim().replace(/^https?:\/\//, '')
  }

  // Sync state when brandDna changes (e.g., after extraction)
  useEffect(() => {
    const newLogoUrl = brandDna.brandIdentity?.branding?.logo
    if (newLogoUrl && newLogoUrl !== logoUrl) {
      setLogoUrl(newLogoUrl)
      setLogoPreview(newLogoUrl)
    }
    
    const newValues = Array.isArray(brandDna.brandIdentity?.values) 
      ? brandDna.brandIdentity.values 
      : brandDna.brandIdentity?.values 
        ? String(brandDna.brandIdentity.values).split(',').map(v => v.trim()).filter(v => v)
        : []
    const currentValuesStr = JSON.stringify(selectedValues)
    const newValuesStr = JSON.stringify(newValues)
    if (currentValuesStr !== newValuesStr) {
      setSelectedValues(newValues)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandDna.brandIdentity?.branding?.logo, brandDna.brandIdentity?.values])

  // Autosave function
  const saveData = useCallback(async () => {
    if (!currentWorkspace) return
    
    // Prevent concurrent saves
    if (isSaving.current) {
      console.log('[Autosave] Skipping - save already in progress')
      return
    }

    isSaving.current = true

    try {
      // Handle logo upload/removal
      let finalLogoUrl = logoUrl
      if (shouldDeleteLogo && logoUrl) {
        await StorageService.deleteWorkspaceLogo(logoUrl)
        finalLogoUrl = undefined
      } else if (selectedFile) {
        if (logoUrl) {
          await StorageService.deleteWorkspaceLogo(logoUrl)
        }
        finalLogoUrl = await StorageService.uploadWorkspaceLogo(currentWorkspace.id, selectedFile)
        setLogoUrl(finalLogoUrl)
        setLogoPreview(finalLogoUrl)
        setSelectedFile(null)
      }

      const brandIdentity: Partial<BrandIdentity> = {
        ...brandDna.brandIdentity,
        brandName: brandDna.brandIdentity?.brandName,
        brandType: brandDna.brandIdentity?.brandType,
        industry: brandDna.brandIdentity?.industry,
        tagline: brandDna.brandIdentity?.tagline,
        mission: brandDna.brandIdentity?.mission,
        tone: brandDna.brandIdentity?.tone,
        energy: brandDna.brandIdentity?.energy,
        competitiveDifferentiators: brandDna.brandIdentity?.competitiveDifferentiators,
        values: selectedValues.length > 0 ? selectedValues : undefined,
        website: brandDna.brandIdentity?.website ? normalizeWebsiteUrl(brandDna.brandIdentity.website) : undefined,
        branding: {
          ...brandDna.brandIdentity?.branding,
          logo: finalLogoUrl,
          colors: brandDna.brandIdentity?.branding?.colors,
          typography: brandDna.brandIdentity?.branding?.typography,
        }
      }

      // Remove undefined values and Date objects before saving
      const cleanedBrandIdentity = Object.fromEntries(
        Object.entries(brandIdentity).filter(([, value]) => value !== undefined)
      ) as Partial<BrandIdentity>

      // Clean nested branding object
      if (cleanedBrandIdentity.branding) {
        cleanedBrandIdentity.branding = Object.fromEntries(
          Object.entries(cleanedBrandIdentity.branding).filter(([, value]) => value !== undefined)
        ) as BrandingInfo
      }

      const updatedBrandDna: BrandDNA = {
        ...brandDna,
        workspaceId: currentWorkspace.id,
        brandIdentity: {
          ...cleanedBrandIdentity,
          // Preserve selectedPages and discoverablePages (managed by website-index-content)
          selectedPages: brandDna.brandIdentity?.selectedPages,
          discoverablePages: brandDna.brandIdentity?.discoverablePages,
        } as BrandIdentity,
        // Preserve targetAudience and contentGuidelines when saving brandIdentity
        targetAudience: brandDna.targetAudience,
        contentGuidelines: brandDna.contentGuidelines,
        // Don't set updatedAt - DatabaseService.setDoc handles it automatically
      }

      // Remove undefined values from top level
      const cleanedDna = Object.fromEntries(
        Object.entries(updatedBrandDna).filter(([, value]) => value !== undefined)
      ) as BrandDNA

      await DatabaseService.setDoc(
        `brand_dna/${currentWorkspace.id}`,
        cleanedDna as unknown as Record<string, unknown>
      )

      // Update workspace name to match brand name
      if (cleanedBrandIdentity.brandName && cleanedBrandIdentity.brandName.trim() !== '') {
        const newWorkspaceName = cleanedBrandIdentity.brandName.trim()
        if (currentWorkspace.name !== newWorkspaceName) {
          try {
            await DatabaseService.updateWorkspace(currentWorkspace.id, { name: newWorkspaceName })
            await refreshData()
          } catch (error) {
            console.warn('[Autosave] Failed to update workspace name:', error)
            // Don't show error toast for autosave - it's too disruptive
          }
        }
      }

      onDataChange(cleanedDna)
      setShouldDeleteLogo(false)
    } catch (error) {
      // Log error but don't show toast for autosave failures
      // Autosave failures are not critical - user can manually save if needed
      console.warn('[Autosave] Failed to save (non-critical):', error)
      if (error instanceof Error) {
        console.warn('Error details:', error.message)
        // Don't show error for permission issues (user might not have access)
        if (error.message.includes('permission') || error.message.includes('permission-denied')) {
          console.warn('Permission error - user may not have access to save')
          return // Silently fail for permission issues
        }
        // Don't show error for not-found (workspace might be deleted)
        if (error.message.includes('not-found') || error.message.includes('not found')) {
          console.warn('Workspace not found - may have been deleted')
          return // Silently fail for not-found
        }
      }
      // Don't show error toast for autosave - it's too disruptive
      // The data will be saved on next successful autosave or manual save
    } finally {
      isSaving.current = false
    }
  }, [brandDna, logoUrl, selectedFile, shouldDeleteLogo, selectedValues, currentWorkspace, onDataChange, refreshData])

  // Skip autosave on initial mount
  useEffect(() => {
    const timer = setTimeout(() => {
      isInitialMount.current = false
    }, 2000)
    return () => clearTimeout(timer)
  }, [])

  // Debounced autosave
  useEffect(() => {
    // Skip autosave if disabled (e.g., during review mode)
    if (disableAutosave) return
    
    // Skip autosave on initial mount
    if (isInitialMount.current) return
    
    // Skip autosave if we just saved from extraction
    if (skipNextAutosave.current) {
      skipNextAutosave.current = false
      return
    }

    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current)
    }
    saveTimeoutRef.current = setTimeout(() => {
      saveData()
    }, 1500)
    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current)
      }
    }
  }, [brandDna.brandIdentity, selectedValues, logoPreview, selectedFile, shouldDeleteLogo, saveData, disableAutosave])

  const updateBrandIdentity = (field: keyof BrandIdentity, value: BrandIdentity[keyof BrandIdentity]) => {
    const updatedBrandDna: BrandDNA = {
      ...brandDna,
      brandIdentity: {
        ...brandDna.brandIdentity,
        [field]: value
      } as BrandIdentity
    }
    onDataChange(updatedBrandDna)
  }

  const handleChange = (field: string, value: string) => {
    updateBrandIdentity(field as keyof BrandIdentity, value)
  }

  const handleIndustryChange = (value: string) => {
    if (value === 'Other') {
      updateBrandIdentity('industry', industryOtherValue || 'Other')
    } else {
      setIndustryOtherValue('')
      updateBrandIdentity('industry', value)
    }
  }

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      if (file.size > 5 * 1024 * 1024) {
        toast.error(t('errors.fileSizeTooLarge'))
        return
      }
      setSelectedFile(file)
      const reader = new FileReader()
      reader.onloadend = () => {
        setLogoPreview(reader.result as string)
      }
      reader.readAsDataURL(file)
    }
  }

  const handleValuesChipsChange = (selected: string[]) => {
    const limited = selected.slice(0, MAX_CHIP_SELECTIONS)
    setSelectedValues(limited)
    updateBrandIdentity('values', limited)
  }

  const handleAddValueChip = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && valuesInput.trim()) {
      e.preventDefault()
      const newValue = valuesInput.trim()
      if (!selectedValues.includes(newValue) && selectedValues.length < MAX_CHIP_SELECTIONS) {
        const updated = [...selectedValues, newValue]
        setSelectedValues(updated)
        updateBrandIdentity('values', updated)
        setValuesInput('')
      } else if (selectedValues.length >= MAX_CHIP_SELECTIONS) {
        toast.error(t('errors.maxSelections'))
        setValuesInput('')
      }
    }
  }

  const handleCopyHex = async (hexCode: string) => {
    try {
      await navigator.clipboard.writeText(hexCode)
      setCopiedHex(hexCode)
      setTimeout(() => setCopiedHex(null), 2000)
    } catch {
      toast.error(t('errors.copyHexFailed'))
    }
  }

  const updateBranding = useCallback((updater: (prev: BrandingInfo | undefined) => BrandingInfo | undefined) => {
    const updatedBrandDna: BrandDNA = {
      ...brandDna,
      brandIdentity: {
        ...brandDna.brandIdentity,
        branding: updater(brandDna.brandIdentity?.branding)
      } as BrandIdentity
    }
    onDataChange(updatedBrandDna)
  }, [brandDna, onDataChange])

  return (
    <div className="space-y-10">
      {/* Basic Information */}
      <div className="space-y-6">
        <div className="flex items-center gap-3 mb-6">
          <div className="p-2 bg-gradient-to-br from-blue-50 to-blue-100 rounded-lg">
            <Building2 className="h-5 w-5 text-blue-600" />
          </div>
          <h3 className="text-xl font-semibold text-palette-navy">{t('basicInformation.title')}</h3>
        </div>
        
        {/* Brand Logo */}
        <div className="space-y-3">
          <Label>{t('basicInformation.brandLogo.label')}</Label>
          <div className="flex items-start gap-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileSelect}
              className="hidden"
            />
            <div
              className="relative cursor-pointer group flex-shrink-0"
              onClick={() => fileInputRef.current?.click()}
            >
              {logoPreview ? (
                <div className="relative w-24 h-24 rounded-lg overflow-hidden bg-gray-100 border-2 border-gray-200">
                  <Image
                    src={logoPreview.includes('firebasestorage.googleapis.com')
                      ? `/api/image/proxy?url=${encodeURIComponent(logoPreview)}`
                      : logoPreview}
                    alt={t('basicInformation.brandLogo.alt')}
                    fill
                    className="object-contain p-2"
                    unoptimized
                  />
                  {shouldDeleteLogo && (
                    <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                      <X className="w-6 h-6 text-white" />
                    </div>
                  )}
                </div>
              ) : (
                <div className="w-24 h-24 rounded-lg border-2 border-dashed border-gray-300 flex items-center justify-center bg-gray-50">
                  <Camera className="w-6 h-6 text-gray-400" />
                </div>
              )}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm text-gray-600 mb-2">
                {t('basicInformation.brandLogo.uploadInstruction')}
              </p>
              {logoPreview && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setShouldDeleteLogo(true)
                    setLogoPreview(null)
                    setSelectedFile(null)
                  }}
                >
                  {t('basicInformation.brandLogo.removeButton')}
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Website URL */}
        <div className="space-y-2.5">
          <Label htmlFor="website" className="text-sm font-medium text-gray-700">
            {t('basicInformation.website.label')}
          </Label>
          <div className="flex items-center gap-3">
            <div className="relative flex-1">
              <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 text-sm pointer-events-none">
                https://
              </div>
              <Input
                id="website"
                value={brandDna.brandIdentity?.website || ''}
                onChange={(e) => {
                  if (onWebsiteChange) {
                    onWebsiteChange(e.target.value)
                  } else {
                    const updatedBrandDna: BrandDNA = {
                      ...brandDna,
                      brandIdentity: {
                        ...brandDna.brandIdentity,
                        website: normalizeWebsiteUrl(e.target.value)
                      } as BrandIdentity
                    }
                    onDataChange(updatedBrandDna)
                  }
                }}
                onBlur={() => {
                  // Validation is handled by parent component if onWebsiteChange is provided
                  // Otherwise, we could add validation here if needed
                }}
                placeholder="example.com"
                disabled={disableAutosave}
                className={`pl-20 border-gray-300 placeholder:text-gray-400 ${websiteError ? 'border-red-300' : ''} ${disableAutosave ? 'bg-gray-50 cursor-not-allowed' : ''}`}
              />
            </div>
          </div>
          {websiteError && (
            <p className="text-xs text-red-600 flex items-center gap-1">
              <AlertCircle className="w-3 h-3" />
              {websiteError}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Brand Name */}
          <div className="space-y-2.5">
            <Label htmlFor="brandName" className="text-sm font-medium text-gray-700">
              {t('basicInformation.brandName.label')} <span className="text-red-500">*</span>
            </Label>
            <Input
              id="brandName"
              value={brandDna.brandIdentity?.brandName || ''}
              onChange={(e) => handleChange('brandName', e.target.value)}
              placeholder={t('basicInformation.brandName.placeholder')}
              className="border-gray-300 placeholder:text-gray-400 h-11"
            />
          </div>

          {/* Brand Type */}
          <div className="space-y-2.5">
            <Label htmlFor="brandType" className="text-sm font-medium text-gray-700">
              {t('basicInformation.brandType.label')} <span className="text-red-500">*</span>
            </Label>
            <Select
              value={brandDna.brandIdentity?.brandType || ''}
              onValueChange={(value) => handleChange('brandType', value)}
            >
              <SelectTrigger className="border-gray-300 h-11">
                <SelectValue placeholder={t('basicInformation.brandType.placeholder')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="personal">{t('basicInformation.brandType.personal')}</SelectItem>
                <SelectItem value="business">{t('basicInformation.brandType.business')}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Industry */}
          <div className="space-y-2.5">
            <Label htmlFor="industry" className="text-sm font-medium text-gray-700">
              {t('basicInformation.industry.label')} <span className="text-red-500">*</span>
            </Label>
            <Select
              value={INDUSTRY_OPTIONS.includes(brandDna.brandIdentity?.industry || '') 
                ? (brandDna.brandIdentity?.industry || '') 
                : brandDna.brandIdentity?.industry ? 'Other' : ''}
              onValueChange={handleIndustryChange}
            >
              <SelectTrigger className="border-gray-300 h-11">
                <SelectValue placeholder={t('basicInformation.industry.placeholder')} />
              </SelectTrigger>
              <SelectContent>
                {INDUSTRY_OPTIONS.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {(brandDna.brandIdentity?.industry === 'Other' || 
              (brandDna.brandIdentity?.industry && !INDUSTRY_OPTIONS.includes(brandDna.brandIdentity.industry))) && (
              <Input
                value={industryOtherValue}
                onChange={(e) => {
                  setIndustryOtherValue(e.target.value)
                  updateBrandIdentity('industry', e.target.value)
                }}
                placeholder={t('basicInformation.industry.otherPlaceholder')}
                className="border-gray-300 placeholder:text-gray-400 h-11 mt-2"
              />
            )}
          </div>

          {/* Tagline */}
          <div className="space-y-2.5">
            <Label htmlFor="tagline" className="text-sm font-medium text-gray-700">
              {t('basicInformation.tagline.label')}
            </Label>
            <Input
              id="tagline"
              value={brandDna.brandIdentity?.tagline || ''}
              onChange={(e) => handleChange('tagline', e.target.value)}
              placeholder={t('basicInformation.tagline.placeholder')}
              className="border-gray-300 placeholder:text-gray-400 h-11"
            />
          </div>
        </div>

        {/* Color Palette */}
        <div className="space-y-6 mt-8 pt-8 border-t border-gray-200">
          <div className="flex items-center gap-3 mb-2">
            <div className="p-2 bg-gradient-to-br from-purple-50 to-purple-100 rounded-lg">
              <Palette className="h-5 w-5 text-purple-600" />
            </div>
            <h3 className="text-xl font-semibold text-palette-navy">{t('colorPalette.title')}</h3>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-3 gap-5">
            {['primary', 'secondary', 'accent', 'background', 'textPrimary', 'textSecondary'].map((colorKey) => {
              const hex = brandDna.brandIdentity?.branding?.colors?.[colorKey as keyof typeof brandDna.brandIdentity.branding.colors] || ''
              const labelKey = colorKey === 'textPrimary' ? 'textPrimary' : colorKey === 'textSecondary' ? 'textSecondary' : colorKey
              const label = t(`colorPalette.colors.${labelKey}`)
              return (
                <div key={colorKey} className="flex flex-col gap-3 p-4 rounded-lg border-2 border-gray-100 hover:border-gray-200 bg-gradient-to-br from-gray-50/50 to-white transition-all hover:shadow-md">
                  <div className="flex items-center gap-3">
                    <div className="relative group">
                      <input
                        type="color"
                        value={hex || '#000000'}
                        onChange={(e) => {
                          const newValue = e.target.value
                          updateBranding((prev) => ({
                            ...(prev || {}),
                            colors: {
                              ...(prev?.colors || {}),
                              [colorKey]: newValue,
                            },
                          }))
                        }}
                        className="w-12 h-12 rounded-lg shadow-md cursor-pointer border-2 border-white ring-2 ring-gray-200 hover:ring-gray-300 transition-all [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch]:rounded-lg [&::-moz-color-swatch]:border-0 [&::-moz-color-swatch]:rounded-lg"
                        style={{ 
                          backgroundColor: hex || '#000000',
                          outline: 'none',
                          padding: 0,
                          WebkitAppearance: 'none',
                          MozAppearance: 'none',
                          appearance: 'none'
                        }}
                        title={t('colorPalette.editColor', { color: label })}
                      />
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          if (hex) handleCopyHex(hex)
                        }}
                        className="absolute -top-1 -right-1 w-6 h-6 bg-white rounded-full shadow-md border-2 border-gray-200 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-gray-50 hover:scale-110"
                        title={t('colorPalette.copyHex')}
                      >
                        {copiedHex === hex && hex ? (
                          <Check className="w-3.5 h-3.5 text-green-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-gray-600" />
                        )}
                      </button>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-gray-800 truncate">{label}</p>
                      <input
                        type="text"
                        value={hex || ''}
                        onChange={(e) => {
                          const newValue = e.target.value
                          updateBranding((prev) => ({
                            ...(prev || {}),
                            colors: {
                              ...(prev?.colors || {}),
                              [colorKey]: newValue,
                            },
                          }))
                        }}
                        placeholder="#000000"
                        className="h-8 text-sm px-2 py-1 w-full bg-white border border-gray-200 rounded-md focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all font-mono placeholder:text-gray-400"
                        pattern="^#[0-9A-Fa-f]{6}$"
                      />
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Typography */}
        <div className="space-y-6 mt-8 pt-8 border-t border-gray-200">
          <div className="flex items-center gap-3 mb-2">
            <div className="p-2 bg-gradient-to-br from-indigo-50 to-indigo-100 rounded-lg">
              <FileText className="h-5 w-5 text-indigo-600" />
            </div>
            <h3 className="text-xl font-semibold text-palette-navy">{t('typography.title')}</h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {['primary', 'heading'].map((typographyKey) => {
              const fontValue = brandDna.brandIdentity?.branding?.typography?.fontFamilies?.[typographyKey as keyof typeof brandDna.brandIdentity.branding.typography.fontFamilies] || ''
              const label = t(`typography.${typographyKey}Font.label`)
              const key = typographyKey as keyof typeof typographyInputs
              const inputValue = typographyInputs[key] !== undefined 
                ? typographyInputs[key] 
                : fontValue
              const isActivelyEditing = typographyInputs[key] !== undefined
              const showChip = fontValue && !isActivelyEditing
              
              const allTypographyFonts = [
                brandDna.brandIdentity?.branding?.typography?.fontFamilies?.primary,
                brandDna.brandIdentity?.branding?.typography?.fontFamilies?.heading,
              ].filter((f): f is string => !!f && f !== fontValue)
              
              return (
                <div key={typographyKey} className="space-y-3 p-4 rounded-lg border-2 border-gray-100 hover:border-gray-200 bg-gradient-to-br from-gray-50/50 to-white transition-all">
                  <Label className="text-sm font-semibold text-gray-700">{label}</Label>
                  <div>
                    {showChip ? (
                      <div className="flex items-center gap-2 p-3 bg-white border-2 border-gray-200 rounded-lg hover:border-gray-300 transition-all">
                        <span className="flex-1 text-sm font-medium text-palette-navy" style={{ fontFamily: fontValue }}>
                          {fontValue}
                        </span>
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            updateBranding((prev) => ({
                              ...(prev || {}),
                              typography: {
                                ...(prev?.typography || {}),
                                fontFamilies: {
                                  ...(prev?.typography?.fontFamilies || {}),
                                  [typographyKey]: '',
                                },
                              },
                            }))
                            setTypographyInputs(prev => {
                              const next = { ...prev }
                              delete next[key]
                              return next
                            })
                          }}
                          className="p-1 rounded-md hover:bg-red-50 transition-colors group"
                        >
                          <X className="h-4 w-4 text-gray-400 group-hover:text-red-500 transition-colors" />
                        </button>
                      </div>
                    ) : (
                      <FontInputWithSuggestions
                        value={inputValue}
                        onChange={(value) => {
                          setTypographyInputs(prev => ({ ...prev, [key]: value }))
                          if (value.trim()) {
                            updateBranding((prev) => ({
                              ...(prev || {}),
                              typography: {
                                ...(prev?.typography || {}),
                                fontFamilies: {
                                  ...(prev?.typography?.fontFamilies || {}),
                                  [typographyKey]: value.trim(),
                                },
                              },
                            }))
                          }
                        }}
                        onAdd={(fontName) => {
                          updateBranding((prev) => ({
                            ...(prev || {}),
                            typography: {
                              ...(prev?.typography || {}),
                              fontFamilies: {
                                ...(prev?.typography?.fontFamilies || {}),
                                [typographyKey]: fontName,
                              },
                            },
                          }))
                          setTypographyInputs(prev => {
                            const next = { ...prev }
                            delete next[key]
                            return next
                          })
                        }}
                        existingFonts={allTypographyFonts}
                        placeholder={t('typography.fontPlaceholder')}
                      />
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* Brand Story */}
      <div className="space-y-6">
        <div className="flex items-center gap-3 mb-2">
          <div className="p-2 bg-gradient-to-br from-green-50 to-green-100 rounded-lg">
            <Target className="h-5 w-5 text-green-600" />
          </div>
          <h3 className="text-xl font-semibold text-palette-navy">{t('brandStory.title')}</h3>
        </div>
        <div className="space-y-6">
          <div className="space-y-2.5">
            <Label htmlFor="mission" className="text-sm font-medium text-gray-700">
              {t('brandStory.missionStatement.label')} <span className="text-red-500">*</span>
            </Label>
            <Textarea
              id="mission"
              value={brandDna.brandIdentity?.mission || ''}
              onChange={(e) => handleChange('mission', e.target.value)}
              placeholder={t('brandStory.missionStatement.placeholder')}
              rows={5}
              className="border-gray-300 resize-y placeholder:text-gray-400"
            />
          </div>
          <div className="space-y-2.5">
            <Label htmlFor="competitiveDifferentiators" className="text-sm font-medium text-gray-700">
              {t('brandStory.whatMakesYouUnique.label')} <span className="text-red-500">*</span>
            </Label>
            <Textarea
              id="competitiveDifferentiators"
              value={brandDna.brandIdentity?.competitiveDifferentiators || ''}
              onChange={(e) => handleChange('competitiveDifferentiators', e.target.value)}
              placeholder={t('brandStory.whatMakesYouUnique.placeholder')}
              rows={5}
              className="border-gray-300 resize-y placeholder:text-gray-400"
            />
          </div>
        </div>
      </div>

      {/* Brand Personality */}
      <div className="space-y-6">
        <div className="flex items-center gap-3 mb-2">
          <div className="p-2 bg-gradient-to-br from-orange-50 to-orange-100 rounded-lg">
            <Brain className="h-5 w-5 text-orange-600" />
          </div>
          <h3 className="text-xl font-semibold text-palette-navy">{t('brandPersonality.title')}</h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2.5">
            <Label htmlFor="tone" className="text-sm font-medium text-gray-700">
              {t('brandPersonality.tone.label')} <span className="text-red-500">*</span>
            </Label>
            <Textarea
              id="tone"
              value={brandDna.brandIdentity?.tone || ''}
              onChange={(e) => handleChange('tone', e.target.value)}
              placeholder={t('brandPersonality.tone.placeholder')}
              rows={4}
              className="border-gray-300 resize-y placeholder:text-gray-400"
            />
          </div>
          <div className="space-y-2.5">
            <Label htmlFor="energy" className="text-sm font-medium text-gray-700">
              {t('brandPersonality.energy.label')} <span className="text-red-500">*</span>
            </Label>
            <Textarea
              id="energy"
              value={brandDna.brandIdentity?.energy || ''}
              onChange={(e) => handleChange('energy', e.target.value)}
              placeholder={t('brandPersonality.energy.placeholder')}
              rows={4}
              className="border-gray-300 resize-y placeholder:text-gray-400"
            />
          </div>
        </div>
      </div>

      {/* Core Values */}
      <div className="space-y-6">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-gradient-to-br from-amber-50 to-amber-100 rounded-lg">
              <Shield className="h-5 w-5 text-amber-600" />
            </div>
            <Label className="text-xl font-semibold text-palette-navy">
              {t('coreValues.title')} <span className="text-red-500">*</span>
            </Label>
          </div>
          <Badge variant="outline" className="text-sm">
            {selectedValues.length} / {MAX_CHIP_SELECTIONS}
          </Badge>
        </div>
        <div className="space-y-4">
          <MultiSelectChips
            options={translatedValuesOptions}
            selected={selectedValues.map(translateValue)}
            onChange={(translatedSelected) => {
              // Convert translated values back to English keys for storage
              const englishSelected = translatedSelected.map(translated => getEnglishValue(translated))
              handleValuesChipsChange(englishSelected)
            }}
            colorClass="bg-palette-navy"
          />
          <Input
            value={valuesInput}
            onChange={(e) => setValuesInput(e.target.value)}
            onKeyDown={handleAddValueChip}
            placeholder={t('coreValues.customValuePlaceholder')}
            className="border-gray-300 placeholder:text-gray-400 h-11"
          />
        </div>
      </div>
    </div>
  )
}

