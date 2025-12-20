import { NextRequest, NextResponse } from 'next/server'
import Firecrawl from '@mendable/firecrawl-js'
import { getAdminDb } from '@/lib/firebase-admin'
import { verifyAuthOrRespond } from '@/lib/api-auth'
import { ProductService, CaseStudy, BusinessMetric, RecentNews, ContentAsset, KnowledgeBase } from '@/types/database'
import { VertexAI } from '@google-cloud/vertexai'

const adminDb = getAdminDb()

// Initialize Vertex AI
// Use global endpoint as recommended by Google to reduce 429 errors
const PROJECT_ID = process.env.NEXT_PUBLIC_PROJECT_ID || 'antwork-app-dev-01'

const vertexAI = new VertexAI({
  project: PROJECT_ID,
  location: 'global',
  apiEndpoint: 'aiplatform.googleapis.com',
})

// Cache Vertex AI model instance
let cachedModel: ReturnType<typeof vertexAI.getGenerativeModel> | null = null
function getVertexAIModel() {
  if (!cachedModel) {
    cachedModel = vertexAI.getGenerativeModel({
      model: 'gemini-3-flash-preview',
    })
  }
  return cachedModel
}

// Lazy-initialize Firecrawl client
let firecrawlInstance: Firecrawl | null = null

function getFirecrawl(): Firecrawl {
  if (!firecrawlInstance) {
    const apiKey = process.env.FIRECRAWL_API_KEY
    if (!apiKey) {
      throw new Error('FIRECRAWL_API_KEY environment variable is not set')
    }
    firecrawlInstance = new Firecrawl({ apiKey })
  }
  return firecrawlInstance
}

function normalizeUrl(url: string): string {
  let normalized = url.trim()
  if (!normalized.startsWith('http://') && !normalized.startsWith('https://')) {
    normalized = `https://${normalized}`
  }
  return normalized
}

/**
 * Extract root domain from hostname (handles www and subdomains)
 * Returns the root domain (e.g., "feedhive.com" from "blog.feedhive.com" or "www.feedhive.com")
 */
function getRootDomain(url: string): string {
  try {
    const urlObj = new URL(url)
    let hostname = urlObj.hostname.toLowerCase()
    
    // Remove www. prefix if present
    if (hostname.startsWith('www.')) {
      hostname = hostname.substring(4)
    }
    
    // Extract root domain (last two parts: domain.tld)
    // Handles cases like: blog.feedhive.com -> feedhive.com
    const parts = hostname.split('.')
    if (parts.length >= 2) {
      // Take the last two parts (domain.tld)
      return parts.slice(-2).join('.')
    }
    
    return hostname
  } catch {
    // Fallback: try to extract domain from URL string
    const match = url.toLowerCase().match(/(?:https?:\/\/)?(?:www\.)?([^\/]+)/)
    if (match) {
      const hostname = match[1]
      const parts = hostname.split('.')
      if (parts.length >= 2) {
        return parts.slice(-2).join('.')
      }
      return hostname
    }
    return url.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').split('/')[0]
  }
}

/**
 * Check if two URLs are from the same root domain (handles www, subdomains, and different subdomains)
 * Examples:
 * - feedhive.com and blog.feedhive.com -> true
 * - www.feedhive.com and app.feedhive.com -> true
 * - feedhive.com and example.com -> false
 */
function isSameDomain(url1: string, url2: string): boolean {
  return getRootDomain(url1) === getRootDomain(url2)
}

/**
 * Extract knowledge base data from website using Firecrawl
 */
