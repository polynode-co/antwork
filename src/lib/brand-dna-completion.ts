import { BrandDNA } from '@/types/database'

/**
 * Calculate brand DNA completion percentage from raw data
 * This matches the calculation used in the brand DNA page
 * 
 * @param brandDna - The brand DNA data
 * @returns Completion percentage (0-100)
 */
export function calculateBrandDnaCompletion(brandDna: BrandDNA): number {
  const brandIdentity = brandDna.brandIdentity || {}
  const contentGuidelines = brandDna.contentGuidelines || {}

  // Brand Identity Section (weight: 50%)
  // Check only existing fields
  const brandIdentityFields = {
    brandName: !!(brandIdentity.brandName?.trim()),
    tagline: !!(brandIdentity.tagline?.trim()),
    website: !!(brandIdentity.website?.trim()),
    branding: !!(brandIdentity.branding),
  }
  const brandIdentityProgress = Object.values(brandIdentityFields).reduce((a, b) => a + (b ? 1 : 0), 0) / Object.keys(brandIdentityFields).length

  // Content Guidelines Section (weight: 50%)
  // Check all 5 fields that are used in the brand DNA page (contentPurpose and postingFrequency removed - set at campaign level)
  const contentGuidelinesFields = {
    toneOfVoice: Array.isArray(contentGuidelines.toneOfVoice) 
      ? contentGuidelines.toneOfVoice.length > 0 
      : typeof (contentGuidelines.toneOfVoice as unknown) === 'string'
      ? !!((contentGuidelines.toneOfVoice as unknown as string).trim())
      : false,
    postStructure: Array.isArray(contentGuidelines.postStructure) && contentGuidelines.postStructure.length > 0,
    contentLength: !!(contentGuidelines.length?.trim()), // Field is stored as 'length' not 'contentLength'
    contentThemes: Array.isArray(contentGuidelines.contentThemes) 
      ? contentGuidelines.contentThemes.length > 0 
      : typeof (contentGuidelines.contentThemes as unknown) === 'string'
      ? !!((contentGuidelines.contentThemes as unknown as string).trim())
      : false,
    contentFormats: Array.isArray(contentGuidelines.formats) && contentGuidelines.formats.length > 0, // Field is stored as 'formats' not 'contentFormats'
  }
  const contentGuidelinesProgress = Object.values(contentGuidelinesFields).reduce((a, b) => a + (b ? 1 : 0), 0) / Object.keys(contentGuidelinesFields).length

  // Overall progress (weighted average: 50%, 50%)
  const overallProgress = (brandIdentityProgress * 0.5 + contentGuidelinesProgress * 0.5)

  return Math.round(overallProgress * 100)
}

/**
 * Calculate Brand Identity completion percentage
 * 
 * @param brandDna - The brand DNA data
 * @returns Completion percentage (0-100)
 */
export function calculateBrandIdentityCompletion(brandDna: BrandDNA): number {
  const brandIdentity = brandDna.brandIdentity || {}
  
  const brandIdentityFields = {
    brandName: !!(brandIdentity.brandName?.trim()),
    tagline: !!(brandIdentity.tagline?.trim()),
    website: !!(brandIdentity.website?.trim()),
    branding: !!(brandIdentity.branding),
  }
  const brandIdentityProgress = Object.values(brandIdentityFields).reduce((a, b) => a + (b ? 1 : 0), 0) / Object.keys(brandIdentityFields).length

  return Math.round(brandIdentityProgress * 100)
}

/**
 * Calculate Target Audience completion percentage
 * 
 * @param _brandDna - The brand DNA data (unused - targetAudience is not part of BrandDNA)
 * @returns Completion percentage (0-100) - always returns 0 as targetAudience is not part of BrandDNA
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function calculateTargetAudienceCompletion(_brandDna: BrandDNA): number {
  // Target audience is not part of BrandDNA structure, always return 0
  return 0
}

/**
 * Calculate Content Guidelines completion percentage
 * 
 * @param brandDna - The brand DNA data
 * @returns Completion percentage (0-100)
 */
export function calculateContentGuidelinesCompletion(brandDna: BrandDNA): number {
  const contentGuidelines = brandDna.contentGuidelines || {}
  
  const contentGuidelinesFields = {
    toneOfVoice: Array.isArray(contentGuidelines.toneOfVoice) 
      ? contentGuidelines.toneOfVoice.length > 0 
      : typeof (contentGuidelines.toneOfVoice as unknown) === 'string'
      ? !!((contentGuidelines.toneOfVoice as unknown as string).trim())
      : false,
    postStructure: Array.isArray(contentGuidelines.postStructure) && contentGuidelines.postStructure.length > 0,
    contentLength: !!(contentGuidelines.length?.trim()), // Field is stored as 'length' not 'contentLength'
    contentThemes: Array.isArray(contentGuidelines.contentThemes) 
      ? contentGuidelines.contentThemes.length > 0 
      : typeof (contentGuidelines.contentThemes as unknown) === 'string'
      ? !!((contentGuidelines.contentThemes as unknown as string).trim())
      : false,
    contentFormats: Array.isArray(contentGuidelines.formats) && contentGuidelines.formats.length > 0, // Field is stored as 'formats' not 'contentFormats'
  }
  const contentGuidelinesProgress = Object.values(contentGuidelinesFields).reduce((a, b) => a + (b ? 1 : 0), 0) / Object.keys(contentGuidelinesFields).length

  return Math.round(contentGuidelinesProgress * 100)
}

