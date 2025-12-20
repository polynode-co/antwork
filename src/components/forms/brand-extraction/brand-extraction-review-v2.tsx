"use client"

import React, { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Heart, Users, Sparkles } from 'lucide-react'
import { cn } from '@/components/ui/utils'
import { BrandDnaFormContent } from '@/components/forms/brand-dna/brand-dna-form-content'
import { BrandDNA, BrandIdentity, TargetAudience } from '@/types/database'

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

export interface ExtractedBrandData {
  branding?: BrandingInfo
  brandData?: BrandData
  targetAudience?: TargetAudienceData
  insights?: any
}

interface BrandExtractionReviewV2Props {
  extractedData: ExtractedBrandData
  onSave: (data: ExtractedBrandData) => void | Promise<void>
  workspaceId: string
  websiteUrl?: string
  className?: string
  isSliding?: boolean
}

export function BrandExtractionReviewV2({
  extractedData: initialData,
  onSave,
  workspaceId,
  websiteUrl,
  className,
  isSliding = false,
}: BrandExtractionReviewV2Props) {
  const [currentStep, setCurrentStep] = useState(1)
  const [isSaving, setIsSaving] = useState(false)
  
  // Convert extracted data to BrandDNA format
  const [brandDna, setBrandDna] = useState<BrandDNA>(() => {
    const brandIdentity: Partial<BrandIdentity> = {}
    
    // Set website URL if provided
    if (websiteUrl) {
      // Normalize the URL (remove https:// prefix if present)
      const normalizedUrl = websiteUrl.replace(/^https?:\/\//, '')
      brandIdentity.website = normalizedUrl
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

  return (
    <div
      className={cn(
        "fixed inset-0 z-50 bg-white overflow-hidden flex flex-col",
        "transition-transform duration-400 ease-out",
        isSliding ? "translate-x-0" : "translate-x-full",
        className
      )}
    >
      {/* Header with Tabs */}
      <div className="border-b border-gray-200/60 bg-white">
        <div className="max-w-6xl mx-auto px-6 py-4">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <Sparkles className="w-6 h-6 text-palette-orange" />
              <h1 className="text-2xl font-bold text-palette-navy">Review Your Brand Identity</h1>
            </div>
          </div>
          
          <Tabs value={currentStep.toString()} onValueChange={(value) => setCurrentStep(parseInt(value))}>
            <TabsList className="grid w-full max-w-2xl grid-cols-2 bg-transparent p-0 h-auto gap-1">
              <TabsTrigger 
                value="1"
                className={cn(
                  "flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium transition-all rounded-none border-b-2",
                  "data-[state=active]:bg-transparent data-[state=active]:text-palette-navy data-[state=active]:border-palette-orange",
                  "data-[state=inactive]:text-gray-600 hover:text-palette-navy hover:border-gray-300 border-transparent"
                )}
              >
                <Heart className={cn(
                  "w-4 h-4 flex-shrink-0",
                  currentStep === 1 ? "text-palette-orange" : "text-gray-400"
                )} />
                <span className="truncate">Brand Identity</span>
              </TabsTrigger>
              <TabsTrigger 
                value="2"
                className={cn(
                  "flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium transition-all rounded-none border-b-2",
                  "data-[state=active]:bg-transparent data-[state=active]:text-palette-navy data-[state=active]:border-palette-orange",
                  "data-[state=inactive]:text-gray-600 hover:text-palette-navy hover:border-gray-300 border-transparent"
                )}
              >
                <Users className={cn(
                  "w-4 h-4 flex-shrink-0",
                  currentStep === 2 ? "text-palette-orange" : "text-gray-400"
                )} />
                <span className="truncate">Target Audience</span>
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-6xl mx-auto px-6 py-8">
          <BrandDnaFormContent
            brandDna={brandDna}
            currentStep={currentStep}
            onDataChange={handleDataChange}
            workspaceId={workspaceId}
            disableAutosave={true}
          />
        </div>
      </div>

      {/* Footer with Save Button */}
      <div className="border-t border-gray-200/60 bg-white px-6 py-4">
        <div className="max-w-6xl mx-auto flex justify-end">
          <Button
            onClick={handleSave}
            disabled={isSaving}
            size="lg"
            className="bg-palette-orange text-white hover:bg-palette-orange/90 min-w-[200px]"
          >
            {isSaving ? 'Saving...' : 'Save & Continue'}
          </Button>
        </div>
      </div>
    </div>
  )
}