export async function extractKnowledgeBaseData(websiteUrl: string) {
  try {
    const normalizedUrl = normalizeUrl(websiteUrl)
    const firecrawl = getFirecrawl()
    
    console.log('[Knowledge Base Sync] Starting extraction from:', normalizedUrl)
    
    // Use Firecrawl map to discover all pages on the site
    let allUrls: string[] = [normalizedUrl] // Always include main page
    const baseUrl = new URL(normalizedUrl).origin
    
    try {
      console.log('[Knowledge Base Sync] Mapping website to discover pages...')
      // Reduce page limit to control AI credit usage (configurable via env)
      const maxPages = parseInt(process.env.KNOWLEDGE_BASE_MAX_PAGES || '30', 10)
      const siteMapResponse = await firecrawl.map(normalizedUrl, {
        limit: maxPages, // Reduced from 50 to 30 by default to control costs
        timeout: 60000,
      }).catch((error) => {
        console.warn('[Knowledge Base Sync] Site map failed, falling back to scrape:', error)
        return null
      })

      // Handle Firecrawl map response structure
      // Response format can vary: array of URLs, { data: [...] }, { links: [...] }, etc.
      let discoveredUrls: string[] = []
      
      if (siteMapResponse) {
        // Log the response structure for debugging
        console.log('[Knowledge Base Sync] Map response type:', typeof siteMapResponse)
        console.log('[Knowledge Base Sync] Map response keys:', typeof siteMapResponse === 'object' && siteMapResponse !== null ? Object.keys(siteMapResponse) : 'N/A')
        // Log a sample of the response structure (first 500 chars) to help debug
        const responseStr = JSON.stringify(siteMapResponse).substring(0, 500)
        console.log('[Knowledge Base Sync] Map response sample:', responseStr + (JSON.stringify(siteMapResponse).length > 500 ? '...' : ''))
        
        // Check if it's an array directly first (most common Firecrawl map response)
        // This must be checked before object property checks to avoid type narrowing issues
        if (Array.isArray(siteMapResponse)) {
          console.log('[Knowledge Base Sync] Response is array directly, length:', siteMapResponse.length)
          discoveredUrls = siteMapResponse
            .map((item: unknown) => {
              // Handle array of objects with url property
              if (typeof item === 'object' && item !== null && 'url' in item) {
                return (item as { url: unknown }).url
              }
              // Handle array of strings
              if (typeof item === 'string') {
                return item
              }
              return null
            })
            .filter((url): url is string => typeof url === 'string' && url.startsWith('http'))
          console.log('[Knowledge Base Sync] Extracted', discoveredUrls.length, 'URLs from array')
        }
        // Check if it's the standard Firecrawl map response with links property
        else if (typeof siteMapResponse === 'object' && siteMapResponse !== null && 'links' in siteMapResponse) {
          const links = (siteMapResponse as { links: unknown }).links
          console.log('[Knowledge Base Sync] Found links property, type:', typeof links, 'isArray:', Array.isArray(links))
          if (Array.isArray(links)) {
            // Extract URLs from link objects
            discoveredUrls = links
              .map((link: unknown) => {
                if (typeof link === 'object' && link !== null && 'url' in link) {
                  return (link as { url: unknown }).url
                }
                // Also handle if link is a string directly
                if (typeof link === 'string') {
                  return link
                }
                return link
              })
              .filter((url): url is string => typeof url === 'string')
            console.log('[Knowledge Base Sync] Extracted', discoveredUrls.length, 'URLs from links array')
          }
        }
        // Check if it's an object with data property
        else if (typeof siteMapResponse === 'object' && siteMapResponse !== null && 'data' in siteMapResponse) {
          const data = (siteMapResponse as { data: unknown }).data
          console.log('[Knowledge Base Sync] Found data property, type:', typeof data, 'isArray:', Array.isArray(data))
          if (Array.isArray(data)) {
            discoveredUrls = data
              .map((item: unknown) => {
                if (typeof item === 'object' && item !== null && 'url' in item) {
                  return (item as { url: unknown }).url
                }
                if (typeof item === 'string') {
                  return item
                }
                return null
              })
              .filter((url): url is string => typeof url === 'string' && url.startsWith('http'))
            console.log('[Knowledge Base Sync] Extracted', discoveredUrls.length, 'URLs from data array')
          }
        }
        // Additional fallback: check for any array property in the response
        else if (typeof siteMapResponse === 'object' && siteMapResponse !== null) {
          const responseObj = siteMapResponse as Record<string, unknown>
          // Look for any property that contains an array of URLs
          for (const [key, value] of Object.entries(responseObj)) {
            if (Array.isArray(value) && value.length > 0) {
              console.log('[Knowledge Base Sync] Found array property:', key, 'with', value.length, 'items')
              const potentialUrls = value
                .map((item: unknown) => {
                  if (typeof item === 'object' && item !== null && 'url' in item) {
                    return (item as { url: unknown }).url
                  }
                  if (typeof item === 'string' && item.startsWith('http')) {
                    return item
                  }
                  return null
                })
                .filter((url): url is string => typeof url === 'string')
              if (potentialUrls.length > 0) {
                discoveredUrls = potentialUrls
                console.log('[Knowledge Base Sync] Extracted', discoveredUrls.length, 'URLs from', key, 'property')
                break
              }
            }
          }
        }
        
        if (discoveredUrls.length > 0) {
          // Filter to same-domain URLs and normalize (handle www vs non-www)
          const normalizedDiscovered = discoveredUrls
            .map((url: string) => {
              if (typeof url !== 'string') return null
              try {
                // Only include same-domain URLs (handles www vs non-www)
                if (!isSameDomain(url, baseUrl)) return null
                return url
              } catch {
                // Try to construct full URL if relative
                try {
                  if (url.startsWith('/')) {
                    return `${baseUrl}${url}`
                  }
                  if (url.startsWith('http')) {
                    // Check domain even if URL construction failed above
                    if (!isSameDomain(url, baseUrl)) return null
                    return url
                  }
                  return `${baseUrl}/${url}`
                } catch {
                  return null
                }
              }
            })
            .filter((url): url is string => url !== null && url.startsWith('http'))
          
          console.log('[Knowledge Base Sync] After domain filtering:', normalizedDiscovered.length, 'URLs (from', discoveredUrls.length, 'discovered)')
          allUrls = Array.from(new Set([normalizedUrl, ...normalizedDiscovered]))
          console.log('[Knowledge Base Sync] Discovered', allUrls.length, 'pages via map')
        }
      }
      
      // Always supplement with link scraping to ensure we find all pages
      // (map might miss some pages that are linked but not in sitemap)
      // Run scrape in parallel with map processing for better performance
      const mainPageScrapePromise = firecrawl.scrape(normalizedUrl, {
        formats: ['markdown', 'links'],
        timeout: 60000,
      }).catch((error) => {
        console.warn('[Knowledge Base Sync] Main page scrape failed:', error)
        return null
      })
      
      // Process map results first, then await scrape
      const mainPageScrape = await mainPageScrapePromise

      if (mainPageScrape?.links && Array.isArray(mainPageScrape.links)) {
        console.log('[Knowledge Base Sync] Found', mainPageScrape.links.length, 'links from main page scrape')
        const linkUrls = mainPageScrape.links
          .map((link: string) => {
            if (typeof link !== 'string') return null
            try {
              if (link.startsWith('http')) {
                // Only include same-domain URLs (handles www vs non-www)
                if (!isSameDomain(link, baseUrl)) return null
                return link
              }
              if (link.startsWith('/')) {
                return `${baseUrl}${link}`
              }
              return `${baseUrl}/${link}`
            } catch {
              return null
            }
          })
          .filter((url): url is string => url !== null && url.startsWith('http'))
        
        console.log('[Knowledge Base Sync] Filtered to', linkUrls.length, 'same-domain URLs from links')
        
        // Merge with existing URLs (removes duplicates)
        const beforeCount = allUrls.length
        allUrls = Array.from(new Set([...allUrls, ...linkUrls]))
        const addedCount = allUrls.length - beforeCount
        if (addedCount > 0) {
          console.log('[Knowledge Base Sync] Added', addedCount, 'more pages via link scraping')
        }
        console.log('[Knowledge Base Sync] Total discovered:', allUrls.length, 'pages')
      } else {
        console.log('[Knowledge Base Sync] No links found in main page scrape or links is not an array')
      }
    } catch (error) {
      console.warn('[Knowledge Base Sync] Error discovering pages:', error)
    }

    // Prioritize relevant pages but include main page and a few others
    const productUrls: string[] = []
    const caseStudyUrls: string[] = []
    const aboutUrls: string[] = []
    const blogUrls: string[] = []
    const otherUrls: string[] = []

    // Optimize URL categorization with early returns and single URL parsing
    const categorizeUrl = (url: string): void => {
      try {
        // Only categorize same-domain URLs (handles www vs non-www)
        if (!isSameDomain(url, baseUrl)) return
        const urlObj = new URL(url)
        
        const path = urlObj.pathname.toLowerCase()
        
        // Use early returns for better performance
        if (path.includes('/product') || path.includes('/service') || path.includes('/pricing') || path.includes('/feature')) {
          productUrls.push(url)
          return
        }
        if (path.includes('/case-study') || path.includes('/testimonial') || path.includes('/customer') || path.includes('/success') || path.includes('/story')) {
          caseStudyUrls.push(url)
          return
        }
        if (path.includes('/about') || path.includes('/company') || path.includes('/team') || path.includes('/mission')) {
          aboutUrls.push(url)
          return
        }
        if (path.includes('/blog') || path.includes('/news') || path.includes('/article') || path.includes('/post') || path.includes('/press')) {
          blogUrls.push(url)
          return
        }
        otherUrls.push(url)
      } catch {
        // Skip invalid URLs
      }
    }

    allUrls.forEach(categorizeUrl)

    // Build prioritized URL lists per extraction type to minimize AI credit usage
    // Each extraction only processes relevant URLs instead of all URLs
    const maxUrlsPerCategory = parseInt(process.env.KNOWLEDGE_BASE_MAX_URLS_PER_CATEGORY || '5', 10)
    
    // Products: homepage + product pages (most important)
    const productExtractionUrls = [
      normalizedUrl,
      ...productUrls.slice(0, maxUrlsPerCategory)
    ].filter((url, index, self) => self.indexOf(url) === index)
    
    // Case studies: homepage + case study pages
    const caseStudyExtractionUrls = caseStudyUrls.length > 0
      ? [normalizedUrl, ...caseStudyUrls.slice(0, maxUrlsPerCategory)].filter((url, index, self) => self.indexOf(url) === index)
      : []
    
    // Metrics: homepage + about pages (metrics often on these pages)
    const metricsExtractionUrls = [
      normalizedUrl,
      ...aboutUrls.slice(0, 3)
    ].filter((url, index, self) => self.indexOf(url) === index)
    
    // News: homepage + blog/news pages
    const newsExtractionUrls = blogUrls.length > 0
      ? [normalizedUrl, ...blogUrls.slice(0, maxUrlsPerCategory)].filter((url, index, self) => self.indexOf(url) === index)
      : []
    
    // Content assets: homepage + blog/news pages
    const assetsExtractionUrls = blogUrls.length > 0
      ? [normalizedUrl, ...blogUrls.slice(0, maxUrlsPerCategory)].filter((url, index, self) => self.indexOf(url) === index)
      : []

    console.log('[Knowledge Base Sync] URL distribution for extractions:', {
      products: productExtractionUrls.length,
      caseStudies: caseStudyExtractionUrls.length,
      metrics: metricsExtractionUrls.length,
      news: newsExtractionUrls.length,
      assets: assetsExtractionUrls.length,
      totalUnique: new Set([
        ...productExtractionUrls,
        ...caseStudyExtractionUrls,
        ...metricsExtractionUrls,
        ...newsExtractionUrls,
        ...assetsExtractionUrls
      ]).size
    })

    // Define extraction configs with URL filtering to minimize AI credit usage
    // Only run extractions when relevant URLs exist
    const extractionConfigs: Array<{
      name: string
      urls: string[]
      schema: Record<string, unknown>
      prompt: string
    }> = []

    // Products extraction - always run (most important)
    extractionConfigs.push({
      name: 'products',
      urls: productExtractionUrls,
      schema: {
        type: "object",
        properties: {
          products: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string", description: "Specific product, plan, or service name (not the company name)" },
                description: { type: "string", description: "What this specific offering does" },
                keyFeatures: { type: "array", items: { type: "string" }, description: "Key features of this offering" },
                benefits: { type: "array", items: { type: "string" }, description: "Benefits of this offering" },
                pricing: { type: "string", description: "Pricing information if available" }
              },
              required: ["name", "description"]
            }
          }
        },
        required: ["products"]
      },
      prompt: `Extract SPECIFIC products, services, pricing plans, or features offered by this business. 

DO NOT include the company/platform name itself as a product.

DO include:
- Specific pricing tiers/plans (e.g., "Starter Plan", "Pro Plan", "Enterprise Plan") with their features and pricing
- Individual features or tools (e.g., "AI Content Generator", "Schedule Manager") with descriptions
- Specific services offered (e.g., "Custom Integration", "White Label Solution") with details
- Add-ons or modules with their capabilities

For each product/service:
- Provide a clear, descriptive name
- Include a detailed description of what it does and its benefits
- List key features and capabilities
- Include pricing information if available
- Mention any unique selling points or benefits

Focus on what customers can actually purchase or use, not the business itself.`
    })

    // Case studies - only if relevant URLs exist
    if (caseStudyExtractionUrls.length > 0) {
      extractionConfigs.push({
        name: 'caseStudies',
        urls: caseStudyExtractionUrls,
        schema: {
          type: "object",
          properties: {
            caseStudies: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  customerName: { type: "string" },
                  industry: { type: "string" },
                  problem: { type: "string" },
                  solution: { type: "string" },
                  results: { type: "string" }
                },
                required: ["customerName", "problem", "solution"]
              }
            }
          },
          required: ["caseStudies"]
        },
        prompt: "Extract customer success stories, case studies, or testimonials. Include customer names, their challenges, solutions used, and results achieved."
      })
    }

    // Metrics - always run (often on homepage/about)
    extractionConfigs.push({
      name: 'metrics',
      urls: metricsExtractionUrls,
      schema: {
        type: "object",
        properties: {
          metrics: {
            type: "array",
            items: {
              type: "object",
              properties: {
                description: { 
                  type: "string", 
                  description: "The full metric or statistic text as it appears on the page (e.g., 'Trusted by 10,000+ customers', '99.9% uptime guarantee', 'Rated 4.7/5 from 300+ reviews'). Include the complete statement, not just the number." 
                }
              },
              required: ["description"]
            }
          }
        },
        required: ["metrics"]
      },
      prompt: `Extract ALL business metrics, statistics, achievements, and impressive numbers from the website. 

IMPORTANT: 
- Extract the COMPLETE metric text as it appears on the page, including context
- Include customer counts, user numbers, ratings, reviews, performance metrics, growth stats, guarantees, and business achievements
- For each metric, capture the full statement (e.g., "Trusted by 10,000+ businesses" not just "10,000+")
- Include any qualifiers or context (e.g., "from 300+ reviews", "across 50+ countries")
- Extract metrics from hero sections, feature highlights, testimonials, and about pages

Return each metric as a complete, readable statement that provides full context.`
    })

    // News - only if blog/news URLs exist
    if (newsExtractionUrls.length > 0) {
      extractionConfigs.push({
        name: 'news',
        urls: newsExtractionUrls,
        schema: {
          type: "object",
          properties: {
            news: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  date: { type: "string", description: "Date in YYYY-MM-DD format or empty string" },
                  headline: { type: "string", description: "News headline or title" },
                  details: { type: "string", description: "Details or summary" }
                },
                required: ["headline", "details"]
              }
            }
          },
          required: ["news"]
        },
        prompt: "Extract recent news, announcements, press releases, or company updates. Include dates if available."
      })
    }

    // Content assets - only if blog/news URLs exist
    if (assetsExtractionUrls.length > 0) {
      extractionConfigs.push({
        name: 'contentAssets',
        urls: assetsExtractionUrls,
        schema: {
          type: "object",
          properties: {
            contentAssets: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  type: { type: "string", enum: ["blog", "whitepaper", "video", "testimonial", "report", "other"] },
                  title: { type: "string" },
                  url: { type: "string" },
                  summary: { type: "string" }
                },
                required: ["title", "summary"]
              }
            }
          },
          required: ["contentAssets"]
        },
        prompt: "Extract content assets like blog posts, articles, videos, whitepapers, reports, or guides. Include titles, URLs, and summaries."
      })
    }

    // Run only necessary extractions in parallel (skip empty categories)
    console.log(`[Knowledge Base Sync] Starting ${extractionConfigs.length} extractions (skipped ${5 - extractionConfigs.length} with no relevant URLs)...`)
    const extractionResults = await Promise.allSettled(
      extractionConfigs.map(config =>
        firecrawl.extract({
          urls: config.urls, // Use filtered URLs instead of all URLs
          prompt: config.prompt,
          schema: config.schema,
          timeout: 180000,
        }).catch((error) => {
          console.warn(`[Knowledge Base Sync] ${config.name} extraction failed:`, error)
          return null
        })
      )
    )

    // Map results to named variables (handle skipped extractions)
    const resultsMap = new Map<string, unknown>()
    extractionConfigs.forEach((config, index) => {
      const result = extractionResults[index]
      if (result.status === 'fulfilled' && result.value) {
        resultsMap.set(config.name, result.value)
      }
    })

    const productsResult = resultsMap.get('products') || null
    const caseStudiesResult = resultsMap.get('caseStudies') || null
    const metricsResult = resultsMap.get('metrics') || null
    const newsResult = resultsMap.get('news') || null
    const assetsResult = resultsMap.get('contentAssets') || null

    // Optimized helper function to extract data from Firecrawl extract response
    const extractDataFromResult = (result: unknown): unknown => {
      if (!result) return null
      
      // Handle array responses
      if (Array.isArray(result)) {
        if (result.length === 0) return null
        const firstResult = result[0]
        if (firstResult && typeof firstResult === 'object') {
          if ('data' in firstResult) return (firstResult as { data: unknown }).data
          if ('extract' in firstResult) {
            const extractValue = (firstResult as { extract: unknown }).extract
            return typeof extractValue === 'string' ? tryParseJSON(extractValue) : extractValue
          }
        }
        return firstResult
      }
      
      // Handle object responses
      if (typeof result === 'object' && result !== null) {
        const resultObj = result as Record<string, unknown>
        
        if ('data' in resultObj) {
          const data = resultObj.data
          return typeof data === 'string' ? tryParseJSON(data) : data
        }
        
        if ('extract' in resultObj) {
          const extractValue = resultObj.extract
          return typeof extractValue === 'string' ? tryParseJSON(extractValue) : extractValue
        }
        
        return result
      }
      
      return null
    }

    // Helper to safely parse JSON
    const tryParseJSON = (str: string): unknown => {
      try {
        return JSON.parse(str)
      } catch {
        return str
      }
    }

    // Optimized parser helper - extracts array from result based on schema key
    const parseExtractedArray = <T>(
      result: unknown,
      schemaKey: string,
      fallbackKey?: string
    ): T[] => {
      try {
        const extracted = extractDataFromResult(result)
        if (!extracted) return []
        
        if (Array.isArray(extracted)) {
          return extracted as T[]
        }
        
        if (typeof extracted === 'object' && extracted !== null) {
          const obj = extracted as Record<string, unknown>
          
          // Try schema key first
          if (schemaKey in obj && Array.isArray(obj[schemaKey])) {
            return obj[schemaKey] as T[]
          }
          
          // Try fallback key
          if (fallbackKey && fallbackKey in obj && Array.isArray(obj[fallbackKey])) {
            return obj[fallbackKey] as T[]
          }
          
          // Find first array value
          const arrayValue = Object.values(obj).find(v => Array.isArray(v))
          if (arrayValue) {
            return arrayValue as T[]
          }
        }
      } catch (error) {
        console.warn(`[Knowledge Base Sync] Failed to parse ${schemaKey}:`, error)
      }
      
      return []
    }

    // Parse all results in parallel (though parsing is fast, this keeps code clean)
    const [products, caseStudies, metricsArray, recentNews, contentAssets] = await Promise.all([
      Promise.resolve(parseExtractedArray<ProductService>(productsResult, 'products')),
      Promise.resolve(parseExtractedArray<CaseStudy>(caseStudiesResult, 'caseStudies')),
      Promise.resolve(parseExtractedArray<{ description: unknown }>(metricsResult, 'metrics')),
      Promise.resolve(parseExtractedArray<RecentNews>(newsResult, 'news')),
      Promise.resolve(parseExtractedArray<ContentAsset>(assetsResult, 'contentAssets'))
    ])

    // Transform metrics array
    const metrics: BusinessMetric[] = metricsArray.map((m) => ({
      description: (typeof m === 'object' && m !== null && 'description' in m)
        ? String((m as { description: unknown }).description || '')
        : String(m)
    }))

    // Only log if we have results (reduce noise)
    if (products.length > 0 || caseStudies.length > 0 || metrics.length > 0 || recentNews.length > 0 || contentAssets.length > 0) {
      console.log('[Knowledge Base Sync] Extraction complete:', {
        products: products.length,
        caseStudies: caseStudies.length,
        metrics: metrics.length,
        recentNews: recentNews.length,
        contentAssets: contentAssets.length,
      })
    }

    // Extract company name from URL to filter it out from products
    const companyName = normalizedUrl
      .replace(/^https?:\/\/(www\.)?/, '')
      .split('.')[0]
      .toLowerCase()
    
    // Filter products to remove company name itself and ensure completeness
    const filteredProducts = products.filter(p => {
      if (!p.name || !p.description) return false
      
      const nameLower = p.name.toLowerCase()
      const descLower = p.description.toLowerCase()
      
      // Exclude if product name is just the company name
      if (nameLower === companyName || nameLower.replace(/[^a-z0-9]/g, '') === companyName) {
        return false
      }
      
      // Exclude if description is too generic or just repeats the company name
      const genericPhrases = [
        'platform',
        'automation platform',
        'social media platform',
        'software platform'
      ]
      const isGeneric = genericPhrases.some(phrase => 
        nameLower === phrase || descLower === phrase
      )
      if (isGeneric && nameLower.includes(companyName)) {
        return false
      }
      
      return true
    })
    
    console.log('[Knowledge Base Sync] Filtered products:', {
      before: products.length,
      after: filteredProducts.length,
      removed: products.length - filteredProducts.length,
      companyName
    })

    return {
      products: filteredProducts,
      caseStudies: caseStudies.filter(cs => cs.customerName && cs.problem && cs.solution),
      metrics: metrics.filter(m => m.description && m.description.trim() !== ''),
      recentNews: recentNews.filter(n => n.headline && n.details),
      contentAssets: contentAssets.filter(a => a.title && a.summary),
    }
  } catch (error) {
    console.error('[Knowledge Base Sync] Error extracting data:', error)
    throw error
  }
}

