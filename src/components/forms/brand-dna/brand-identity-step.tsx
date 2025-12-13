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
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { toast } from 'sonner'
import { 
  Building2, Target, Brain, Shield, Camera, 
  Loader2, Sparkles, X, Palette, FileText, Copy, Check
} from 'lucide-react'
import Image from 'next/image'
import { MultiSelectChips } from './multi-select-chips'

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

function FontInputWithSuggestions({ value, onChange, onAdd, existingFonts, placeholder = 'Type font name...' }: FontInputWithSuggestionsProps) {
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
}

export function BrandIdentityStep({ brandDna, onDataChange }: BrandIdentityStepProps) {
  const { user } = useAuth()
  const { currentWorkspace } = useWorkspace()
  const [logoUrl, setLogoUrl] = useState<string | undefined>(brandDna.brandIdentity?.branding?.logo)
  const [logoPreview, setLogoPreview] = useState<string | null>(brandDna.brandIdentity?.branding?.logo || null)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [shouldDeleteLogo, setShouldDeleteLogo] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [selectedValues, setSelectedValues] = useState<string[]>(
    Array.isArray(brandDna.brandIdentity?.values) 
      ? brandDna.brandIdentity.values 
      : brandDna.brandIdentity?.values 
        ? String(brandDna.brandIdentity.values).split(',').map(v => v.trim()).filter(v => v)
        : []
  )
  const [valuesInput, setValuesInput] = useState<string>('')
  const [industryOtherValue, setIndustryOtherValue] = useState<string>(
    brandDna.brandIdentity?.industry && !INDUSTRY_OPTIONS.includes(brandDna.brandIdentity.industry)
      ? brandDna.brandIdentity.industry
      : ''
  )
  const [websiteError, setWebsiteError] = useState<string | null>(null)
  const [isExtracting, setIsExtracting] = useState(false)
  const [typographyInputs, setTypographyInputs] = useState<{ primary?: string; heading?: string }>({})
  const [copiedHex, setCopiedHex] = useState<string | null>(null)
  const websiteValidationTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const isInitialMount = useRef(true)

  // Validate website URL
  const validateWebsite = (url: string): string | null => {
    if (!url || url.trim() === '') return null
    const trimmedUrl = url.trim()
    const domainPattern = /^(https?:\/\/)?(www\.)?[-a-zA-Z0-9@:%._\+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_\+.~#?&//=]*)$/
    if (!domainPattern.test(trimmedUrl)) {
      return 'Please enter a valid website URL'
    }
    const urlWithoutProtocol = trimmedUrl.replace(/^https?:\/\//, '').replace(/^www\./, '')
    const parts = urlWithoutProtocol.split('.')
    if (parts.length < 2 || parts[parts.length - 1].length < 2) {
      return 'Please enter a valid website URL with a domain and extension'
    }
    return null
  }

  const normalizeWebsiteUrl = (url: string): string => {
    if (!url || url.trim() === '') return ''
    return url.trim().replace(/^https?:\/\//, '')
  }

  // Autosave function
  const saveData = useCallback(async () => {
    if (!currentWorkspace) return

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

      const updatedBrandDna: BrandDNA = {
        ...brandDna,
        brandIdentity: brandIdentity as BrandIdentity,
        updatedAt: new Date()
      }

      await DatabaseService.setDoc(
        `brand_dna/${currentWorkspace.id}`,
        updatedBrandDna as unknown as Record<string, unknown>
      )

      onDataChange(updatedBrandDna)
      setShouldDeleteLogo(false)
    } catch (error) {
      console.error('Error saving brand identity:', error)
      toast.error('Failed to save changes')
    }
  }, [brandDna, logoUrl, selectedFile, shouldDeleteLogo, selectedValues, currentWorkspace, onDataChange])

  // Skip autosave on initial mount
  useEffect(() => {
    const timer = setTimeout(() => {
      isInitialMount.current = false
    }, 2000)
    return () => clearTimeout(timer)
  }, [])

  // Debounced autosave
  useEffect(() => {
    // Skip autosave on initial mount
    if (isInitialMount.current) return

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
  }, [brandDna.brandIdentity, selectedValues, logoPreview, selectedFile, shouldDeleteLogo, saveData])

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
    if (field === 'website') {
      if (websiteValidationTimeoutRef.current) {
        clearTimeout(websiteValidationTimeoutRef.current)
      }
      websiteValidationTimeoutRef.current = setTimeout(() => {
        const error = validateWebsite(value)
        setWebsiteError(error)
      }, 300)
      updateBrandIdentity('website', normalizeWebsiteUrl(value))
    } else {
      updateBrandIdentity(field as keyof BrandIdentity, value)
    }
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
        toast.error('File size must be less than 5MB')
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

  const handleExtractFromWebsite = async () => {
    if (!currentWorkspace || !user || !brandDna.brandIdentity?.website) {
      toast.error('Website URL is required')
      return
    }

    setIsExtracting(true)
    const toastId = toast.loading('Extracting brand information...', {
      duration: Infinity, // Keep it visible until we dismiss it
      className: '!bg-[#131720] border-0 [&>div]:text-[#5774F5] [&>div>div]:text-[#5774F5] [&>div>svg]:text-[#5774F5]',
      style: { backgroundColor: '#131720' },
    })

    try {
      const token = await user.getIdToken()
      const websiteUrl = brandDna.brandIdentity.website
      const fullUrl = websiteUrl.startsWith('http://') || websiteUrl.startsWith('https://')
        ? websiteUrl
        : `https://${websiteUrl}`

      const response = await fetch('/api/ai/brand/extract', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          website: fullUrl,
          workspaceId: currentWorkspace.id,
        }),
      })

      if (!response.ok) {
        throw new Error('Failed to extract brand information')
      }

      const result = await response.json()
      const extractedData = result.data

      // Update brand DNA with extracted data
      const updatedBrandIdentity: Partial<BrandIdentity> = {
        ...brandDna.brandIdentity,
      }

      if (extractedData.brandData) {
        const brandData = extractedData.brandData
        if (brandData.brandName) updatedBrandIdentity.brandName = brandData.brandName
        if (brandData.brandType) updatedBrandIdentity.brandType = brandData.brandType
        if (brandData.industry) updatedBrandIdentity.industry = brandData.industry
        if (brandData.tagline) updatedBrandIdentity.tagline = brandData.tagline
        if (brandData.mission) updatedBrandIdentity.mission = brandData.mission
        if (brandData.tone) updatedBrandIdentity.tone = brandData.tone
        if (brandData.energy) updatedBrandIdentity.energy = brandData.energy
        if (brandData.competitiveDifferentiators) {
          updatedBrandIdentity.competitiveDifferentiators = brandData.competitiveDifferentiators
        }
        if (brandData.values && Array.isArray(brandData.values)) {
          updatedBrandIdentity.values = brandData.values
          setSelectedValues(brandData.values)
        }
      }

      if (extractedData.branding) {
        updatedBrandIdentity.branding = {
          ...updatedBrandIdentity.branding,
          ...extractedData.branding
        }
        if (extractedData.branding.logo) {
          setLogoUrl(extractedData.branding.logo)
          setLogoPreview(extractedData.branding.logo)
        }
      }

      const updatedBrandDna: BrandDNA = {
        ...brandDna,
        brandIdentity: updatedBrandIdentity as BrandIdentity
      }

      await DatabaseService.setDoc(
        `brand_dna/${currentWorkspace.id}`,
        updatedBrandDna as unknown as Record<string, unknown>
      )

      onDataChange(updatedBrandDna)
      toast.success('Brand information extracted successfully', { 
        id: toastId,
        className: '!bg-[#131720] border-0 [&>div]:text-green-500 [&>div>div]:text-green-500 [&>div>svg]:text-green-500',
        style: { backgroundColor: '#131720' },
      })
    } catch (error) {
      console.error('Error extracting brand information:', error)
      toast.error('Failed to extract brand information', { 
        id: toastId,
        className: '!bg-[#131720] border-0 [&>div]:text-red-500 [&>div>div]:text-red-500 [&>div>svg]:text-red-500',
        style: { backgroundColor: '#131720' },
      })
    } finally {
      setIsExtracting(false)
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
        toast.error('Maximum of 5 selections allowed')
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
      toast.error('Failed to copy hex code')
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
    <div className="space-y-6">
      {/* Basic Information */}
      <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
        <div className="space-y-4">
          <div className="flex items-center gap-2 mb-6">
            <div className="p-2 bg-gradient-to-br from-blue-50 to-blue-100 rounded-lg">
              <Building2 className="h-5 w-5 text-blue-600" />
            </div>
            <h3 className="text-lg font-semibold text-palette-navy">Basic Information</h3>
          </div>
        
        {/* Brand Logo */}
        <div className="space-y-2">
          <Label>Brand Logo</Label>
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
                    alt="Brand logo"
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
                Upload your brand logo (square image, max 5MB)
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
                  Remove Logo
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Website URL */}
        <div className="space-y-2">
          <Label htmlFor="website">
            Website URL
          </Label>
          <div className="flex items-start gap-2">
            <div className="relative flex-1">
              <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 text-sm">
                https://
              </div>
              <Input
                id="website"
                value={brandDna.brandIdentity?.website || ''}
                onChange={(e) => handleChange('website', e.target.value)}
                onBlur={(e) => {
                  const error = validateWebsite(e.target.value)
                  setWebsiteError(error)
                }}
                placeholder="example.com"
                className={`pl-20 border-gray-300 ${websiteError ? 'border-red-300' : ''}`}
              />
            </div>
            {!websiteError && brandDna.brandIdentity?.website && (
              <Button
                type="button"
                onClick={handleExtractFromWebsite}
                disabled={isExtracting}
                size="sm"
                className="flex-shrink-0 whitespace-nowrap"
              >
                {isExtracting ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Extracting...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4 mr-2" />
                    Extract
                  </>
                )}
              </Button>
            )}
          </div>
          {websiteError && (
            <p className="text-xs text-red-600 mt-1">{websiteError}</p>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Brand Name */}
          <div className="space-y-2">
            <Label htmlFor="brandName">
              Brand Name <span className="text-red-500">*</span>
            </Label>
            <Input
              id="brandName"
              value={brandDna.brandIdentity?.brandName || ''}
              onChange={(e) => handleChange('brandName', e.target.value)}
              placeholder="e.g., Acme Corp"
              className="border-gray-300"
            />
          </div>

          {/* Brand Type */}
          <div className="space-y-2">
            <Label htmlFor="brandType">
              Brand Type <span className="text-red-500">*</span>
            </Label>
            <Select
              value={brandDna.brandIdentity?.brandType || ''}
              onValueChange={(value) => handleChange('brandType', value)}
            >
              <SelectTrigger className="border-gray-300">
                <SelectValue placeholder="Select type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="personal">Personal</SelectItem>
                <SelectItem value="business">Business</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Industry */}
          <div className="space-y-2">
            <Label htmlFor="industry">
              Industry <span className="text-red-500">*</span>
            </Label>
            <Select
              value={INDUSTRY_OPTIONS.includes(brandDna.brandIdentity?.industry || '') 
                ? (brandDna.brandIdentity?.industry || '') 
                : brandDna.brandIdentity?.industry ? 'Other' : ''}
              onValueChange={handleIndustryChange}
            >
              <SelectTrigger className="border-gray-300">
                <SelectValue placeholder="Select industry" />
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
                placeholder="Specify industry..."
                className="border-gray-300"
              />
            )}
          </div>

          {/* Tagline */}
          <div className="space-y-2">
            <Label htmlFor="tagline">
              Tagline / Slogan
            </Label>
            <Input
              id="tagline"
              value={brandDna.brandIdentity?.tagline || ''}
              onChange={(e) => handleChange('tagline', e.target.value)}
              placeholder="e.g., Innovation that inspires"
              className="border-gray-300"
            />
          </div>
        </div>

        {/* Color Palette */}
        <div className="space-y-4 mt-6 pt-6 border-t border-gray-200">
          <div className="flex items-center gap-2 mb-4">
            <div className="p-2 bg-gradient-to-br from-purple-50 to-purple-100 rounded-lg">
              <Palette className="h-5 w-5 text-purple-600" />
            </div>
            <h3 className="text-lg font-semibold text-palette-navy">Color Palette</h3>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-3 gap-4">
            {['primary', 'secondary', 'accent', 'background', 'textPrimary', 'textSecondary'].map((colorKey) => {
              const hex = brandDna.brandIdentity?.branding?.colors?.[colorKey as keyof typeof brandDna.brandIdentity.branding.colors] || ''
              const label = colorKey === 'textPrimary' ? 'Text Primary' : colorKey === 'textSecondary' ? 'Text Secondary' : colorKey.charAt(0).toUpperCase() + colorKey.slice(1)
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
                        title={`Edit ${label}`}
                      />
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          if (hex) handleCopyHex(hex)
                        }}
                        className="absolute -top-1 -right-1 w-6 h-6 bg-white rounded-full shadow-md border-2 border-gray-200 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-gray-50 hover:scale-110"
                        title="Copy hex"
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
                        className="h-8 text-sm px-2 py-1 w-full bg-white border border-gray-200 rounded-md focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all font-mono"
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
        <div className="space-y-4 mt-6 pt-6 border-t border-gray-200">
          <div className="flex items-center gap-2 mb-4">
            <div className="p-2 bg-gradient-to-br from-indigo-50 to-indigo-100 rounded-lg">
              <FileText className="h-5 w-5 text-indigo-600" />
            </div>
            <h3 className="text-lg font-semibold text-palette-navy">Typography</h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {['primary', 'heading'].map((typographyKey) => {
              const fontValue = brandDna.brandIdentity?.branding?.typography?.fontFamilies?.[typographyKey as keyof typeof brandDna.brandIdentity.branding.typography.fontFamilies] || ''
              const label = typographyKey.charAt(0).toUpperCase() + typographyKey.slice(1) + ' font'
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
                        placeholder={`Type ${typographyKey} font...`}
                      />
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
        </div>
      </div>

      {/* Brand Story */}
      <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
        <div className="space-y-4">
          <div className="flex items-center gap-2 mb-6">
            <div className="p-2 bg-gradient-to-br from-green-50 to-green-100 rounded-lg">
              <Target className="h-5 w-5 text-green-600" />
            </div>
            <h3 className="text-lg font-semibold text-palette-navy">Brand Story</h3>
          </div>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="mission">
              Mission Statement <span className="text-red-500">*</span>
            </Label>
            <Textarea
              id="mission"
              value={brandDna.brandIdentity?.mission || ''}
              onChange={(e) => handleChange('mission', e.target.value)}
              placeholder="Describe your brand's purpose"
              rows={4}
              className="border-gray-300 resize-y"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="competitiveDifferentiators">
              What Makes You Unique? <span className="text-red-500">*</span>
            </Label>
            <Textarea
              id="competitiveDifferentiators"
              value={brandDna.brandIdentity?.competitiveDifferentiators || ''}
              onChange={(e) => handleChange('competitiveDifferentiators', e.target.value)}
              placeholder="What sets you apart"
              rows={4}
              className="border-gray-300 resize-y"
            />
          </div>
        </div>
        </div>
      </div>

      {/* Brand Personality */}
      <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
        <div className="space-y-4">
          <div className="flex items-center gap-2 mb-6">
            <div className="p-2 bg-gradient-to-br from-orange-50 to-orange-100 rounded-lg">
              <Brain className="h-5 w-5 text-orange-600" />
            </div>
            <h3 className="text-lg font-semibold text-palette-navy">Brand Personality</h3>
          </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="tone">
              Tone <span className="text-red-500">*</span>
            </Label>
            <Textarea
              id="tone"
              value={brandDna.brandIdentity?.tone || ''}
              onChange={(e) => handleChange('tone', e.target.value)}
              placeholder="e.g., Professional, Casual, Friendly"
              rows={3}
              className="border-gray-300 resize-y"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="energy">
              Energy <span className="text-red-500">*</span>
            </Label>
            <Textarea
              id="energy"
              value={brandDna.brandIdentity?.energy || ''}
              onChange={(e) => handleChange('energy', e.target.value)}
              placeholder="e.g., Energetic, Calm, Professional"
              rows={3}
              className="border-gray-300 resize-y"
            />
          </div>
        </div>
        </div>
      </div>

      {/* Core Values */}
      <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
        <div className="space-y-4">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-2">
              <div className="p-2 bg-gradient-to-br from-amber-50 to-amber-100 rounded-lg">
                <Shield className="h-5 w-5 text-amber-600" />
              </div>
              <Label className="text-lg font-semibold text-palette-navy">
                Core Values <span className="text-red-500">*</span>
              </Label>
            </div>
          <Badge variant="outline">
            {selectedValues.length} / {MAX_CHIP_SELECTIONS}
          </Badge>
        </div>
        <MultiSelectChips
          options={VALUES_OPTIONS}
          selected={selectedValues}
          onChange={handleValuesChipsChange}
          colorClass="bg-palette-navy"
        />
        <Input
          value={valuesInput}
          onChange={(e) => setValuesInput(e.target.value)}
          onKeyDown={handleAddValueChip}
          placeholder="Type and press Enter to add custom value..."
          className="border-gray-300"
        />
        </div>
      </div>
    </div>
  )
}

