import { NextRequest, NextResponse } from 'next/server'
import { ssrfSafeFetch, SsrfError } from '@/lib/ssrf-safe-fetch'
import { limitByIp } from '@/lib/ip-rate-limit'

export const dynamic = 'force-dynamic'

/**
 * Fetches one IP may make per minute. Each is an outbound fetch of a page the
 * caller names; a composer previews one link per network, a few at a time.
 */
const PER_IP = { count: 30, windowMs: 60 * 1000 }

interface LinkMetadata {
  title?: string
  description?: string
  image?: string
  url: string
  siteName?: string
}

/**
 * Fetch metadata from a URL (Open Graph tags, meta tags, etc.)
 */
export async function GET(request: NextRequest) {
  const limited = limitByIp(request.headers, 'link-metadata', PER_IP)
  if (limited) return limited

  try {
    const searchParams = request.nextUrl.searchParams
    let url = searchParams.get('url')

    console.log('Metadata request for URL:', url)

    if (!url) {
      console.error('No URL provided')
      return NextResponse.json(
        { error: 'URL parameter is required' },
        { status: 400 }
      )
    }

    // Decode URL if encoded
    try {
      url = decodeURIComponent(url)
    } catch {
      // error-reporting: log-only — a URL that will not parse is handled by the
      // fallback below
      // If decoding fails, use original
    }

    // Remove hash fragment for fetching (but keep it in the metadata URL)
    const urlWithoutHash = url.split('#')[0]
    const urlForFetch = urlWithoutHash || url

    // Validate URL
    let parsedUrl: URL
    try {
      parsedUrl = new URL(urlForFetch)
    } catch (error) {
      // error-reporting: log-only — a URL that will not parse is handled by the
      // fallback below
      console.error('Invalid URL format:', urlForFetch, error)
      return NextResponse.json(
        { error: 'Invalid URL format' },
        { status: 400 }
      )
    }

    console.log('Fetching metadata from:', urlForFetch)

    // Fetch the HTML through the SSRF-safe wrapper. http+https are both allowed
    // (link previews of arbitrary public sites); internal/metadata/loopback IPs
    // are blocked regardless of scheme, redirects are re-validated, body capped.
    const response = await ssrfSafeFetch(urlForFetch, {
      allowedProtocols: ['http:', 'https:'],
      maxBytes: 5 * 1024 * 1024,
      timeoutMs: 15000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Referer': parsedUrl.origin,
      },
    })

    console.log('Metadata fetch response status:', response.status)

    if (!response.ok) {
      console.error('Failed to fetch URL:', response.status)
      // Return basic metadata even if fetch fails
      return NextResponse.json({
        url: url,
        siteName: parsedUrl.hostname.replace('www.', ''),
      })
    }

    const html = response.body.toString('utf-8')
    console.log('HTML fetched, length:', html.length)

    return extractMetadataFromHtml(html, url, parsedUrl)
  } catch (error) {
    // error-reporting: log-only — this route fetches arbitrary user-supplied
    // third-party URLs, which is the log tier named in AGENTS.md. SSRF attempts
    // and dead links are the normal traffic here, not defects.
    // Reject SSRF attempts outright rather than leaking a fallback.
    if (error instanceof SsrfError) {
      console.warn('Blocked SSRF attempt in link metadata:', error.message)
      return NextResponse.json({ error: 'Invalid or disallowed URL' }, { status: 400 })
    }

    console.error('Error fetching link metadata:', error)
    
    // Try to extract basic info from the URL even if fetch fails
    try {
      const searchParams = request.nextUrl.searchParams
      const url = searchParams.get('url')
      if (url) {
        const urlWithoutHash = url.split('#')[0]
        const parsedUrl = new URL(urlWithoutHash || url)
        return NextResponse.json({
          url: url,
          siteName: parsedUrl.hostname.replace('www.', ''),
        })
      }
    } catch {
      // error-reporting: log-only — a URL too malformed to parse falls through
      // to the error response below.
    }
    
    if (error instanceof Error && error.name === 'AbortError') {
      return NextResponse.json(
        { error: 'Request timeout' },
        { status: 408 }
      )
    }

    return NextResponse.json(
      { error: 'Failed to fetch link metadata' },
      { status: 500 }
    )
  }
}

