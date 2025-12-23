"use client"

import React, { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Users, CheckCircle2, Loader2, Package, Heart } from 'lucide-react'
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

interface ProductService {
  name: string
  description: string
  keyFeatures?: string[]
  pricing?: string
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
  buyingMotivations?: string[]
  favoritePlatforms?: string[]
}

export interface ExtractedBrandData {
  branding?: BrandingInfo
  brandData?: BrandData
  targetAudience?: TargetAudienceData
  products?: ProductService[]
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
    
    const targetAudience: Partial<TargetAudience> = initialData.targetAudience ? { ...initialData.targetAudience } : {}
    
    // Add products if available
    if (initialData.products && Array.isArray(initialData.products)) {
      brandIdentity.products = initialData.products
    }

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
        products: brandDna.brandIdentity?.products,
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

  const hasProductsData = Boolean(
    brandDna.brandIdentity?.products && brandDna.brandIdentity.products.length > 0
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
              <Package className={cn(
                "w-4 h-4 flex-shrink-0 transition-colors duration-200",
                currentStep === 2 ? "text-palette-orange" : "text-gray-400 group-hover:text-palette-orange/70"
              )} />
              <span className="flex-1 text-left">Products & Services</span>
              {hasProductsData && (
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
              <Users className={cn(
                "w-4 h-4 flex-shrink-0 transition-colors duration-200",
                currentStep === 3 ? "text-palette-orange" : "text-gray-400 group-hover:text-palette-orange/70"
              )} />
              <span className="flex-1 text-left">Target Audience</span>
              {hasTargetAudienceData && (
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
            {currentStep === 2 ? (
              // Products & Services Section
              <div className="max-w-6xl mx-auto">
                <div className="flex items-center gap-3 mb-8">
                  <div className="p-3 bg-gradient-to-br from-blue-50 to-blue-100 rounded-xl">
                    <Package className="h-6 w-6 text-blue-600" />
                  </div>
                  <div>
                    <h2 className="text-2xl font-bold text-palette-navy">Products & Services</h2>
                    <p className="text-sm text-gray-600 mt-1">Your main offerings extracted from your website</p>
                  </div>
                </div>

                {brandDna.brandIdentity?.products && brandDna.brandIdentity.products.length > 0 ? (
                  <div className="grid grid-cols-1 gap-6">
                    {brandDna.brandIdentity.products.map((product, index) => (
                      <div key={index} className="bg-white border-2 border-gray-200 rounded-xl p-6 hover:border-blue-300 transition-colors">
                        <div className="flex items-start gap-4">
                          <div className="w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center flex-shrink-0">
                            <Package className="w-5 h-5 text-blue-600" />
                          </div>
                          <div className="flex-1">
                            <h3 className="text-lg font-semibold text-palette-navy mb-2">{product.name}</h3>
                            <p className="text-gray-700 leading-relaxed mb-4">{product.description}</p>
                            
                            {product.keyFeatures && product.keyFeatures.length > 0 && (
                              <div className="mb-4">
                                <h4 className="text-sm font-semibold text-gray-700 mb-2">Key Features:</h4>
                                <ul className="space-y-1">
                                  {product.keyFeatures.map((feature, featureIndex) => (
                                    <li key={featureIndex} className="text-sm text-gray-600 flex items-start gap-2">
                                      <CheckCircle2 className="w-4 h-4 text-blue-600 mt-0.5 flex-shrink-0" />
                                      <span>{feature}</span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            
                            {product.pricing && (
                              <div className="inline-block bg-blue-50 border border-blue-200 rounded-lg px-3 py-1">
                                <span className="text-sm font-semibold text-blue-700">{product.pricing}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-12 bg-gray-50 rounded-xl border-2 border-dashed border-gray-300">
                    <Package className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                    <p className="text-gray-600 text-sm">No products or services found</p>
                    <p className="text-gray-500 text-xs mt-2">You can add these later in the Knowledge Base</p>
                  </div>
                )}
              </div>
            ) : (
              // Brand DNA Form Content for steps 1 and 3
              <BrandDnaFormContent
                brandDna={brandDna}
                currentStep={currentStep === 1 ? 1 : 2}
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
