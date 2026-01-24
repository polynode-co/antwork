"use client"

import React, { useState, useRef, useCallback } from 'react'
import { BrandDNA, BrandIdentity, BrandingInfo } from '@/types/database'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toast } from 'sonner'
import {
  Camera, X, Copy, Check, Sparkles
} from 'lucide-react'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import Image from 'next/image'
import { useTranslations } from 'next-intl'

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
        className="!border-gray-600 dark:!border-gray-600 bg-gray-800/50 dark:bg-gray-800/50 focus:!border-blue-500 dark:focus:!border-blue-500 focus-visible:!border-blue-500 dark:focus-visible:!border-blue-500 focus:ring-2 focus-visible:ring-2 focus:ring-blue-500/20 dark:focus:ring-blue-500/20 dark:focus-visible:ring-blue-500/20 transition-all duration-200 placeholder:text-gray-500 dark:placeholder:text-gray-500 text-white dark:text-white h-12 text-base"
        style={{ fontFamily: value || 'inherit' }}
      />
      {showSuggestions && filteredSuggestions.length > 0 && (
        <div className="absolute z-10 w-full mt-1 bg-palette-dark-lighter border border-gray-600 rounded-lg shadow-lg max-h-48 overflow-y-auto">
          {filteredSuggestions.map((font, index) => (
            <button
              key={font}
              type="button"
              onClick={() => {
                onAdd(font)
                setShowSuggestions(false)
                setSelectedSuggestionIndex(-1)
              }}
              className={`w-full text-left px-3 py-2 hover:bg-gray-700 text-white transition-colors ${
                selectedSuggestionIndex === index ? 'bg-gray-700' : ''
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

export interface BrandReviewStepData {
  brandDna: BrandDNA
  logoPreview: string | null
  selectedFile: File | null
}

export interface BrandReviewStepProps {
  data: BrandReviewStepData
  onChange: (updates: Partial<BrandReviewStepData>) => void
  onFileSelect: (file: File) => void
}

// Step 1: Basic Information
export function BasicInformationStep({ data, onChange, onFileSelect }: BrandReviewStepProps) {
  const t = useTranslations('dashboard.brandDna.forms.brandIdentity')
  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleChange = (field: string, value: string) => {
    const updatedBrandDna: BrandDNA = {
      ...data.brandDna,
      brandIdentity: {
        ...data.brandDna.brandIdentity,
        [field]: value
      } as BrandIdentity
    }
    onChange({ brandDna: updatedBrandDna })
  }

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      if (file.size > 5 * 1024 * 1024) {
        toast.error(t('errors.fileSizeTooLarge'))
        return
      }
      onFileSelect(file)
    }
  }

  return (
    <div className="space-y-8 w-full">
      <div className="space-y-8">
        {/* Brand Logo */}
        <div className="flex flex-col items-center justify-center relative">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileSelect}
            className="hidden"
          />
          <div
            className="relative cursor-pointer group"
            onClick={() => fileInputRef.current?.click()}
          >
            {data.logoPreview ? (
              <div className="relative">
                {data.logoPreview && (
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <div className="absolute -top-3 -right-3 p-2 bg-blue-500/20 rounded-full border border-blue-400/30 cursor-help z-10">
                          <Sparkles className="w-4 h-4 text-blue-400" />
                        </div>
                      </TooltipTrigger>
                      <TooltipContent>
                        <p>{t('basicInformation.brandLogo.aiExtractedTooltip')}</p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                )}
                <div className="relative w-32 h-32 rounded-2xl overflow-hidden bg-gray-800/30 border-2 border-gray-600/30 hover:border-gray-500/50 transition-all">
                  <Image
                    src={data.logoPreview.includes('firebasestorage.googleapis.com')
                      ? `/api/image/proxy?url=${encodeURIComponent(data.logoPreview)}`
                      : data.logoPreview}
                    alt={t('basicInformation.brandLogo.alt')}
                    fill
                    className="object-contain p-3"
                    unoptimized
                  />
                </div>
              </div>
            ) : (
              <div className="w-32 h-32 rounded-2xl border-2 border-dashed border-gray-600/50 flex flex-col items-center justify-center bg-gray-800/30 hover:bg-gray-700/30 hover:border-gray-500/50 transition-all group-hover:scale-105">
                <Camera className="w-10 h-10 text-gray-400 mb-2" />
                <span className="text-xs text-gray-400">{t('basicInformation.brandLogo.uploadInstruction')}</span>
              </div>
            )}
          </div>
        </div>

        {/* Brand Name */}
        <div className="space-y-3">
          <Label htmlFor="brandName" className="text-base font-semibold text-white flex items-center gap-2">
            {t('basicInformation.brandName.label')} <span className="text-red-400">*</span>
            {data.brandDna.brandIdentity?.brandName && (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Sparkles className="w-4 h-4 text-blue-400 cursor-help" />
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>{t('basicInformation.brandName.aiExtractedTooltip')}</p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}
          </Label>
          <Input
            id="brandName"
            value={data.brandDna.brandIdentity?.brandName || ''}
            onChange={(e) => handleChange('brandName', e.target.value)}
            placeholder={t('basicInformation.brandName.placeholder')}
            className="!border-gray-600 dark:!border-gray-600 bg-gray-800/50 dark:bg-gray-800/50 focus:!border-blue-500 dark:focus:!border-blue-500 focus-visible:!border-blue-500 dark:focus-visible:!border-blue-500 focus:ring-2 focus-visible:ring-2 focus:ring-blue-500/20 dark:focus:ring-blue-500/20 dark:focus-visible:ring-blue-500/20 transition-all duration-200 placeholder:text-gray-500 dark:placeholder:text-gray-500 text-white dark:text-white h-12 text-base"
          />
        </div>

        {/* Website URL */}
        <div className="space-y-3">
          <Label htmlFor="website" className="text-base font-semibold text-white">
            {t('basicInformation.website.label')}
          </Label>
          <div className="relative">
            <div className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 text-base pointer-events-none">
              https://
            </div>
            <Input
              id="website"
              value={data.brandDna.brandIdentity?.website || ''}
              onChange={(e) => handleChange('website', e.target.value.trim().replace(/^https?:\/\//, ''))}
              placeholder="example.com"
              disabled
              className="pl-24 !border-gray-600 dark:!border-gray-600 bg-gray-800/30 dark:bg-gray-800/30 text-gray-400 dark:text-gray-400 h-12 text-base cursor-not-allowed"
            />
          </div>
        </div>
      </div>
    </div>
  )
}

// Step 2: Color Palette
export function ColorPaletteStep({ data, onChange }: Omit<BrandReviewStepProps, 'onFileSelect'>) {
  const t = useTranslations('dashboard.brandDna.forms.brandIdentity')
  const [copiedHex, setCopiedHex] = useState<string | null>(null)
  
  // Check if any colors have been extracted
  const hasExtractedColors = data.brandDna.brandIdentity?.branding?.colors && 
    Object.values(data.brandDna.brandIdentity.branding.colors).some(color => color && color !== '')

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
      ...data.brandDna,
      brandIdentity: {
        ...data.brandDna.brandIdentity,
        branding: updater(data.brandDna.brandIdentity?.branding)
      } as BrandIdentity
    }
    onChange({ brandDna: updatedBrandDna })
  }, [data.brandDna, onChange])

  const colorFields = [
    { key: 'primary' },
    { key: 'secondary' },
    { key: 'accent' },
    { key: 'background' },
    { key: 'textPrimary' },
    { key: 'textSecondary' },
  ]

  return (
    <div className="space-y-6 w-full">
      {hasExtractedColors && (
        <div className="flex items-center gap-2 text-sm text-gray-400 mb-2">
          <Sparkles className="w-4 h-4 text-blue-400" />
          <span>{t('colorPalette.aiExtractedNote')}</span>
        </div>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {colorFields.map(({ key: colorKey }) => {
          const hex = data.brandDna.brandIdentity?.branding?.colors?.[colorKey as keyof typeof data.brandDna.brandIdentity.branding.colors] || ''
          const labelKey = colorKey === 'textPrimary' ? 'textPrimary' : colorKey === 'textSecondary' ? 'textSecondary' : colorKey
          const label = t(`colorPalette.colors.${labelKey}`)
          
          return (
            <div key={colorKey} className="flex items-center gap-3">
              {/* Color Picker Circle */}
              <div className="relative flex-shrink-0">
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
                  className="w-12 h-12 rounded-lg shadow-md cursor-pointer border-2 border-white dark:border-[#333333] ring-2 ring-gray-200 dark:ring-[#333333] hover:ring-gray-300 dark:hover:ring-[#444444] transition-all [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch]:rounded-lg [&::-moz-color-swatch]:border-0 [&::-moz-color-swatch]:rounded-lg"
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
              </div>

              {/* Label and Hex Input */}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-palette-cream truncate mb-1.5">{label}</p>
                <div className="flex items-center gap-2">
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
                    className="flex-1 h-8 text-sm px-2 py-1 w-full bg-white dark:bg-palette-dark-lighter !border !border-gray-300 dark:!border-palette-cream/10 rounded-md focus:!border-gray-400 dark:focus:!border-palette-cream/20 focus-visible:!border-gray-400 dark:focus-visible:!border-palette-cream/20 focus:ring-2 focus-visible:ring-2 focus:ring-gray-200 dark:focus:ring-palette-orange/20 dark:focus-visible:ring-palette-orange/20 transition-all duration-200 font-mono placeholder:text-gray-400 dark:placeholder:text-palette-cream/50 text-palette-navy dark:text-palette-cream"
                    pattern="^#[0-9A-Fa-f]{6}$"
                  />
                  <button
                    onClick={() => hex && handleCopyHex(hex)}
                    className="p-1.5 hover:bg-gray-100 dark:hover:bg-[#333333] rounded transition-all"
                    title={t('colorPalette.copyHex')}
                  >
                    {copiedHex === hex && hex ? (
                      <Check className="w-4 h-4 text-green-600 dark:text-green-400" />
                    ) : (
                      <Copy className="w-4 h-4 text-gray-600 dark:text-palette-cream/70" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// Step 3: Typography
export function TypographyStep({ data, onChange }: Omit<BrandReviewStepProps, 'onFileSelect'>) {
  const t = useTranslations('dashboard.brandDna.forms.brandIdentity')
  const [typographyInputs, setTypographyInputs] = useState<{ primary?: string; heading?: string }>({})
  
  // Check if any fonts have been extracted
  const hasExtractedFonts = data.brandDna.brandIdentity?.branding?.typography?.fontFamilies && 
    Object.values(data.brandDna.brandIdentity.branding.typography.fontFamilies).some(font => font && font !== '')

  const updateBranding = useCallback((updater: (prev: BrandingInfo | undefined) => BrandingInfo | undefined) => {
    const updatedBrandDna: BrandDNA = {
      ...data.brandDna,
      brandIdentity: {
        ...data.brandDna.brandIdentity,
        branding: updater(data.brandDna.brandIdentity?.branding)
      } as BrandIdentity
    }
    onChange({ brandDna: updatedBrandDna })
  }, [data.brandDna, onChange])

  const typographyFields = [
    { key: 'primary', label: t('typography.primaryFont.label') },
    { key: 'heading', label: t('typography.headingFont.label') },
  ]

  return (
    <div className="space-y-6 w-full">
      {hasExtractedFonts && (
        <div className="flex items-center gap-2 text-sm text-gray-400 mb-2">
          <Sparkles className="w-4 h-4 text-blue-400" />
          <span>{t('typography.aiExtractedNote')}</span>
        </div>
      )}
      <div className="space-y-6">
        {typographyFields.map(({ key: typographyKey, label }) => {
          const fontValue = data.brandDna.brandIdentity?.branding?.typography?.fontFamilies?.[typographyKey as keyof typeof data.brandDna.brandIdentity.branding.typography.fontFamilies] || ''
          const key = typographyKey as keyof typeof typographyInputs
          const inputValue = typographyInputs[key] !== undefined 
            ? typographyInputs[key] 
            : fontValue
          const isActivelyEditing = typographyInputs[key] !== undefined
          const showChip = fontValue && !isActivelyEditing
          
          const allTypographyFonts = [
            data.brandDna.brandIdentity?.branding?.typography?.fontFamilies?.primary,
            data.brandDna.brandIdentity?.branding?.typography?.fontFamilies?.heading,
          ].filter((f): f is string => !!f && f !== fontValue)
          
          return (
            <div key={typographyKey} className="space-y-3">
              <Label className="text-base font-semibold text-white">{label}</Label>
              
              <div>
                {showChip ? (
                  <div className="flex items-center gap-2 p-3 bg-gray-800/30 border border-gray-600/30 rounded-lg hover:border-gray-500/50 transition-all">
                    <span className="flex-1 text-base font-medium text-white" style={{ fontFamily: fontValue }}>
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
                      className="p-1.5 rounded-lg hover:bg-red-500/20 transition-colors group"
                    >
                      <X className="h-4 w-4 text-gray-400 group-hover:text-red-400 transition-colors" />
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

              {/* Font Preview */}
              {fontValue && (
                <div className="p-3 bg-gray-800/20 rounded-lg border border-gray-600/30">
                  <p className="text-white text-lg" style={{ fontFamily: fontValue }}>
                    The quick brown fox jumps over the lazy dog
                  </p>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
