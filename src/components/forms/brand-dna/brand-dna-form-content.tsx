"use client"

import React from 'react'
import { BrandDNA, resolveBilingualArray, resolveBilingualString, isBilingualStringArray, isBilingualString } from '@/types/database'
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
    language: brandDna.contentGuidelines?.language,
    optimizeByPlatform: brandDna.contentGuidelines?.optimizeByPlatform,
    includeHashtags: brandDna.contentGuidelines?.includeHashtags,
    includeEmojis: brandDna.contentGuidelines?.includeEmojis,
  }

  const handleContentGuidelinesChange = (data: ContentGuidelinesFormData) => {
    // Only include fields that have values to avoid undefined in Firestore
    // Save in bilingual format for language switching support
    // Preserve the other language's content from existing data
    const contentGuidelines: Partial<BrandDNA['contentGuidelines']> = {}

    const currentLang = locale === 'es' ? 'es' : 'en'
    const otherLang = currentLang === 'en' ? 'es' : 'en'

    // Helper to create bilingual array: user's edits for current locale, preserve existing for other locale
    const toBilingualArray = (values: string[], existingField: 'mainGoals' | 'toneOfVoice' | 'targetAudience') => {
      const existing = brandDna.contentGuidelines?.[existingField]
      const otherLangValues = existing && isBilingualStringArray(existing)
        ? existing[otherLang] || []
        : values // Fallback to duplicating if no bilingual data exists
      return {
        [currentLang]: values,
        [otherLang]: otherLangValues,
      } as { en: string[]; es: string[] }
    }

    // Helper to create bilingual string: user's edits for current locale, preserve existing for other locale
    const toBilingualString = (value: string) => {
      const existing = brandDna.contentGuidelines?.additionalGuidance
      const otherLangValue = existing && isBilingualString(existing)
        ? existing[otherLang] || ''
        : value // Fallback to duplicating if no bilingual data exists
      return {
        [currentLang]: value,
        [otherLang]: otherLangValue,
      } as { en: string; es: string }
    }

    if (data.mainGoals && data.mainGoals.length > 0) {
      contentGuidelines.mainGoals = toBilingualArray(data.mainGoals, 'mainGoals')
    }

    if (data.toneOfVoice && data.toneOfVoice.length > 0) {
      contentGuidelines.toneOfVoice = toBilingualArray(data.toneOfVoice, 'toneOfVoice')
    }

    if (data.targetAudience && data.targetAudience.length > 0) {
      contentGuidelines.targetAudience = toBilingualArray(data.targetAudience, 'targetAudience')
    }

    if (data.additionalGuidance && data.additionalGuidance.trim()) {
      contentGuidelines.additionalGuidance = toBilingualString(data.additionalGuidance)
    }

    if (data.language) {
      contentGuidelines.language = data.language
    }

    contentGuidelines.optimizeByPlatform = data.optimizeByPlatform ?? false
    contentGuidelines.includeHashtags = data.includeHashtags || 'sometimes'
    contentGuidelines.includeEmojis = data.includeEmojis || 'sometimes'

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