// Extract metadata from HTML content
function extractMetadataFromHtml(html: string, url: string, parsedUrl: URL): NextResponse {
  // Extract metadata from HTML
  const metadata: LinkMetadata = {
    url: url, // Keep original URL with hash if present
  }

  // Extract Open Graph tags - handle various quote styles and spacing
  // Try property first, then content first
  let ogTitleMatch = html.match(/<meta\s+property=["']og:title["']\s+content=["']([^"']+)["']/i)
  if (!ogTitleMatch) {
    ogTitleMatch = html.match(/<meta\s+content=["']([^"']+)["']\s+property=["']og:title["']/i)
  }
  
  let ogDescriptionMatch = html.match(/<meta\s+property=["']og:description["']\s+content=["']([^"']+)["']/i)
  if (!ogDescriptionMatch) {
    ogDescriptionMatch = html.match(/<meta\s+content=["']([^"']+)["']\s+property=["']og:description["']/i)
  }
  
  // Debug: Try to find any og:image related tags with more flexible matching
  // Look for meta tags that might contain og:image
  const metaTags = html.match(/<meta[^>]*>/gi) || []
  const ogImageRelated = metaTags.filter(tag => /og:image/i.test(tag))
  
  if (ogImageRelated.length > 0) {
    console.log('Found og:image related tags:', ogImageRelated.slice(0, 3))
  } else {
    console.log('No og:image tags found in HTML')
    // Debug: Show some meta tags to see what format they use
    const sampleMetaTags = metaTags.slice(0, 10)
    console.log('Sample meta tags:', sampleMetaTags)
  }

  // Try multiple image patterns - handle various quote styles and HTML entities
  // First, try to find the tag and extract content manually for more flexibility
  let ogImageMatch: RegExpMatchArray | null = null
  
  // Pattern 1: property="og:image" content="..." (standard order)
  ogImageMatch = html.match(/<meta[^>]*property\s*=\s*["']og:image["'][^>]*content\s*=\s*["']([^"']+)["'][^>]*>/i)
  
  // Pattern 2: content="..." property="og:image" (reversed order)
  if (!ogImageMatch) {
    ogImageMatch = html.match(/<meta[^>]*content\s*=\s*["']([^"']+)["'][^>]*property\s*=\s*["']og:image["'][^>]*>/i)
  }
  
  // Pattern 3: property="og:image:secure_url" content="..."
  if (!ogImageMatch) {
    ogImageMatch = html.match(/<meta[^>]*property\s*=\s*["']og:image:secure_url["'][^>]*content\s*=\s*["']([^"']+)["'][^>]*>/i)
  }
  
  // Pattern 4: content="..." property="og:image:secure_url" (reversed)
  if (!ogImageMatch) {
    ogImageMatch = html.match(/<meta[^>]*content\s*=\s*["']([^"']+)["'][^>]*property\s*=\s*["']og:image:secure_url["'][^>]*>/i)
  }
  
  // Pattern 5: Handle single quotes
  if (!ogImageMatch) {
    ogImageMatch = html.match(/<meta[^>]*property\s*=\s*[']og:image['][^>]*content\s*=\s*[']([^']+)['][^>]*>/i)
  }
  
  // Pattern 6: Handle unquoted attributes (less common but possible)
  if (!ogImageMatch) {
    ogImageMatch = html.match(/<meta[^>]*property\s*=\s*og:image[^>]*content\s*=\s*([^\s>]+)[^>]*>/i)
  }
  
  // Pattern 7: Try extracting from the ogImageRelated tags we found earlier
  if (!ogImageMatch && ogImageRelated.length > 0) {
    for (const tag of ogImageRelated) {
      // Try to extract content attribute
      const contentMatch = tag.match(/content\s*=\s*["']([^"']+)["']/i) || tag.match(/content\s*=\s*[']([^']+)[']/i)
      if (contentMatch) {
        ogImageMatch = contentMatch as RegExpMatchArray
        break
      }
    }
  }
  
  let ogSiteNameMatch = html.match(/<meta\s+property=["']og:site_name["']\s+content=["']([^"']+)["']/i)
  if (!ogSiteNameMatch) {
    ogSiteNameMatch = html.match(/<meta\s+content=["']([^"']+)["']\s+property=["']og:site_name["']/i)
  }

  // Extract standard meta tags as fallback
  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i)
  const metaDescriptionMatch = html.match(/<meta\s+name=["']description["']\s+content=["']([^"']+)["']/i)

  // Use Open Graph title, fallback to <title> tag
  metadata.title = ogTitleMatch?.[1] || titleMatch?.[1]?.trim() || undefined

  // Use Open Graph description, fallback to meta description
  metadata.description = ogDescriptionMatch?.[1] || metaDescriptionMatch?.[1] || undefined

  // Use Open Graph image
  if (ogImageMatch?.[1]) {
    // Convert relative URLs to absolute
    let imageUrl = ogImageMatch[1]
    // Decode HTML entities more thoroughly
    imageUrl = imageUrl
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&#x27;/g, "'")
      .replace(/&#x2F;/g, '/')
      .replace(/&nbsp;/g, ' ')
      .trim()
    
    // Remove any remaining HTML entities
    imageUrl = imageUrl.replace(/&[#\w]+;/g, '')
    
    if (imageUrl && imageUrl.length > 0) {
      if (imageUrl.startsWith('http://') || imageUrl.startsWith('https://')) {
        metadata.image = imageUrl
      } else if (imageUrl.startsWith('//')) {
        metadata.image = `${parsedUrl.protocol}${imageUrl}`
      } else if (imageUrl.startsWith('/')) {
        metadata.image = `${parsedUrl.origin}${imageUrl}`
      } else {
        try {
          metadata.image = new URL(imageUrl, url).href
        } catch {
          // error-reporting: log-only — a URL that will not parse is handled by
          // the fallback below
          // If URL construction fails, try with origin
          metadata.image = `${parsedUrl.origin}/${imageUrl}`
        }
      }
    }
  }
  
  // Also try Twitter card image as fallback
  if (!metadata.image) {
    let twitterImageMatch = html.match(/<meta\s+name=["']twitter:image["']\s+content=["']([^"']+)["']/i)
    if (!twitterImageMatch) {
      twitterImageMatch = html.match(/<meta\s+content=["']([^"']+)["']\s+name=["']twitter:image["']/i)
    }
    if (twitterImageMatch?.[1]) {
      const imageUrl = twitterImageMatch[1]
      const decodedUrl = imageUrl
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
      
      if (decodedUrl.startsWith('http://') || decodedUrl.startsWith('https://')) {
        metadata.image = decodedUrl
      } else if (decodedUrl.startsWith('//')) {
        metadata.image = `${parsedUrl.protocol}${decodedUrl}`
      } else if (decodedUrl.startsWith('/')) {
        metadata.image = `${parsedUrl.origin}${decodedUrl}`
      } else {
        metadata.image = new URL(decodedUrl, url).href
      }
    }
  }

  // Try extracting from JSON-LD structured data (Facebook often uses this)
  if (!metadata.image) {
    const jsonLdMatches = html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)
    if (jsonLdMatches) {
      for (const jsonLd of jsonLdMatches) {
        try {
          const jsonContent = jsonLd.replace(/<script[^>]*>/, '').replace(/<\/script>/, '').trim()
          const parsed = JSON.parse(jsonContent)
          
          // Handle array or object
          const items = Array.isArray(parsed) ? parsed : [parsed]
          
          for (const item of items) {
            if (item['@type'] === 'WebPage' || item['@type'] === 'Article' || item['@type'] === 'BlogPosting') {
              if (item.image) {
                const imageValue = Array.isArray(item.image) ? item.image[0] : item.image
                const imageUrl = typeof imageValue === 'string' ? imageValue : imageValue?.url || imageValue?.['@id']
                if (imageUrl && typeof imageUrl === 'string') {
                  if (imageUrl.startsWith('http://') || imageUrl.startsWith('https://')) {
                    metadata.image = imageUrl
                    break
                  } else if (imageUrl.startsWith('//')) {
                    metadata.image = `${parsedUrl.protocol}${imageUrl}`
                    break
                  } else if (imageUrl.startsWith('/')) {
                    metadata.image = `${parsedUrl.origin}${imageUrl}`
                    break
                  }
                }
              }
            }
          }
        } catch {
          // error-reporting: log-only — the request body is client-supplied; a
          // malformed one is answered, not reported
          // Skip invalid JSON
          continue
        }
        if (metadata.image) break
      }
    }
  }

  // Use Open Graph site name
  metadata.siteName = ogSiteNameMatch?.[1] || parsedUrl.hostname.replace('www.', '')

  // Fallback: Try to find favicon or apple-touch-icon if no og:image found
  if (!metadata.image) {
    // Try apple-touch-icon (often high quality)
    const appleIconMatch = html.match(/<link[^>]*rel\s*=\s*["']apple-touch-icon["'][^>]*href\s*=\s*["']([^"']+)["'][^>]*>/i) ||
                         html.match(/<link[^>]*href\s*=\s*["']([^"']+)["'][^>]*rel\s*=\s*["']apple-touch-icon["'][^>]*>/i)
    
    if (appleIconMatch?.[1]) {
      const iconUrl = appleIconMatch[1]
      if (iconUrl.startsWith('http://') || iconUrl.startsWith('https://')) {
        metadata.image = iconUrl
      } else if (iconUrl.startsWith('//')) {
        metadata.image = `${parsedUrl.protocol}${iconUrl}`
      } else if (iconUrl.startsWith('/')) {
        metadata.image = `${parsedUrl.origin}${iconUrl}`
      } else {
        metadata.image = new URL(iconUrl, url).href
      }
    } else {
      // Try standard favicon
      const faviconMatch = html.match(/<link[^>]*rel\s*=\s*["'](?:shortcut\s+)?icon["'][^>]*href\s*=\s*["']([^"']+)["'][^>]*>/i) ||
                          html.match(/<link[^>]*href\s*=\s*["']([^"']+)["'][^>]*rel\s*=\s*["'](?:shortcut\s+)?icon["'][^>]*>/i)
      
      if (faviconMatch?.[1]) {
        const iconUrl = faviconMatch[1]
        if (iconUrl.startsWith('http://') || iconUrl.startsWith('https://')) {
          metadata.image = iconUrl
        } else if (iconUrl.startsWith('//')) {
          metadata.image = `${parsedUrl.protocol}${iconUrl}`
        } else if (iconUrl.startsWith('/')) {
          metadata.image = `${parsedUrl.origin}${iconUrl}`
        } else {
          metadata.image = new URL(iconUrl, url).href
        }
      } else {
        // Try default favicon location
        metadata.image = `${parsedUrl.origin}/favicon.ico`
      }
    }
  }

  console.log('Extracted metadata:', {
    title: metadata.title,
    description: metadata.description ? metadata.description.substring(0, 50) + '...' : undefined,
    image: metadata.image,
    siteName: metadata.siteName,
  })

  return NextResponse.json(metadata)
}

