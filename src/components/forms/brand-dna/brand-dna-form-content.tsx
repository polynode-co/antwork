"use client"

import React from 'react'
import { BrandDNA } from '@/types/database'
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
  websiteError,
  disableAutosave = false
}: BrandDnaFormContentProps) {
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
    targetAudience: Array.isArray(brandDna.contentGuidelines?.targetAudience) ? brandDna.contentGuidelines.targetAudience : [],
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
        targetAudience: data.targetAudience,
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











