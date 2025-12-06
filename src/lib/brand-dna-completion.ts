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
  const targetAudience = brandDna.targetAudience || {}
  const contentGuidelines = brandDna.contentGuidelines || {}

  // Brand Identity Section (weight: 33%)
  // Check all 8 fields
  const brandIdentityFields = {
    brandName: !!(brandIdentity.brandName?.trim()),
    brandType: !!brandIdentity.brandType,
    industry: !!(brandIdentity.industry?.trim()),
    mission: !!(brandIdentity.mission?.trim()),
    values: Array.isArray(brandIdentity.values) 
      ? brandIdentity.values.length > 0 
      : typeof (brandIdentity.values as unknown) === 'string' 
      ? !!((brandIdentity.values as unknown as string).trim())
      : false,
    competitiveDifferentiators: !!(brandIdentity.competitiveDifferentiators?.trim()),
    tone: !!(brandIdentity.tone?.trim()),
    energy: !!(brandIdentity.energy?.trim()),
  }
  const brandIdentityProgress = Object.values(brandIdentityFields).reduce((a, b) => a + (b ? 1 : 0), 0) / Object.keys(brandIdentityFields).length

  // Target Audience Section (weight: 33%)
  // Check all 9 fields that are used in the brand DNA page
  const targetAudienceFields = {
    targetAudience: !!(targetAudience.targetAudience?.trim()),
    ageRange: Array.isArray(targetAudience.ageRange) && targetAudience.ageRange.length > 0,
    location: Array.isArray(targetAudience.location) && targetAudience.location.length > 0,
    platforms: Array.isArray(targetAudience.favoritePlatforms) && targetAudience.favoritePlatforms.length > 0,
    painPoints: !!(targetAudience.painPoints?.trim()),
    goals: !!(targetAudience.goals?.trim()),
    interests: Array.isArray(targetAudience.interests) && targetAudience.interests.length > 0,
    lifestyles: Array.isArray(targetAudience.lifestyle) && targetAudience.lifestyle.length > 0,
    buyingMotivations: Array.isArray(targetAudience.buyingMotivations) && targetAudience.buyingMotivations.length > 0,
  }
  const targetAudienceProgress = Object.values(targetAudienceFields).reduce((a, b) => a + (b ? 1 : 0), 0) / Object.keys(targetAudienceFields).length

  // Content Guidelines Section (weight: 34%)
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

  // Overall progress (weighted average: 33%, 33%, 34%)
  const overallProgress = (brandIdentityProgress * 0.33 + targetAudienceProgress * 0.33 + contentGuidelinesProgress * 0.34)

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
    brandType: !!brandIdentity.brandType,
    industry: !!(brandIdentity.industry?.trim()),
    mission: !!(brandIdentity.mission?.trim()),
    values: Array.isArray(brandIdentity.values) 
      ? brandIdentity.values.length > 0 
      : typeof (brandIdentity.values as unknown) === 'string' 
      ? !!((brandIdentity.values as unknown as string).trim())
      : false,
    competitiveDifferentiators: !!(brandIdentity.competitiveDifferentiators?.trim()),
    tone: !!(brandIdentity.tone?.trim()),
    energy: !!(brandIdentity.energy?.trim()),
  }
  const brandIdentityProgress = Object.values(brandIdentityFields).reduce((a, b) => a + (b ? 1 : 0), 0) / Object.keys(brandIdentityFields).length

  return Math.round(brandIdentityProgress * 100)
}

/**
 * Calculate Target Audience completion percentage
 * 
 * @param brandDna - The brand DNA data
 * @returns Completion percentage (0-100)
 */
export function calculateTargetAudienceCompletion(brandDna: BrandDNA): number {
  const targetAudience = brandDna.targetAudience || {}
  
  const targetAudienceFields = {
    targetAudience: !!(targetAudience.targetAudience?.trim()),
    ageRange: Array.isArray(targetAudience.ageRange) && targetAudience.ageRange.length > 0,
    location: Array.isArray(targetAudience.location) && targetAudience.location.length > 0,
    platforms: Array.isArray(targetAudience.favoritePlatforms) && targetAudience.favoritePlatforms.length > 0,
    painPoints: !!(targetAudience.painPoints?.trim()),
    goals: !!(targetAudience.goals?.trim()),
    interests: Array.isArray(targetAudience.interests) && targetAudience.interests.length > 0,
    lifestyles: Array.isArray(targetAudience.lifestyle) && targetAudience.lifestyle.length > 0,
    buyingMotivations: Array.isArray(targetAudience.buyingMotivations) && targetAudience.buyingMotivations.length > 0,
  }
  const targetAudienceProgress = Object.values(targetAudienceFields).reduce((a, b) => a + (b ? 1 : 0), 0) / Object.keys(targetAudienceFields).length

  return Math.round(targetAudienceProgress * 100)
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

