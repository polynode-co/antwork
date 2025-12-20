"use client"

import React, { useState, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Heart, Users, Sparkles, CheckCircle2, Loader2, Camera, Pencil } from 'lucide-react'
import { cn } from '@/components/ui/utils'
import { BrandDnaFormContent } from '@/components/forms/brand-dna/brand-dna-form-content'
import { BrandDNA, BrandIdentity, TargetAudience } from '@/types/database'
import Image from 'next/image'
import { toast } from 'sonner'

// Types for extracted data
interface BrandingColors {
  primary?: string
  secondary?: string
  accent?: string
  background?: string
  textPrimary?: string
  textSecondary?: string
}

interface BrandingFont {
  family: string
}

interface BrandingInfo {
  logo?: string
  colors?: BrandingColors
  fonts?: BrandingFont[]
}

interface BrandData {
  brandName?: string
  brandType?: 'personal' | 'business'
  industry?: string
  tagline?: string
  mission?: string
  values?: string[]
  tone?: string
  energy?: string
  competitiveDifferentiators?: string
  website?: string
}

interface TargetAudienceData {
  targetAudience?: string
  ageRange?: string[]
  gender?: string
  location?: string[]
  incomeLevel?: string
  businessType?: string
  interests?: string[]
  lifestyle?: string[]
  painPoints?: string
  goals?: string
  influencers?: string
  buyingMotivations?: string[]
  decisionStyle?: string[]
  favoritePlatforms?: string[]
  brandPerception?: string[]
}

interface AIInsights {
  personality?: string
  toneDescription?: string
  visualIdentity?: string
  audienceInsight?: string
  recommendations?: string[]
}

export interface ExtractedBrandData {
  branding?: BrandingInfo
  brandData?: BrandData
  targetAudience?: TargetAudienceData
  insights?: AIInsights
}

interface BrandExtractionReviewV2Props {
  extractedData: ExtractedBrandData
  onSave: (data: ExtractedBrandData) => void | Promise<void>
  workspaceId: string
  className?: string
  isSliding?: boolean
}

