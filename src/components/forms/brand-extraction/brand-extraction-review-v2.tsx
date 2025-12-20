"use client"

import React, { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Heart, Users, CheckCircle2, Loader2, Sparkles, Lightbulb } from 'lucide-react'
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
  
  // Helper to normalize website URL (remove https:// prefix)
  const normalizeWebsiteUrl = (url: string): string => {
    if (!url || url.trim() === '') return ''
    return url.trim().replace(/^https?:\/\//, '')
  }
  
  // Convert extracted data to BrandDNA format
  const [brandDna, setBrandDna] = useState<BrandDNA>(() => {
    const brandIdentity: Partial<BrandIdentity> = {}
    
    // Set website URL from extracted data if available (normalize to remove https://)
    if (initialData.brandData?.website) {
      brandIdentity.website = normalizeWebsiteUrl(initialData.brandData.website)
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
    
    // Include AI-generated insights in brand identity
    if (initialData.insights) {
      if (initialData.insights.personality) brandIdentity.brandPersonality = initialData.insights.personality
      if (initialData.insights.toneDescription) brandIdentity.toneDescription = initialData.insights.toneDescription
      if (initialData.insights.visualIdentity) brandIdentity.visualIdentity = initialData.insights.visualIdentity
      if (initialData.insights.audienceInsight) brandIdentity.audienceInsight = initialData.insights.audienceInsight
      if (initialData.insights.recommendations && Array.isArray(initialData.insights.recommendations)) {
        brandIdentity.recommendations = initialData.insights.recommendations
      }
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
      // Convert BrandDNA back to ExtractedBrandData format (insights are now in brandIdentity)
      // Ensure website is normalized (no https:// prefix)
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
          website: brandDna.brandIdentity?.website ? normalizeWebsiteUrl(brandDna.brandIdentity.website) : undefined,
        },
        targetAudience: brandDna.targetAudience,
        insights: {
          personality: brandDna.brandIdentity?.brandPersonality,
          toneDescription: brandDna.brandIdentity?.toneDescription,
          visualIdentity: brandDna.brandIdentity?.visualIdentity,
          audienceInsight: brandDna.brandIdentity?.audienceInsight,
          recommendations: brandDna.brandIdentity?.recommendations,
        }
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

  const hasAIInsights = Boolean(
    brandDna.brandIdentity?.brandPersonality ||
    brandDna.brandIdentity?.toneDescription ||
    brandDna.brandIdentity?.visualIdentity ||
    brandDna.brandIdentity?.audienceInsight ||
    brandDna.brandIdentity?.recommendations?.length
  )


  return (
    <div
      className={cn(
        "fixed inset-0 z-50 bg-white overflow-hidden flex flex-col",
        "transition-transform duration-500 ease-out",
        isSliding ? "translate-x-0" : "translate-x-full",
        className
      )}
    >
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

            <button
              onClick={() => setCurrentStep(3)}
              className={cn(
                "w-full flex items-center gap-3 px-4 py-3 text-sm font-semibold rounded-lg transition-all duration-200 relative group",
                currentStep === 3
                  ? "bg-palette-orange/10 text-palette-navy border-2 border-palette-orange"
                  : "text-gray-600 hover:bg-gray-50 hover:text-palette-navy border-2 border-transparent"
              )}
            >
              <Sparkles className={cn(
                "w-4 h-4 flex-shrink-0 transition-colors duration-200",
                currentStep === 3 ? "text-palette-orange" : "text-gray-400 group-hover:text-palette-orange/70"
              )} />
              <span className="flex-1 text-left">AI Insights</span>
              {hasAIInsights && (
                <CheckCircle2 className="w-4 h-4 text-palette-orange flex-shrink-0" />
              )}
            </button>
          </nav>

          {/* Save Button at Bottom of Sidebar */}
          <div className="p-4 border-t border-gray-300">
            <Button
              onClick={handleSave}
              disabled={isSaving}
              size="lg"
              className="w-full bg-palette-orange text-white hover:bg-palette-orange/90 shadow-md hover:shadow-lg transition-all duration-200"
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

        {/* Right Content Area */}
        <div className="flex-1 overflow-y-auto bg-white">
          <div className="w-full px-8 py-10">
            {currentStep === 3 ? (
              // AI Insights Section
              <div className="max-w-6xl mx-auto">
                <div className="flex items-center gap-3 mb-8">
                  <div className="p-3 bg-gradient-to-br from-purple-50 to-purple-100 rounded-xl">
                    <Sparkles className="h-6 w-6 text-purple-600" />
                  </div>
                  <div>
                    <h2 className="text-2xl font-bold text-palette-navy">AI-Generated Brand Insights</h2>
                    <p className="text-sm text-gray-600 mt-1">Discover deeper understanding of your brand identity</p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-6">
                  {/* Brand Personality */}
                  {brandDna.brandIdentity?.brandPersonality && (
                    <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
                      <div className="flex items-start gap-3 mb-3">
                        <Heart className="w-5 h-5 text-rose-500 mt-1 flex-shrink-0" />
                        <div className="flex-1">
                          <h3 className="text-lg font-semibold text-palette-navy mb-2">Brand Personality</h3>
                          <p className="text-gray-700 leading-relaxed">{brandDna.brandIdentity.brandPersonality}</p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Tone Description */}
                  {brandDna.brandIdentity?.toneDescription && (
                    <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
                      <div className="flex items-start gap-3 mb-3">
                        <div className="w-5 h-5 text-blue-500 mt-1 flex-shrink-0 font-serif text-xl">T</div>
                        <div className="flex-1">
                          <h3 className="text-lg font-semibold text-palette-navy mb-2">Communication Tone</h3>
                          <p className="text-gray-700 leading-relaxed">{brandDna.brandIdentity.toneDescription}</p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Visual Identity */}
                  {brandDna.brandIdentity?.visualIdentity && (
                    <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
                      <div className="flex items-start gap-3 mb-3">
                        <div className="w-5 h-5 text-purple-500 mt-1 flex-shrink-0">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <circle cx="12" cy="12" r="10" />
                            <path d="M12 8v4M12 16h.01" />
                          </svg>
                        </div>
                        <div className="flex-1">
                          <h3 className="text-lg font-semibold text-palette-navy mb-2">Visual Identity</h3>
                          <p className="text-gray-700 leading-relaxed">{brandDna.brandIdentity.visualIdentity}</p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Audience Insight */}
                  {brandDna.brandIdentity?.audienceInsight && (
                    <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
                      <div className="flex items-start gap-3 mb-3">
                        <Users className="w-5 h-5 text-emerald-500 mt-1 flex-shrink-0" />
                        <div className="flex-1">
                          <h3 className="text-lg font-semibold text-palette-navy mb-2">Target Audience Insight</h3>
                          <p className="text-gray-700 leading-relaxed">{brandDna.brandIdentity.audienceInsight}</p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Recommendations */}
                  {brandDna.brandIdentity?.recommendations && brandDna.brandIdentity.recommendations.length > 0 && (
                    <div className="bg-gradient-to-br from-amber-50 to-amber-100/50 border border-amber-200 rounded-xl p-6 shadow-sm col-span-2">
                      <div className="flex items-start gap-3 mb-4">
                        <Lightbulb className="w-5 h-5 text-amber-600 mt-1 flex-shrink-0" />
                        <h3 className="text-lg font-semibold text-palette-navy">Strategic Recommendations</h3>
                      </div>
                      <div className="space-y-3 ml-8">
                        {brandDna.brandIdentity.recommendations.map((recommendation, index) => (
                          <div key={index} className="flex items-start gap-3">
                            <div className="w-6 h-6 bg-amber-600 text-white rounded-full flex items-center justify-center text-xs font-semibold flex-shrink-0 mt-0.5">
                              {index + 1}
                            </div>
                            <p className="text-gray-700 leading-relaxed flex-1">{recommendation}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Empty State */}
                {!hasAIInsights && (
                  <div className="text-center py-12">
                    <div className="inline-flex items-center justify-center w-16 h-16 bg-gray-100 rounded-full mb-4">
                      <Sparkles className="w-8 h-8 text-gray-400" />
                    </div>
                    <h3 className="text-lg font-semibold text-gray-700 mb-2">No AI Insights Available</h3>
                    <p className="text-gray-500">AI insights were not generated during the brand extraction process.</p>
                  </div>
                )}
              </div>
            ) : (
              // Brand DNA Form Content for steps 1 and 2
              <BrandDnaFormContent
                brandDna={brandDna}
                currentStep={currentStep}
                onDataChange={handleDataChange}
                workspaceId={workspaceId}
                disableAutosave={true}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
