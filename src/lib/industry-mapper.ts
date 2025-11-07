// Industry options - must match exactly with brand-profile page
const INDUSTRY_OPTIONS = [
  'Technology',
  'Healthcare',
  'Finance',
  'E-commerce',
  'SaaS',
  'Education',
  'Real Estate',
  'Fashion',
  'Food & Beverage',
  'Travel',
  'Entertainment',
  'Professional Services',
  'Manufacturing',
  'Marketing & Advertising',
  'Non-profit',
  'Other'
] as const;

export type IndustryOption = typeof INDUSTRY_OPTIONS[number];

// Common variations and mappings to exact industry options
const INDUSTRY_MAPPINGS: Record<string, IndustryOption> = {
  // Technology variations
  'tech': 'Technology',
  'tech company': 'Technology',
  'software': 'Technology',
  'software company': 'Technology',
  'it': 'Technology',
  'information technology': 'Technology',
  'ai': 'Technology',
  'artificial intelligence': 'Technology',
  'ai social media automation': 'Technology',
  
  // Healthcare variations
  'health': 'Healthcare',
  'health care': 'Healthcare',
  'medical': 'Healthcare',
  'pharma': 'Healthcare',
  'pharmaceutical': 'Healthcare',
  
  // Finance variations
  'financial': 'Finance',
  'fintech': 'Finance',
  'banking': 'Finance',
  'investment': 'Finance',
  
  // E-commerce variations
  'ecommerce': 'E-commerce',
  'e-commerce': 'E-commerce',
  'online retail': 'E-commerce',
  'retail': 'E-commerce',
  'online store': 'E-commerce',
  
  // SaaS variations
  'saas': 'SaaS',
  'software as a service': 'SaaS',
  'cloud software': 'SaaS',
  
  // Education variations
  'edtech': 'Education',
  'education technology': 'Education',
  'learning': 'Education',
  'training': 'Education',
  
  // Real Estate variations
  'real estate': 'Real Estate',
  'realestate': 'Real Estate',
  'property': 'Real Estate',
  
  // Fashion variations
  'apparel': 'Fashion',
  'clothing': 'Fashion',
  'fashion & apparel': 'Fashion',
  
  // Food & Beverage variations
  'food': 'Food & Beverage',
  'food and beverage': 'Food & Beverage',
  'restaurant': 'Food & Beverage',
  'f&b': 'Food & Beverage',
  'food & drink': 'Food & Beverage',
  
  // Travel variations
  'travel & tourism': 'Travel',
  'tourism': 'Travel',
  'hospitality': 'Travel',
  
  // Entertainment variations
  'media': 'Entertainment',
  'gaming': 'Entertainment',
  'streaming': 'Entertainment',
  
  // Professional Services variations
  'consulting': 'Professional Services',
  'professional services': 'Professional Services',
  'legal': 'Professional Services',
  'accounting': 'Professional Services',
  'advisory': 'Professional Services',
  
  // Manufacturing variations
  'manufacturing': 'Manufacturing',
  'industrial': 'Manufacturing',
  'production': 'Manufacturing',
  
  // Marketing & Advertising variations
  'marketing': 'Marketing & Advertising',
  'advertising': 'Marketing & Advertising',
  'ad agency': 'Marketing & Advertising',
  'marketing agency': 'Marketing & Advertising',
  'digital marketing': 'Marketing & Advertising',
  
  // Non-profit variations
  'nonprofit': 'Non-profit',
  'non profit': 'Non-profit',
  'non-profit': 'Non-profit',
  'npo': 'Non-profit',
  'charity': 'Non-profit',
};

/**
 * Normalizes an extracted industry string to match one of the exact industry options
 * @param extractedIndustry - The industry string extracted from the website
 * @returns An exact match from INDUSTRY_OPTIONS or 'Other' if no match found
 */
export function normalizeIndustry(extractedIndustry: string | undefined | null): IndustryOption {
  if (!extractedIndustry || !extractedIndustry.trim()) {
    return 'Other';
  }
  
  const normalized = extractedIndustry.trim();
  
  // First, check for exact match (case-insensitive)
  const exactMatch = INDUSTRY_OPTIONS.find(
    option => option.toLowerCase() === normalized.toLowerCase()
  );
  
  if (exactMatch) {
    return exactMatch;
  }
  
  // Check against mappings (case-insensitive)
  const normalizedKey = normalized.toLowerCase();
  const mapped = INDUSTRY_MAPPINGS[normalizedKey];
  
  if (mapped) {
    return mapped;
  }
  
  // Try partial matching for common patterns
  const lowerNormalized = normalized.toLowerCase();
  
  // Check if any option is contained in the extracted string or vice versa
  for (const option of INDUSTRY_OPTIONS) {
    const lowerOption = option.toLowerCase();
    if (lowerNormalized.includes(lowerOption) || lowerOption.includes(lowerNormalized)) {
      return option;
    }
  }
  
  // Check mappings for partial matches
  for (const [key, value] of Object.entries(INDUSTRY_MAPPINGS)) {
    if (lowerNormalized.includes(key) || key.includes(lowerNormalized)) {
      return value;
    }
  }
  
  // No match found, return 'Other'
  return 'Other';
}









