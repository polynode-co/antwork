import { NextRequest, NextResponse } from 'next/server'
import Firecrawl from '@mendable/firecrawl-js'
import { adminAuth, getAdminDb } from '@/lib/firebase-admin'
import { ProductService, CaseStudy, BusinessMetric, RecentNews, ContentAsset, BrandDNA } from '@/types/database'
import { VertexAI } from '@google-cloud/vertexai'

const adminDb = getAdminDb()

// Initialize Vertex AI
const PROJECT_ID = process.env.NEXT_PUBLIC_PROJECT_ID || 'antwork-app-dev-01'
const LOCATION = process.env.NEXT_PUBLIC_LOCATION || 'europe-west1'

const vertexAI = new VertexAI({
  project: PROJECT_ID,
  location: LOCATION,
})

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
 * Extract knowledge base data from website using Firecrawl
 */
async function extractKnowledgeBaseData(websiteUrl: string) {
  try {
    const normalizedUrl = normalizeUrl(websiteUrl)
    const firecrawl = getFirecrawl()
    
    console.log('[Knowledge Base Sync] Starting extraction from:', normalizedUrl)
    
    // Use Firecrawl map to discover all pages on the site
    let allUrls: string[] = [normalizedUrl] // Always include main page
    const baseUrl = new URL(normalizedUrl).origin
    
    try {
      console.log('[Knowledge Base Sync] Mapping website to discover pages...')
      const siteMapResponse = await firecrawl.map(normalizedUrl, {
        limit: 50, // Limit to 50 pages to avoid timeout
        timeout: 60000,
      }).catch((error) => {
        console.warn('[Knowledge Base Sync] Site map failed, falling back to scrape:', error)
        return null
      })

      // Handle Firecrawl map response structure
      // Response format: { success: true, links: [{ url, title, description }] }
      let discoveredUrls: string[] = []
      
      if (siteMapResponse) {
        // Check if it's the standard Firecrawl map response with links property
        if (typeof siteMapResponse === 'object' && siteMapResponse !== null && 'links' in siteMapResponse) {
          const links = (siteMapResponse as { links: unknown }).links
          if (Array.isArray(links)) {
            // Extract URLs from link objects
            discoveredUrls = links
              .map((link: unknown) => {
                if (typeof link === 'object' && link !== null && 'url' in link) {
                  return (link as { url: unknown }).url
                }
                return link
              })
              .filter((url): url is string => typeof url === 'string')
          }
        }
        // Fallback: check if it's an array directly
        else if (Array.isArray(siteMapResponse)) {
          discoveredUrls = siteMapResponse
        }
        // Fallback: check if it's an object with data property
        else if (typeof siteMapResponse === 'object' && siteMapResponse !== null && 'data' in siteMapResponse) {
          const data = (siteMapResponse as { data: unknown }).data
          if (Array.isArray(data)) {
            discoveredUrls = data
          }
        }
        
        if (discoveredUrls.length > 0) {
          // Filter to same-domain URLs and normalize
          const normalizedDiscovered = discoveredUrls
            .map((url: string) => {
              if (typeof url !== 'string') return null
              try {
                const urlObj = new URL(url)
                // Only include same-domain URLs
                if (urlObj.origin !== baseUrl) return null
                return url
              } catch {
                // Try to construct full URL if relative
                try {
                  if (url.startsWith('/')) {
                    return `${baseUrl}${url}`
                  }
                  if (url.startsWith('http')) {
                    return url
                  }
                  return `${baseUrl}/${url}`
                } catch {
                  return null
                }
              }
            })
            .filter((url): url is string => url !== null && url.startsWith('http'))
          
          allUrls = Array.from(new Set([normalizedUrl, ...normalizedDiscovered]))
          console.log('[Knowledge Base Sync] Discovered', allUrls.length, 'pages via map')
        }
      }
      
      // Always supplement with link scraping to ensure we find all pages
      // (map might miss some pages that are linked but not in sitemap)
      console.log('[Knowledge Base Sync] Supplementing with link scraping...')
      const mainPageScrape = await firecrawl.scrape(normalizedUrl, {
        formats: ['markdown', 'links'],
        timeout: 60000,
      }).catch((error) => {
        console.warn('[Knowledge Base Sync] Main page scrape failed:', error)
        return null
      })

      if (mainPageScrape?.links && Array.isArray(mainPageScrape.links)) {
        const linkUrls = mainPageScrape.links
          .map((link: string) => {
            if (typeof link !== 'string') return null
            try {
              if (link.startsWith('http')) {
                const urlObj = new URL(link)
                // Only include same-domain URLs
                if (urlObj.origin !== baseUrl) return null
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
        
        // Merge with existing URLs (removes duplicates)
        const beforeCount = allUrls.length
        allUrls = Array.from(new Set([...allUrls, ...linkUrls]))
        const addedCount = allUrls.length - beforeCount
        if (addedCount > 0) {
          console.log('[Knowledge Base Sync] Added', addedCount, 'more pages via link scraping')
        }
        console.log('[Knowledge Base Sync] Total discovered:', allUrls.length, 'pages')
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

    allUrls.forEach((url: string) => {
      try {
        const urlObj = new URL(url)
        if (urlObj.origin !== baseUrl) return // Only same-domain URLs
        
        const path = urlObj.pathname.toLowerCase()
        
        if (path.includes('/product') || path.includes('/service') || path.includes('/pricing') || path.includes('/feature')) {
          productUrls.push(url)
        } else if (path.includes('/case-study') || path.includes('/testimonial') || path.includes('/customer') || path.includes('/success') || path.includes('/story')) {
          caseStudyUrls.push(url)
        } else if (path.includes('/about') || path.includes('/company') || path.includes('/team') || path.includes('/mission')) {
          aboutUrls.push(url)
        } else if (path.includes('/blog') || path.includes('/news') || path.includes('/article') || path.includes('/post') || path.includes('/press')) {
          blogUrls.push(url)
        } else {
          otherUrls.push(url)
        }
      } catch {
        // Skip invalid URLs
      }
    })

    // Build prioritized URL list
    const urlsToScrape = [
      normalizedUrl, // Always include main page first
      ...productUrls.slice(0, 5),
      ...caseStudyUrls.slice(0, 5),
      ...aboutUrls.slice(0, 3),
      ...blogUrls.slice(0, 10),
      ...otherUrls.slice(0, 5), // Include some other pages too
    ].filter((url, index, self) => self.indexOf(url) === index) // Remove duplicates

    console.log('[Knowledge Base Sync] URLs to scrape:', urlsToScrape.length, {
      products: productUrls.length,
      caseStudies: caseStudyUrls.length,
      about: aboutUrls.length,
      blog: blogUrls.length,
      other: otherUrls.length,
    })

    // Extract products using JSON schema for better structure
    const productsSchema = {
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
    }

    const productsResult = await firecrawl.extract({
      urls: urlsToScrape,
      prompt: `Extract SPECIFIC products, services, pricing plans, or features offered by this business. 
DO NOT include the company/platform name itself as a product.
DO include:
- Specific pricing tiers/plans (e.g., "Starter Plan", "Pro Plan", "Enterprise Plan")
- Individual features or tools (e.g., "AI Content Generator", "Schedule Manager")
- Specific services offered (e.g., "Custom Integration", "White Label Solution")
- Add-ons or modules

Focus on what customers can actually purchase or use, not the business itself.`,
      schema: productsSchema,
      timeout: 180000,
    }).catch((error) => {
      console.warn('[Knowledge Base Sync] Products extraction failed:', error)
      return null
    })
    
    console.log('[Knowledge Base Sync] Raw products result:', JSON.stringify(productsResult, null, 2))

    // Extract case studies with schema
    const caseStudiesSchema = {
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
    }

    const caseStudiesResult = await firecrawl.extract({
      urls: urlsToScrape,
      prompt: "Extract customer success stories, case studies, or testimonials. Include customer names, their challenges, solutions used, and results achieved.",
      schema: caseStudiesSchema,
      timeout: 180000,
    }).catch((error) => {
      console.warn('[Knowledge Base Sync] Case studies extraction failed:', error)
      return null
    })

    // Extract metrics with schema
    const metricsSchema = {
      type: "object",
      properties: {
        metrics: {
          type: "array",
          items: {
            type: "object",
            properties: {
              description: { type: "string", description: "The metric or statistic (e.g., '10,000+ customers', '99.9% uptime')" }
            },
            required: ["description"]
          }
        }
      },
      required: ["metrics"]
    }

    const metricsResult = await firecrawl.extract({
      urls: urlsToScrape,
      prompt: "Extract business metrics, statistics, achievements, or impressive numbers. Include customer counts, performance metrics, growth stats, and business achievements.",
      schema: metricsSchema,
      timeout: 180000,
    }).catch((error) => {
      console.warn('[Knowledge Base Sync] Metrics extraction failed:', error)
      return null
    })

    // Extract news with schema
    const newsSchema = {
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
    }

    const newsResult = await firecrawl.extract({
      urls: urlsToScrape,
      prompt: "Extract recent news, announcements, press releases, or company updates. Include dates if available.",
      schema: newsSchema,
      timeout: 180000,
    }).catch((error) => {
      console.warn('[Knowledge Base Sync] News extraction failed:', error)
      return null
    })

    // Extract content assets with schema
    const assetsSchema = {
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
    }

    const assetsResult = await firecrawl.extract({
      urls: urlsToScrape,
      prompt: "Extract content assets like blog posts, articles, videos, whitepapers, reports, or guides. Include titles, URLs, and summaries.",
      schema: assetsSchema,
      timeout: 180000,
    }).catch((error) => {
      console.warn('[Knowledge Base Sync] Assets extraction failed:', error)
      return null
    })

    // Helper function to extract data from Firecrawl extract response
    const extractDataFromResult = (result: unknown): unknown => {
      if (!result) return null
      
      let extractedData: unknown = null
      
      // Firecrawl V2 Extract API response format: { success: true, data: {...}, status: "completed" }
      // The SDK should return this after polling is complete
      if (typeof result === 'object' && result !== null) {
        const resultObj = result as Record<string, unknown>
        
        // Check for V2 API response with data property
        if ('data' in resultObj) {
          // data can be the extracted object directly or contain arrays
          extractedData = resultObj.data
          
          // If data is a string, try to parse it as JSON
          if (typeof extractedData === 'string') {
            try {
              extractedData = JSON.parse(extractedData)
            } catch {
              // Not JSON, keep as is
            }
          }
        }
        // Check for extract property (older format)
        else if ('extract' in resultObj) {
          const extractValue = resultObj.extract
          if (typeof extractValue === 'string') {
            try {
              extractedData = JSON.parse(extractValue)
            } catch {
              extractedData = extractValue
            }
          } else {
            extractedData = extractValue
          }
        }
        // If it's an array, process first element
        else if (Array.isArray(result)) {
          if (result.length === 0) return null
          const firstResult = result[0]
          if (firstResult && typeof firstResult === 'object' && 'extract' in firstResult) {
            const extractValue = (firstResult as { extract: unknown }).extract
            if (typeof extractValue === 'string') {
              try {
                extractedData = JSON.parse(extractValue)
              } catch {
                extractedData = extractValue
              }
            } else {
              extractedData = extractValue
            }
          } else if (firstResult && typeof firstResult === 'object' && 'data' in firstResult) {
            extractedData = (firstResult as { data: unknown }).data
          } else {
            extractedData = firstResult
          }
        }
        // Otherwise use the object itself
        else {
          extractedData = result
        }
      }
      
      return extractedData
    }

    // Parse results
    let products: ProductService[] = []
    let caseStudies: CaseStudy[] = []
    let metrics: BusinessMetric[] = []
    let recentNews: RecentNews[] = []
    let contentAssets: ContentAsset[] = []

    try {
      const extracted = extractDataFromResult(productsResult)
      console.log('[Knowledge Base Sync] Extracted products data:', JSON.stringify(extracted, null, 2))
      
      if (extracted && typeof extracted === 'object') {
        // Check if it has a products property (from schema)
        if ('products' in extracted) {
          const productsArray = (extracted as { products: unknown }).products
          if (Array.isArray(productsArray)) {
            products = productsArray as ProductService[]
          }
        }
        // Fallback: check if it's an array directly
        else if (Array.isArray(extracted)) {
          products = extracted as ProductService[]
        }
        // Fallback: check for any array value in the object
        else {
          const values = Object.values(extracted)
          const arrayValue = values.find(v => Array.isArray(v))
          if (arrayValue) {
            products = arrayValue as ProductService[]
          }
        }
      }
      console.log('[Knowledge Base Sync] Parsed products count:', products.length)
      if (products.length > 0) {
        console.log('[Knowledge Base Sync] Product names:', products.map(p => p.name).join(', '))
      }
    } catch (error) {
      console.warn('[Knowledge Base Sync] Failed to parse products:', error)
    }

    try {
      const extracted = extractDataFromResult(caseStudiesResult)
      if (extracted && typeof extracted === 'object') {
        // Check for schema property
        if ('caseStudies' in extracted) {
          const array = (extracted as { caseStudies: unknown }).caseStudies
          if (Array.isArray(array)) {
            caseStudies = array as CaseStudy[]
          }
        }
        // Fallback: check if it's an array
        else if (Array.isArray(extracted)) {
          caseStudies = extracted as CaseStudy[]
        }
        // Fallback: find any array value
        else {
          const values = Object.values(extracted)
          const arrayValue = values.find(v => Array.isArray(v))
          if (arrayValue) {
            caseStudies = arrayValue as CaseStudy[]
          }
        }
      }
    } catch (error) {
      console.warn('[Knowledge Base Sync] Failed to parse case studies:', error)
    }

    try {
      const extracted = extractDataFromResult(metricsResult)
      let metricsArray: unknown[] = []
      
      if (extracted && typeof extracted === 'object') {
        // Check for schema property
        if ('metrics' in extracted) {
          const array = (extracted as { metrics: unknown }).metrics
          if (Array.isArray(array)) {
            metricsArray = array
          }
        }
        // Fallback: check if it's an array
        else if (Array.isArray(extracted)) {
          metricsArray = extracted
        }
        // Fallback: find any array value
        else {
          const values = Object.values(extracted)
          const arrayValue = values.find(v => Array.isArray(v))
          if (arrayValue && Array.isArray(arrayValue)) {
            metricsArray = arrayValue
          }
        }
      }
      
      metrics = metricsArray.map((m: unknown) => {
        if (typeof m === 'object' && m !== null && 'description' in m) {
          return { description: (m as { description: unknown }).description || '' } as BusinessMetric
        }
        return { description: String(m) } as BusinessMetric
      })
    } catch (error) {
      console.warn('[Knowledge Base Sync] Failed to parse metrics:', error)
    }

    try {
      const extracted = extractDataFromResult(newsResult)
      if (extracted && typeof extracted === 'object') {
        // Check for schema property
        if ('news' in extracted) {
          const array = (extracted as { news: unknown }).news
          if (Array.isArray(array)) {
            recentNews = array as RecentNews[]
          }
        }
        // Fallback: check if it's an array
        else if (Array.isArray(extracted)) {
          recentNews = extracted as RecentNews[]
        }
        // Fallback: find any array value
        else {
          const values = Object.values(extracted)
          const arrayValue = values.find(v => Array.isArray(v))
          if (arrayValue) {
            recentNews = arrayValue as RecentNews[]
          }
        }
      }
    } catch (error) {
      console.warn('[Knowledge Base Sync] Failed to parse news:', error)
    }

    try {
      const extracted = extractDataFromResult(assetsResult)
      if (extracted && typeof extracted === 'object') {
        // Check for schema property
        if ('contentAssets' in extracted) {
          const array = (extracted as { contentAssets: unknown }).contentAssets
          if (Array.isArray(array)) {
            contentAssets = array as ContentAsset[]
          }
        }
        // Fallback: check if it's an array
        else if (Array.isArray(extracted)) {
          contentAssets = extracted as ContentAsset[]
        }
        // Fallback: find any array value
        else {
          const values = Object.values(extracted)
          const arrayValue = values.find(v => Array.isArray(v))
          if (arrayValue) {
            contentAssets = arrayValue as ContentAsset[]
          }
        }
      }
    } catch (error) {
      console.warn('[Knowledge Base Sync] Failed to parse assets:', error)
    }

    console.log('[Knowledge Base Sync] Extraction complete:', {
      products: products.length,
      caseStudies: caseStudies.length,
      metrics: metrics.length,
      recentNews: recentNews.length,
      contentAssets: contentAssets.length,
    })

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
 * Fetch existing products from the database
 */
async function getExistingProducts(workspaceId: string): Promise<ProductService[]> {
  try {
    const brandDnaDoc = await adminDb
      .collection('brand_dna')
      .doc(workspaceId)
      .get()
    
    if (!brandDnaDoc.exists) {
      return []
    }
    
    const brandDna = brandDnaDoc.data() as BrandDNA
    return brandDna.brandIdentity?.products || []
  } catch (error) {
    console.warn('[Knowledge Base Sync] Failed to fetch existing products:', error)
    return []
  }
}

/**
 * Use LLM to determine if a new product is a duplicate of any existing products
 */
async function checkIfDuplicate(
  newProduct: ProductService,
  existingProducts: ProductService[]
): Promise<{ isDuplicate: boolean; matchedProduct?: ProductService }> {
  if (existingProducts.length === 0) {
    return { isDuplicate: false }
  }

  try {
    const model = vertexAI.getGenerativeModel({
      model: 'gemini-2.5-flash',
    })

    const prompt = `Compare the NEW product with EXISTING products and determine if it's a duplicate.

NEW: ${newProduct.name} (${newProduct.pricing || 'no pricing'})
${newProduct.description}

EXISTING:
${existingProducts.map((p, idx) => `${idx + 1}. ${p.name} (${p.pricing || 'no pricing'})`).join('\n')}

Rules:
- "Agency Plan" = "Agency" (same product)
- Same pricing + similar features = duplicate
- Minor wording differences don't matter

Return JSON only:
{"isDuplicate": true, "matchIndex": 1, "reasoning": "same"}
OR
{"isDuplicate": false, "matchIndex": null, "reasoning": "different"}

Keep reasoning SHORT (max 5 words). Return ONLY JSON.`

    const result = await model.generateContent({
      contents: [{
        role: 'user',
        parts: [{ text: prompt }]
      }],
      generationConfig: {
        temperature: 0.1, // Low temperature for consistent, deterministic results
        maxOutputTokens: 1024, // Increased to ensure complete responses
        topP: 0.95,
        topK: 40,
      },
    })

    const response = result.response
    const finishReason = response.candidates?.[0]?.finishReason
    const generatedText = response.candidates?.[0]?.content?.parts?.[0]?.text || ''

    if (!generatedText) {
      console.warn('[Knowledge Base Sync] No response from LLM for duplicate detection')
      return { isDuplicate: false }
    }

    // Check finish reason
    if (finishReason && finishReason !== 'STOP') {
      console.warn(`[Knowledge Base Sync] Unusual finish reason for "${newProduct.name}": ${finishReason}`)
    }

    // Log the FULL raw response for debugging
    console.log(`[Knowledge Base Sync] LLM FULL response for "${newProduct.name}":`, JSON.stringify(generatedText))
    console.log(`[Knowledge Base Sync] Response length:`, generatedText.length, 'chars')

    // Parse JSON from response with extensive cleaning
    let jsonText = generatedText.trim()
    
    // Remove markdown code blocks
    if (jsonText.startsWith('```json')) {
      jsonText = jsonText.replace(/```json\s*/g, '').replace(/```\s*$/g, '')
    } else if (jsonText.startsWith('```')) {
      jsonText = jsonText.replace(/```\s*/g, '').replace(/```\s*$/g, '')
    }
    
    // Clean up common JSON issues
    jsonText = jsonText.trim()
    
    // Try to find JSON object boundaries if there's extra text
    const jsonMatch = jsonText.match(/\{[\s\S]*\}/)
    if (jsonMatch) {
      jsonText = jsonMatch[0]
    }

    // Try to fix incomplete JSON by closing open strings and objects
    if (jsonText.includes('"reasoning"') && !jsonText.includes('"reasoning":')) {
      // Incomplete reasoning field
      console.warn('[Knowledge Base Sync] Detected incomplete reasoning field, attempting to fix')
      jsonText = jsonText.replace(/"reasoning"\s*$/, '"reasoning": "incomplete"')
    }
    
    // If JSON ends with an incomplete string, try to close it
    if (jsonText.endsWith(': "') || jsonText.match(/"[^"]*$/)) {
      console.warn('[Knowledge Base Sync] Detected incomplete string, attempting to close')
      // Count opening braces vs closing braces
      const openBraces = (jsonText.match(/\{/g) || []).length
      const closeBraces = (jsonText.match(/\}/g) || []).length
      const openQuotes = (jsonText.match(/"/g) || []).length
      
      // If we have an odd number of quotes, we have an unclosed string
      if (openQuotes % 2 === 1) {
        jsonText += '"'
      }
      
      // Close any unclosed braces
      for (let i = 0; i < (openBraces - closeBraces); i++) {
        jsonText += '}'
      }
    }

    let parsed
    try {
      parsed = JSON.parse(jsonText)
    } catch (parseError) {
      // If JSON parsing fails, try to extract values with regex as fallback
      console.warn('[Knowledge Base Sync] JSON parse failed, attempting regex extraction')
      const isDuplicateMatch = jsonText.match(/"isDuplicate"\s*:\s*(true|false)/)
      const matchIndexMatch = jsonText.match(/"matchIndex"\s*:\s*(\d+|null)/)
      
      if (isDuplicateMatch) {
        parsed = {
          isDuplicate: isDuplicateMatch[1] === 'true',
          matchIndex: matchIndexMatch ? (matchIndexMatch[1] === 'null' ? null : parseInt(matchIndexMatch[1])) : null,
          reasoning: 'extracted from incomplete response'
        }
        console.log('[Knowledge Base Sync] Successfully extracted values via regex:', parsed)
      } else {
        throw parseError // Re-throw if we can't extract anything useful
      }
    }
    
    if (parsed.isDuplicate && parsed.matchIndex !== null) {
      const matchIndex = parsed.matchIndex - 1 // Convert 1-based to 0-based
      const matchedProduct = existingProducts[matchIndex]
      console.log(`[Knowledge Base Sync] Duplicate detected: "${newProduct.name}" matches existing "${matchedProduct?.name}". Reasoning: ${parsed.reasoning}`)
      return { isDuplicate: true, matchedProduct }
    }

    console.log(`[Knowledge Base Sync] Not a duplicate: "${newProduct.name}". Reasoning: ${parsed.reasoning}`)
    return { isDuplicate: false }
  } catch (error) {
    console.error('[Knowledge Base Sync] Error in duplicate detection for', newProduct.name)
    console.error('Error:', error)
    if (error instanceof SyntaxError) {
      console.error('Failed to parse JSON. Check the LLM response above.')
    }
    // On error, be conservative and assume it's not a duplicate
    return { isDuplicate: false }
  }
}

/**
 * Deduplicate extracted products against existing products using LLM
 */
async function deduplicateProducts(
  newProducts: ProductService[],
  existingProducts: ProductService[]
): Promise<ProductService[]> {
  if (existingProducts.length === 0) {
    return newProducts
  }

  const uniqueProducts: ProductService[] = []
  
  for (const newProduct of newProducts) {
    const { isDuplicate } = await checkIfDuplicate(newProduct, existingProducts)
    
    if (!isDuplicate) {
      uniqueProducts.push(newProduct)
    }
  }

  console.log(`[Knowledge Base Sync] Deduplication complete: ${newProducts.length} new products -> ${uniqueProducts.length} unique products (${newProducts.length - uniqueProducts.length} duplicates removed)`)
  
  return uniqueProducts
}

export async function POST(request: NextRequest) {
  try {
    // Verify Firebase auth token
    const authHeader = request.headers.get('Authorization')
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Unauthorized - No token provided' },
        { status: 401 }
      )
    }

    const token = authHeader.split('Bearer ')[1]
    try {
      await adminAuth.verifyIdToken(token)
    } catch (error) {
      console.error('Token verification failed:', error)
      return NextResponse.json(
        { error: 'Unauthorized - Invalid token' },
        { status: 401 }
      )
    }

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

    console.log(`🔍 Syncing knowledge base from website: ${website}, workspace: ${workspaceId}`)

    // Extract knowledge base data
    const extractedData = await extractKnowledgeBaseData(website)

    // Fetch existing products from database
    console.log('[Knowledge Base Sync] Fetching existing products for deduplication...')
    const existingProducts = await getExistingProducts(workspaceId)
    console.log(`[Knowledge Base Sync] Found ${existingProducts.length} existing products`)

    // Deduplicate products using LLM
    if (extractedData.products.length > 0 && existingProducts.length > 0) {
      console.log('[Knowledge Base Sync] Running LLM-based deduplication...')
      extractedData.products = await deduplicateProducts(extractedData.products, existingProducts)
    }

    return NextResponse.json({
      success: true,
      data: extractedData,
    })
  } catch (error) {
    console.error('Error syncing knowledge base:', error)
    return NextResponse.json(
      { 
        error: error instanceof Error ? error.message : 'Failed to sync knowledge base',
        details: error instanceof Error ? error.stack : undefined
      },
      { status: 500 }
    )
  }
}