export function BrandExtractionReviewV2({
  extractedData: initialData,
  onSave,
  workspaceId,
  className,
  isSliding = false,
}: BrandExtractionReviewV2Props) {
  const [currentStep, setCurrentStep] = useState(1)
  const [isSaving, setIsSaving] = useState(false)
  const [logoPreview, setLogoPreview] = useState<string | null>(null)
  const [isEditingBrandName, setIsEditingBrandName] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  
  // Convert extracted data to BrandDNA format
  const [brandDna, setBrandDna] = useState<BrandDNA>(() => {
    const brandIdentity: Partial<BrandIdentity> = {}
    
    // Set website URL from extracted data if available
    if (initialData.brandData?.website) {
      brandIdentity.website = initialData.brandData.website
    }
    
    if (initialData.branding) {
      brandIdentity.branding = initialData.branding
    }
    
    if (initialData.brandData) {
      const { brandName, brandType, industry, tagline, mission, values, competitiveDifferentiators, tone, energy } = initialData.brandData
      if (brandName) brandIdentity.brandName = brandName
      if (brandType) brandIdentity.brandType = brandType
      if (industry) brandIdentity.industry = industry
      if (tagline) brandIdentity.tagline = tagline
      if (mission) brandIdentity.mission = mission
      if (values && Array.isArray(values)) brandIdentity.values = values
      if (competitiveDifferentiators) brandIdentity.competitiveDifferentiators = competitiveDifferentiators
      if (tone) brandIdentity.tone = tone
      if (energy) brandIdentity.energy = energy
    }
    
    const targetAudience: Partial<TargetAudience> = initialData.targetAudience ? { ...initialData.targetAudience } : {}

    return {
      workspaceId,
      brandIdentity: brandIdentity as BrandIdentity,
      targetAudience: targetAudience as TargetAudience,
      contentGuidelines: {}
    }
  })

  const handleSave = async () => {
    setIsSaving(true)
    try {
      // Convert BrandDNA back to ExtractedBrandData format
      const extractedData: ExtractedBrandData = {
        branding: brandDna.brandIdentity?.branding,
        brandData: {
          brandName: brandDna.brandIdentity?.brandName,
          brandType: brandDna.brandIdentity?.brandType,
          industry: brandDna.brandIdentity?.industry,
          tagline: brandDna.brandIdentity?.tagline,
          mission: brandDna.brandIdentity?.mission,
          values: brandDna.brandIdentity?.values,
          tone: brandDna.brandIdentity?.tone,
          energy: brandDna.brandIdentity?.energy,
          competitiveDifferentiators: brandDna.brandIdentity?.competitiveDifferentiators,
          website: brandDna.brandIdentity?.website,
        },
        targetAudience: brandDna.targetAudience,
        insights: initialData.insights
      }
      
      await onSave(extractedData)
    } finally {
      setIsSaving(false)
    }
  }

  const handleDataChange = (updatedBrandDna: BrandDNA) => {
    setBrandDna(updatedBrandDna)
  }

  // Calculate completion status for each tab
  const hasBrandIdentityData = Boolean(
    brandDna.brandIdentity?.brandName ||
    brandDna.brandIdentity?.industry ||
    brandDna.brandIdentity?.tagline ||
    brandDna.brandIdentity?.mission
  )

  const hasTargetAudienceData = Boolean(
    brandDna.targetAudience?.targetAudience ||
    brandDna.targetAudience?.ageRange?.length ||
    brandDna.targetAudience?.interests?.length
  )

  // Get logo and brand name from extracted data
  const logoUrl = logoPreview || brandDna.brandIdentity?.branding?.logo
  const brandName = brandDna.brandIdentity?.brandName || initialData.brandData?.brandName || 'Your Brand'
  
  // Helper to get image URL (handle Firebase Storage URLs)
  const getImageUrl = (url: string | undefined) => {
    if (!url) return null
    if (url.includes('firebasestorage.googleapis.com')) {
      return `/api/image/proxy?url=${encodeURIComponent(url)}`
    }
    return url
  }

  // Get icon from brand name (first letter)
  const getBrandIcon = (name: string) => {
    if (name.length <= 2) return name.toUpperCase()
    return name.substring(0, 1).toUpperCase()
  }

  // Handle logo file selection
  const handleLogoFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      if (file.size > 5 * 1024 * 1024) {
        toast.error('File size must be less than 5MB')
        return
      }
      const reader = new FileReader()
      reader.onloadend = () => {
        const result = reader.result as string
        setLogoPreview(result)
        // Update brandDna with new logo
        const updatedBrandDna: BrandDNA = {
          ...brandDna,
          brandIdentity: {
            ...brandDna.brandIdentity,
            branding: {
              ...brandDna.brandIdentity?.branding,
              logo: result
            }
          } as BrandIdentity
        }
        setBrandDna(updatedBrandDna)
      }
      reader.readAsDataURL(file)
    }
  }

  // Handle brand name change
  const handleBrandNameChange = (value: string) => {
    const updatedBrandDna: BrandDNA = {
      ...brandDna,
      brandIdentity: {
        ...brandDna.brandIdentity,
        brandName: value
      } as BrandIdentity
    }
    setBrandDna(updatedBrandDna)
  }

  return (
    <div
      className={cn(
        "fixed inset-0 z-50 bg-white overflow-hidden flex flex-col",
        "transition-transform duration-500 ease-out",
        isSliding ? "translate-x-0" : "translate-x-full",
        className
      )}
    >
      {/* Top Header with Logo and Brand Name */}
      <div className="border-b border-gray-300 bg-white shadow-sm">
        <div className="max-w-full mx-auto px-8 py-6">
          <div className="flex items-center justify-between">
            {/* Left: Logo and Brand Info */}
            <div className="flex items-center gap-5">
              {/* Editable Logo */}
              <div className="relative group">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleLogoFileSelect}
                  className="hidden"
                />
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="relative w-20 h-20 border-2 border-gray-300 rounded-xl overflow-hidden bg-white shadow-sm flex-shrink-0 hover:border-palette-orange transition-all duration-200 group-hover:shadow-md"
                >
                  {logoUrl ? (
                    <Image
                      src={getImageUrl(logoUrl) || logoUrl}
                      alt={`${brandName} logo`}
                      fill
                      className="object-contain p-3"
                      unoptimized
                    />
                  ) : (
                    <div className="w-full h-full bg-gray-50 flex items-center justify-center">
                      <span className="text-gray-400 font-bold text-2xl">
                        {getBrandIcon(brandName)}
                      </span>
                    </div>
                  )}
                  {/* Edit overlay */}
                  <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-all duration-200 flex items-center justify-center">
                    <Camera className="w-5 h-5 text-white opacity-0 group-hover:opacity-100 transition-opacity duration-200" />
                  </div>
                </button>
              </div>
              
              {/* Editable Brand Name and Title */}
              <div className="flex-1 min-w-0">
                {isEditingBrandName ? (
                  <Input
                    value={brandName}
                    onChange={(e) => handleBrandNameChange(e.target.value)}
                    onBlur={() => setIsEditingBrandName(false)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        setIsEditingBrandName(false)
                      }
                      if (e.key === 'Escape') {
                        setIsEditingBrandName(false)
                      }
                    }}
                    className="text-2xl font-bold text-palette-navy tracking-tight h-auto py-2 px-3 border-2 border-palette-orange focus:border-palette-orange focus:ring-2 focus:ring-palette-orange/20"
                    autoFocus
                  />
                ) : (
                  <div className="flex items-center gap-2 group">
                    <h1 
                      className="text-2xl font-bold text-palette-navy tracking-tight cursor-pointer hover:text-palette-orange transition-colors"
                      onClick={() => setIsEditingBrandName(true)}
                    >
                      {brandName}
                    </h1>
                    <button
                      onClick={() => setIsEditingBrandName(true)}
                      className="opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <Pencil className="w-4 h-4 text-gray-400 hover:text-palette-orange" />
                    </button>
                  </div>
                )}
                <div className="flex items-center gap-2 mt-1.5">
                  <Sparkles className="w-4 h-4 text-palette-orange flex-shrink-0" />
                  <p className="text-sm text-gray-600">
                    Review Your Brand Identity
                  </p>
                </div>
              </div>
            </div>

            {/* Right: Subtitle */}
            <div className="hidden md:block">
              <p className="text-sm text-gray-600">
                Review and refine the extracted information
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Area with Sidebar */}
      <div className="flex-1 overflow-hidden flex">
        {/* Left Sidebar - Navigation */}
        <div className="w-64 border-r border-gray-300 bg-white flex-shrink-0 flex flex-col">
          <div className="p-4 border-b border-gray-300">
            <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">
              Sections
            </h2>
          </div>
          
          <nav className="flex-1 p-4 space-y-2">
            <button
              onClick={() => setCurrentStep(1)}
              className={cn(
                "w-full flex items-center gap-3 px-4 py-3 text-sm font-semibold rounded-lg transition-all duration-200 relative group",
                currentStep === 1
                  ? "bg-palette-orange/10 text-palette-navy border-2 border-palette-orange"
                  : "text-gray-600 hover:bg-gray-50 hover:text-palette-navy border-2 border-transparent"
              )}
            >
              <Heart className={cn(
                "w-4 h-4 flex-shrink-0 transition-colors duration-200",
                currentStep === 1 ? "text-palette-orange" : "text-gray-400 group-hover:text-palette-orange/70"
              )} />
              <span className="flex-1 text-left">Brand Identity</span>
              {hasBrandIdentityData && (
                <CheckCircle2 className="w-4 h-4 text-palette-orange flex-shrink-0" />
              )}
            </button>

            <button
              onClick={() => setCurrentStep(2)}
              className={cn(
                "w-full flex items-center gap-3 px-4 py-3 text-sm font-semibold rounded-lg transition-all duration-200 relative group",
                currentStep === 2
                  ? "bg-palette-orange/10 text-palette-navy border-2 border-palette-orange"
                  : "text-gray-600 hover:bg-gray-50 hover:text-palette-navy border-2 border-transparent"
              )}
            >
              <Users className={cn(
                "w-4 h-4 flex-shrink-0 transition-colors duration-200",
                currentStep === 2 ? "text-palette-orange" : "text-gray-400 group-hover:text-palette-orange/70"
              )} />
              <span className="flex-1 text-left">Target Audience</span>
              {hasTargetAudienceData && (
                <CheckCircle2 className="w-4 h-4 text-palette-orange flex-shrink-0" />
              )}
            </button>
          </nav>
        </div>

        {/* Right Content Area */}
        <div className="flex-1 overflow-y-auto bg-white">
          <div className="w-full px-8 py-10">
            <BrandDnaFormContent
              brandDna={brandDna}
              currentStep={currentStep}
              onDataChange={handleDataChange}
              workspaceId={workspaceId}
              disableAutosave={true}
            />
          </div>
        </div>
      </div>

      {/* Footer with Save Button */}
      <div className="border-t border-gray-300 bg-white shadow-lg px-6 py-5">
        <div className="flex items-center justify-between">
          <div className="text-sm text-gray-600">
            {currentStep === 1 && hasBrandIdentityData && (
              <span className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-palette-orange" />
                Brand identity information ready
              </span>
            )}
            {currentStep === 2 && hasTargetAudienceData && (
              <span className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-palette-orange" />
                Target audience information ready
              </span>
            )}
          </div>
          <Button
            onClick={handleSave}
            disabled={isSaving}
            size="lg"
            className="bg-palette-orange text-white hover:bg-palette-orange/90 min-w-[200px] shadow-md hover:shadow-lg transition-all duration-200"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Saving...
              </>
            ) : (
              'Save & Continue'
            )}
          </Button>
        </div>
      </div>
    </div>
  )
}