/**
 * Fetch existing products from the knowledge_base collection
 */
export async function getExistingProducts(workspaceId: string): Promise<ProductService[]> {
  try {
    const kbDoc = await adminDb
      .collection('knowledge_base')
      .doc(workspaceId)
      .get()
    
    if (!kbDoc.exists) {
      return []
    }
    
    const kb = kbDoc.data() as KnowledgeBase
    return kb.products || []
  } catch (error) {
    console.warn('[Knowledge Base Sync] Failed to fetch existing products:', error)
    return []
  }
}

/**
 * Batch check multiple products for duplicates using a single LLM call
 * This is much more efficient than checking one-by-one
 */
async function batchCheckDuplicates(
  newProducts: ProductService[],
  existingProducts: ProductService[]
): Promise<Map<number, { isDuplicate: boolean; matchedProduct?: ProductService }>> {
  if (existingProducts.length === 0 || newProducts.length === 0) {
    return new Map(newProducts.map((_, idx) => [idx, { isDuplicate: false }]))
  }

  try {
    const model = getVertexAIModel()

    const prompt = `Compare NEW products with EXISTING products and determine which are duplicates.

NEW PRODUCTS:
${newProducts.map((p, idx) => `${idx + 1}. ${p.name} (${p.pricing || 'no pricing'})
   Description: ${p.description}`).join('\n\n')}

EXISTING PRODUCTS:
${existingProducts.map((p, idx) => `${idx + 1}. ${p.name} (${p.pricing || 'no pricing'})`).join('\n')}

Rules:
- "Agency Plan" = "Agency" (same product)
- Same pricing + similar features = duplicate
- Minor wording differences don't matter

Return JSON array with one object per NEW product:
[
  {"newIndex": 1, "isDuplicate": true, "matchIndex": 2, "reasoning": "same"},
  {"newIndex": 2, "isDuplicate": false, "matchIndex": null, "reasoning": "different"},
  ...
]

Keep reasoning SHORT (max 5 words). Return ONLY JSON array.`

    const result = await model.generateContent({
      contents: [{
        role: 'user',
        parts: [{ text: prompt }]
      }],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 2048, // Increased for batch responses
        topP: 0.95,
        topK: 40,
      },
    })

    const generatedText = result.response.candidates?.[0]?.content?.parts?.[0]?.text || ''
    if (!generatedText) {
      console.warn('[Knowledge Base Sync] No response from LLM for batch duplicate detection')
      return new Map(newProducts.map((_, idx) => [idx, { isDuplicate: false }]))
    }

    // Clean and parse JSON
    let jsonText = generatedText.trim()
      .replace(/```json\s*/g, '')
      .replace(/```\s*/g, '')
      .trim()
    
    const jsonMatch = jsonText.match(/\[[\s\S]*\]/)
    if (jsonMatch) {
      jsonText = jsonMatch[0]
    }

    let parsed: Array<{ newIndex: number; isDuplicate: boolean; matchIndex: number | null; reasoning?: string }>
    try {
      parsed = JSON.parse(jsonText)
      if (!Array.isArray(parsed)) {
        throw new Error('Response is not an array')
      }
    } catch (parseError) {
      console.warn('[Knowledge Base Sync] Failed to parse batch duplicate detection response:', parseError)
      return new Map(newProducts.map((_, idx) => [idx, { isDuplicate: false }]))
    }

    // Build result map
    const results = new Map<number, { isDuplicate: boolean; matchedProduct?: ProductService }>()
    
    for (const item of parsed) {
      const newIndex = item.newIndex - 1 // Convert to 0-based
      if (newIndex >= 0 && newIndex < newProducts.length) {
        if (item.isDuplicate && item.matchIndex !== null) {
          const matchIndex = item.matchIndex - 1 // Convert to 0-based
          const matchedProduct = existingProducts[matchIndex]
          results.set(newIndex, { isDuplicate: true, matchedProduct })
        } else {
          results.set(newIndex, { isDuplicate: false })
        }
      }
    }

    // Fill in any missing results (conservative: assume not duplicate)
    for (let i = 0; i < newProducts.length; i++) {
      if (!results.has(i)) {
        results.set(i, { isDuplicate: false })
      }
    }

    return results
  } catch (error) {
    console.error('[Knowledge Base Sync] Error in batch duplicate detection:', error)
    // On error, be conservative and assume none are duplicates
    return new Map(newProducts.map((_, idx) => [idx, { isDuplicate: false }]))
  }
}

