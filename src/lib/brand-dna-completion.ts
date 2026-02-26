import { BrandDNA, SocialAccount, isBilingualStringArray, isBilingualString } from '@/types/database'

/**
 * Helper to check if a bilingual or legacy array field has content
 */
function hasArrayContent(value: unknown): boolean {
  if (!value) return false
  // Check bilingual format
  if (isBilingualStringArray(value as string[] | { en: string[]; es: string[] })) {
    const bilingual = value as { en: string[]; es: string[] }
    return (bilingual.en && bilingual.en.length > 0) || (bilingual.es && bilingual.es.length > 0)
  }
  // Check legacy array format
  if (Array.isArray(value)) {
    return value.length > 0
  }
  // Check legacy string format (comma-separated)
  if (typeof value === 'string') {
    return !!value.trim()
  }
  return false
}

/**
 * Helper to check if a bilingual or legacy string field has content
 */
function hasStringContent(value: unknown): boolean {
  if (!value) return false
  // Check bilingual format
  if (isBilingualString(value as string | { en: string; es: string })) {
    const bilingual = value as { en: string; es: string }
    return !!(bilingual.en?.trim() || bilingual.es?.trim())
  }
  // Check legacy string format
  if (typeof value === 'string') {
    return !!value.trim()
  }
  return false
}

/**
 * Calculate brand DNA completion percentage from raw data
 * This matches the calculation used in the brand DNA page
 * Supports both legacy and bilingual content formats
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
    website: !!(brandIdentity.website?.trim()),
    branding: !!(brandIdentity.branding),
  }
  const brandIdentityProgress = Object.values(brandIdentityFields).reduce((a, b) => a + (b ? 1 : 0), 0) / Object.keys(brandIdentityFields).length

  // Content Guidelines Section (weight: 50%)
  // Check all 5 fields that are used in the brand DNA page
  // Use helpers that support both legacy and bilingual formats
  const contentGuidelinesFields = {
    toneOfVoice: hasArrayContent(contentGuidelines.toneOfVoice),
    postStructure: Array.isArray(contentGuidelines.postStructure) && contentGuidelines.postStructure.length > 0,
    contentLength: !!(contentGuidelines.length?.trim()), // Field is stored as 'length' not 'contentLength'
    contentThemes: hasStringContent(contentGuidelines.contentThemes),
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
    website: !!(brandIdentity.website?.trim()),
    branding: !!(brandIdentity.branding),
  }
  const brandIdentityProgress = Object.values(brandIdentityFields).reduce((a, b) => a + (b ? 1 : 0), 0) / Object.keys(brandIdentityFields).length

  return Math.round(brandIdentityProgress * 100)
}

/**
 * Calculate Content Guidelines completion percentage
 * Only checks fields that are actually displayed in the content guidelines form
 * Supports both legacy and bilingual content formats
 * Voice profiles can satisfy toneOfVoice requirement as an alternative data source
 *
 * @param brandDna - The brand DNA data
 * @param voiceProfiles - Optional array of social accounts with completed voice profiles
 * @returns Completion percentage (0-100)
 */
export function calculateContentGuidelinesCompletion(
  brandDna: BrandDNA,
  voiceProfiles?: SocialAccount[]
): number {
  const contentGuidelines = brandDna.contentGuidelines || {}

  // Voice profiles with completed analysis can satisfy tone/themes requirements
  const hasCompletedVoiceProfiles = voiceProfiles && voiceProfiles.some(
    (vp) => vp.voiceProfileStatus === 'completed' && vp.voiceAnalysis
  )

  // Only check the 3 required fields that are actually in the form
  // (mainGoals, toneOfVoice, targetAudience)
  // additionalGuidance is optional and not counted
  // Use helpers that support both legacy and bilingual formats
  const contentGuidelinesFields = {
    mainGoals: hasArrayContent(contentGuidelines.mainGoals),
    toneOfVoice: hasArrayContent(contentGuidelines.toneOfVoice) || !!hasCompletedVoiceProfiles,
    targetAudience: hasArrayContent(contentGuidelines.targetAudience),
  }
  const contentGuidelinesProgress = Object.values(contentGuidelinesFields).reduce((a, b) => a + (b ? 1 : 0), 0) / Object.keys(contentGuidelinesFields).length

  return Math.round(contentGuidelinesProgress * 100)
}

