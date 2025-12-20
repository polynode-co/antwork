"use client"

import React from 'react'
import { BrandDNA } from '@/types/database'
import { TargetAudienceForm, type TargetAudienceFormData } from './target-audience-form'
import { ContentGuidelinesForm, type ContentGuidelinesFormData } from './content-guidelines-form'
import { BrandIdentityStep } from './brand-identity-step'

interface BrandDnaFormContentProps {
  brandDna: BrandDNA
  currentStep: number
  onDataChange: (updatedBrandDna: BrandDNA) => void
  workspaceId: string
  onWebsiteChange?: (value: string) => void
  onExtractFromWebsite?: () => void
  websiteError?: string | null
  isExtracting?: boolean
  disableAutosave?: boolean
}

export function BrandDnaFormContent({
  brandDna,
  currentStep,
  onDataChange,
  workspaceId,
  onWebsiteChange,
  onExtractFromWebsite,
  websiteError,
  isExtracting,
  disableAutosave = false
}: BrandDnaFormContentProps) {
  // Parse target audience data
  const targetAudienceFormData: TargetAudienceFormData = {
    targetAudience: brandDna.targetAudience?.targetAudience || '',
    ageRange: Array.isArray(brandDna.targetAudience?.ageRange) ? brandDna.targetAudience.ageRange : [],
    gender: brandDna.targetAudience?.gender || '',
    location: Array.isArray(brandDna.targetAudience?.location) ? brandDna.targetAudience.location : [],
    incomeLevel: brandDna.targetAudience?.incomeLevel || '',
    businessType: brandDna.targetAudience?.businessType || '',
    platforms: Array.isArray(brandDna.targetAudience?.favoritePlatforms) ? brandDna.targetAudience.favoritePlatforms : [],
    painPoints: brandDna.targetAudience?.painPoints || '',
    goals: brandDna.targetAudience?.goals || '',
    influencers: brandDna.targetAudience?.influencers || '',
    interests: Array.isArray(brandDna.targetAudience?.interests) ? brandDna.targetAudience.interests : [],
    lifestyle: Array.isArray(brandDna.targetAudience?.lifestyle) ? brandDna.targetAudience.lifestyle : [],
    buyingMotivations: Array.isArray(brandDna.targetAudience?.buyingMotivations) ? brandDna.targetAudience.buyingMotivations : [],
    decisionStyles: Array.isArray(brandDna.targetAudience?.decisionStyle) ? brandDna.targetAudience.decisionStyle : [],
    brandPerceptions: Array.isArray(brandDna.targetAudience?.brandPerception) ? brandDna.targetAudience.brandPerception : [],
  }

  // Parse content guidelines data
  const parseValues = (value: string | string[] | undefined): string[] => {
    if (!value) return []
    if (Array.isArray(value)) return value
    return value.split(',').map(v => v.trim()).filter(v => v)
  }

  const contentGuidelinesFormData: ContentGuidelinesFormData = {
    contentPurpose: Array.isArray(brandDna.contentGuidelines?.contentPurpose) ? brandDna.contentGuidelines.contentPurpose : [],
    toneOfVoice: parseValues(brandDna.contentGuidelines?.toneOfVoice),
    postStructure: Array.isArray(brandDna.contentGuidelines?.postStructure) ? brandDna.contentGuidelines.postStructure : [],
    contentLength: brandDna.contentGuidelines?.length || '',
    postingFrequency: brandDna.contentGuidelines?.postingFrequency || '',
    contentThemes: parseValues(brandDna.contentGuidelines?.contentThemes),
    contentFormats: brandDna.contentGuidelines?.formats || [],
    doNotMention: brandDna.contentGuidelines?.doNotMention || '',
    includeHashtags: brandDna.contentGuidelines?.includeHashtags || '',
  }

  const handleTargetAudienceChange = (data: TargetAudienceFormData) => {
    const updatedBrandDna: BrandDNA = {
      ...brandDna,
      targetAudience: {
        targetAudience: data.targetAudience,
        ageRange: data.ageRange,
        gender: data.gender,
        location: data.location,
        incomeLevel: data.incomeLevel,
        businessType: data.businessType,
        favoritePlatforms: data.platforms,
        painPoints: data.painPoints,
        goals: data.goals,
        influencers: data.influencers,
        interests: data.interests,
        lifestyle: data.lifestyle,
        buyingMotivations: data.buyingMotivations,
        decisionStyle: data.decisionStyles,
        brandPerception: data.brandPerceptions,
      }
    }
    onDataChange(updatedBrandDna)
  }

  const handleContentGuidelinesChange = (data: ContentGuidelinesFormData) => {
    const updatedBrandDna: BrandDNA = {
      ...brandDna,
      contentGuidelines: {
        contentPurpose: data.contentPurpose,
        toneOfVoice: data.toneOfVoice,
        postStructure: data.postStructure,
        length: data.contentLength,
        postingFrequency: data.postingFrequency,
        contentThemes: data.contentThemes.length > 0 ? data.contentThemes.join(', ') : undefined,
        formats: data.contentFormats,
        doNotMention: data.doNotMention,
        includeHashtags: data.includeHashtags,
      }
    }
    onDataChange(updatedBrandDna)
  }

  const handleBrandIdentityChange = (updatedBrandDna: BrandDNA) => {
    onDataChange(updatedBrandDna)
  }

  switch (currentStep) {
    case 1:
      return (
        <BrandIdentityStep
          brandDna={brandDna}
          onDataChange={handleBrandIdentityChange}
          workspaceId={workspaceId}
          onWebsiteChange={onWebsiteChange}
          onExtractFromWebsite={onExtractFromWebsite}
          websiteError={websiteError}
          isExtracting={isExtracting}
          disableAutosave={disableAutosave}
        />
      )
    case 2:
      return (
        <TargetAudienceForm
          data={targetAudienceFormData}
          onChange={handleTargetAudienceChange}
          showFullForm={true}
        />
      )
    case 3:
      return (
        <ContentGuidelinesForm
          data={contentGuidelinesFormData}
          onChange={handleContentGuidelinesChange}
          showFullForm={true}
          showCampaignFields={false}
        />
      )
    default:
      return null
  }
}