/**
 * Deduplicate extracted products against existing products using batched LLM calls
 */
export async function deduplicateProducts(
  newProducts: ProductService[],
  existingProducts: ProductService[]
): Promise<ProductService[]> {
  if (existingProducts.length === 0 || newProducts.length === 0) {
    return newProducts
  }

  // Use batch checking for better performance
  const batchSize = 10 // Process 10 products per batch to avoid token limits
  const uniqueProducts: ProductService[] = []
  
  for (let i = 0; i < newProducts.length; i += batchSize) {
    const batch = newProducts.slice(i, i + batchSize)
    const batchResults = await batchCheckDuplicates(batch, existingProducts)
    
    batch.forEach((product, batchIdx) => {
      const result = batchResults.get(batchIdx)
      if (!result?.isDuplicate) {
        uniqueProducts.push(product)
      } else if (result.matchedProduct) {
        console.log(`[Knowledge Base Sync] Duplicate: "${product.name}" matches "${result.matchedProduct.name}"`)
      }
    })
  }

  console.log(`[Knowledge Base Sync] Deduplication complete: ${newProducts.length} new products -> ${uniqueProducts.length} unique products (${newProducts.length - uniqueProducts.length} duplicates removed)`)
  
  return uniqueProducts
}

export async function POST(request: NextRequest) {
  try {
    // Verify authentication
    const authResult = await verifyAuthOrRespond(request)
    if (authResult instanceof NextResponse) {
      return authResult // Return error response
    }

    const { userId } = authResult
    const body = await request.json()
    const { website, workspaceId } = body

    if (!website) {
      return NextResponse.json(
        { error: 'Website URL is required' },
        { status: 400 }
      )
    }

    if (!workspaceId) {
      return NextResponse.json(
        { error: 'Workspace ID is required' },
        { status: 400 }
      )
    }

    // Check if FIRECRAWL_API_KEY is available
    if (!process.env.FIRECRAWL_API_KEY) {
      return NextResponse.json(
        { error: 'Knowledge base sync service is not configured. Please contact support.' },
        { status: 500 }
      )
    }

    // Check sync quota before proceeding
    const { checkKnowledgeBaseSyncQuota } = await import('@/lib/quota-helpers')
    try {
      await checkKnowledgeBaseSyncQuota(userId, workspaceId)
    } catch (quotaError) {
      return NextResponse.json(
        { error: quotaError instanceof Error ? quotaError.message : 'Sync quota exceeded' },
        { status: 403 }
      )
    }

    console.log(`🔍 Syncing knowledge base from website: ${website}, workspace: ${workspaceId}`)

    // Run extraction and database fetch in parallel
    const [extractedData, existingProducts] = await Promise.all([
      extractKnowledgeBaseData(website),
      getExistingProducts(workspaceId)
    ])

    // Deduplicate products using batched LLM calls
    if (extractedData.products.length > 0 && existingProducts.length > 0) {
      console.log(`[Knowledge Base Sync] Running batched LLM deduplication for ${extractedData.products.length} products against ${existingProducts.length} existing...`)
      extractedData.products = await deduplicateProducts(extractedData.products, existingProducts)
    }

    // Calculate completeness score
    const completeness = {
      products: extractedData.products.length,
      caseStudies: extractedData.caseStudies.length,
      metrics: extractedData.metrics.length,
      news: extractedData.recentNews.length,
      contentAssets: extractedData.contentAssets.length,
    }
    
    const totalItems = completeness.products + completeness.caseStudies + completeness.metrics + completeness.news + completeness.contentAssets
    const hasData = totalItems > 0
    
    // Generate recommendations
    const recommendations: string[] = []
    if (completeness.products === 0) {
      recommendations.push('Add products/services to enable product-focused content')
    }
    if (completeness.caseStudies === 0) {
      recommendations.push('Add case studies/customer stories to enable social proof content')
    }
    if (completeness.metrics === 0) {
      recommendations.push('Add business metrics to enable data-driven content')
    }
    if (completeness.news === 0) {
      recommendations.push('Add recent news/announcements to enable timely content')
    }

    // Record successful sync (only if extraction succeeded)
    try {
      const { recordKnowledgeBaseSync } = await import('@/lib/quota-helpers')
      await recordKnowledgeBaseSync(workspaceId)
      console.log(`[Knowledge Base Sync] Sync quota recorded for workspace ${workspaceId}`)
    } catch (recordError) {
      // Log error but don't fail the request - sync was successful
      console.error('[Knowledge Base Sync] Error recording sync quota:', recordError)
    }

    return NextResponse.json({
      success: true,
      data: extractedData,
      completeness: {
        score: hasData ? 'good' : 'empty',
        hasData,
        totalItems,
        breakdown: completeness,
        recommendations: recommendations.length > 0 ? recommendations : ['Knowledge Base is well-populated!']
      },
    })
  } catch (error) {
    console.error('Error syncing knowledge base:', error)
    
    // Don't record sync quota if sync failed
    // Only record quota on successful syncs
    
    return NextResponse.json(
      { 
        error: error instanceof Error ? error.message : 'Failed to sync knowledge base',
        details: error instanceof Error ? error.stack : undefined
      },
      { status: 500 }
    )
  }
}











