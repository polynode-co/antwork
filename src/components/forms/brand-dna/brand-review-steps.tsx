"use client"

import React, { useState, useRef, useCallback } from 'react'
import { BrandDNA, BrandIdentity, BrandingInfo } from '@/types/database'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toast } from 'sonner'
import { Camera, X, Check } from 'lucide-react'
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
    <div className="relative !bg-white/5 rounded-xl px-4 py-2 flex items-center">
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
        className="!border-0 !bg-transparent focus:ring-0 focus-visible:ring-0 placeholder:text-gray-500 text-palette-cream/90 h-10 px-3 text-base !shadow-none"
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

// Combined Brand Identity Step (Logo, Name, Colors, Typography)
export function BasicInformationStep({ data, onChange, onFileSelect }: BrandReviewStepProps) {
  const t = useTranslations('dashboard.brandDna.forms.brandIdentity')
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [copiedHex, setCopiedHex] = useState<string | null>(null)
  const [typographyInputs, setTypographyInputs] = useState<{ primary?: string; heading?: string }>({})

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

  const typographyFields = [
    { key: 'primary', label: t('typography.primaryFont.label') },
    { key: 'heading', label: t('typography.headingFont.label') },
  ]

  return (
    <div className="space-y-10 w-full">
      {/* Top Section: Logo + Brand Name + Website */}
      <div className="flex flex-col md:flex-row gap-6 items-start">
        {/* Brand Logo */}
        <div className="flex-shrink-0">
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
              <div className="relative w-24 h-24 md:w-28 md:h-28 rounded-xl overflow-hidden bg-gray-800/30 hover:bg-gray-700/30 transition-all">
                <Image
                  src={data.logoPreview.includes('firebasestorage.googleapis.com')
                    ? `/api/image/proxy?url=${encodeURIComponent(data.logoPreview)}`
                    : data.logoPreview}
                  alt={t('basicInformation.brandLogo.alt')}
                  fill
                  className="object-contain p-2"
                  unoptimized
                />
                <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                  <Camera className="w-6 h-6 text-white" />
                </div>
              </div>
            ) : (
              <div className="w-24 h-24 md:w-28 md:h-28 rounded-xl border-2 border-dashed border-gray-600/50 flex flex-col items-center justify-center bg-gray-800/30 hover:bg-gray-700/30 hover:border-gray-500/50 transition-all group-hover:scale-105">
                <Camera className="w-8 h-8 text-gray-400 mb-1" />
                <span className="text-xs text-gray-400">{t('basicInformation.brandLogo.uploadInstruction')}</span>
              </div>
            )}
          </div>
        </div>

        {/* Brand Name + Website */}
        <div className="flex-1 space-y-2 w-full">
          <Label htmlFor="brandName" className="text-xs font-bold text-gray-500 uppercase tracking-wide">
            {t('basicInformation.brandName.label')}
          </Label>
          <Input
            id="brandName"
            value={data.brandDna.brandIdentity?.brandName || ''}
            onChange={(e) => handleChange('brandName', e.target.value)}
            placeholder={t('basicInformation.brandName.placeholder')}
            className="!border-0 !bg-white/5 focus:ring-0 focus-visible:ring-0 placeholder:text-gray-600 text-white text-2xl md:text-3xl font-bold h-auto py-3 px-4 !shadow-none rounded-xl"
          />
          <div className="flex items-center gap-1 text-gray-500 text-sm">
            <span>https://</span>
            <span className="text-gray-400">{data.brandDna.brandIdentity?.website || 'example.com'}</span>
          </div>
        </div>
      </div>

      {/* Color Palette Section */}
      <div className="space-y-4">
        <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wide">{t('colorPalette.title')}</h3>
        <div className="grid grid-cols-3 md:grid-cols-6 gap-3 md:gap-4">
          {colorFields.map(({ key: colorKey }) => {
            const hex = data.brandDna.brandIdentity?.branding?.colors?.[colorKey as keyof typeof data.brandDna.brandIdentity.branding.colors] || ''
            const labelKey = colorKey === 'textPrimary' ? 'textPrimary' : colorKey === 'textSecondary' ? 'textSecondary' : colorKey
            const label = t(`colorPalette.colors.${labelKey}`)

            return (
              <div key={colorKey} className="flex flex-col items-center gap-2">
                <div className="relative">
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
                    className="w-12 h-12 md:w-14 md:h-14 rounded-xl cursor-pointer border-2 border-white/10 hover:border-white/30 hover:scale-105 transition-all [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch]:rounded-xl [&::-moz-color-swatch]:border-0 [&::-moz-color-swatch]:rounded-xl"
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
                <p className="text-xs text-gray-400 text-center truncate w-full">{label}</p>
                <button
                  onClick={() => hex && handleCopyHex(hex)}
                  className="text-xs font-mono text-gray-600 hover:text-white transition-colors flex items-center gap-1"
                  title={t('colorPalette.copyHex')}
                >
                  {hex || '#000000'}
                  {copiedHex === hex && hex && <Check className="w-3 h-3 text-green-400" />}
                </button>
              </div>
            )
          })}
        </div>
      </div>

      {/* Typography Section */}
      <div className="space-y-4">
        <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wide">{t('typography.title')}</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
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
              <div key={typographyKey} className="space-y-2">
                <Label className="text-xs text-gray-500">{label}</Label>

                {showChip ? (
                  <div className="flex items-center gap-2 group !bg-white/5 rounded-xl px-4 py-2">
                    <span className="flex-1 text-lg font-medium text-palette-cream/90" style={{ fontFamily: fontValue }}>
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
                      className="p-1 rounded opacity-0 group-hover:opacity-100 hover:bg-red-500/20 transition-all"
                    >
                      <X className="h-4 w-4 text-gray-400 hover:text-red-400 transition-colors" />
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

                {/* Font Preview */}
                {fontValue && (
                  <p className="text-sm text-gray-500" style={{ fontFamily: fontValue }}>
                    The quick brown fox jumps over the lazy dog
                  </p>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

// Keep ColorPaletteStep and TypographyStep exports for backwards compatibility but they're no longer used
export function ColorPaletteStep({ data, onChange }: Omit<BrandReviewStepProps, 'onFileSelect'>) {
  return <BasicInformationStep data={data} onChange={onChange} onFileSelect={() => {}} />
}

export function TypographyStep({ data, onChange }: Omit<BrandReviewStepProps, 'onFileSelect'>) {
  return <BasicInformationStep data={data} onChange={onChange} onFileSelect={() => {}} />
}
