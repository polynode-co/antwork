"use client"

import React from 'react'
import { BrandDNA, resolveBilingualArray, resolveBilingualString } from '@/types/database'
import { ContentGuidelinesForm, type ContentGuidelinesFormData } from './content-guidelines-form'
import { BrandIdentityStep } from './brand-identity-step'
import { useParams } from 'next/navigation'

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
  websiteError,
  disableAutosave = false
}: BrandDnaFormContentProps) {
  // Get current locale for bilingual resolution
  const params = useParams()
  const locale = (params?.locale as string) || 'en'

  // Use bilingual resolution helpers - they handle both legacy and bilingual formats
  const contentGuidelinesFormData: ContentGuidelinesFormData = {
    mainGoals: resolveBilingualArray(brandDna.contentGuidelines?.mainGoals, locale),
    toneOfVoice: resolveBilingualArray(brandDna.contentGuidelines?.toneOfVoice, locale),
    additionalGuidance: resolveBilingualString(brandDna.contentGuidelines?.additionalGuidance, locale) ||
                       brandDna.contentGuidelines?.doNotMention || '', // Fallback to doNotMention for backward compatibility
    targetAudience: resolveBilingualArray(brandDna.contentGuidelines?.targetAudience, locale),
  }

  const handleContentGuidelinesChange = (data: ContentGuidelinesFormData) => {
    // Only include fields that have values to avoid undefined in Firestore
    // Save in bilingual format for language switching support
    const contentGuidelines: Partial<BrandDNA['contentGuidelines']> = {}

    // Helper to create bilingual structure from user-edited content
    const toBilingualArray = (values: string[]) => ({
      en: values,
      es: values,
    })

    const toBilingualString = (value: string) => ({
      en: value,
      es: value,
    })

    if (data.mainGoals && data.mainGoals.length > 0) {
      contentGuidelines.mainGoals = toBilingualArray(data.mainGoals)
    }

    if (data.toneOfVoice && data.toneOfVoice.length > 0) {
      contentGuidelines.toneOfVoice = toBilingualArray(data.toneOfVoice)
    }

    if (data.targetAudience && data.targetAudience.length > 0) {
      contentGuidelines.targetAudience = toBilingualArray(data.targetAudience)
    }

    if (data.additionalGuidance && data.additionalGuidance.trim()) {
      contentGuidelines.additionalGuidance = toBilingualString(data.additionalGuidance.trim())
    }

    const updatedBrandDna: BrandDNA = {
      ...brandDna,
      contentGuidelines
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
          websiteError={websiteError}
          disableAutosave={disableAutosave}
        />
      )
    case 2:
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











