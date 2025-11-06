import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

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
  try {
    const searchParams = request.nextUrl.searchParams
    const url = searchParams.get('url')

    if (!url) {
      return NextResponse.json(
        { error: 'URL parameter is required' },
        { status: 400 }
      )
    }

    // Validate URL
    let parsedUrl: URL
    try {
      parsedUrl = new URL(url)
    } catch {
      return NextResponse.json(
        { error: 'Invalid URL format' },
        { status: 400 }
      )
    }

    // Fetch the HTML content
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; AntworkBot/1.0; +https://antwork.io)',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      // Set a timeout
      signal: AbortSignal.timeout(10000), // 10 second timeout
    })

    if (!response.ok) {
      return NextResponse.json(
        { error: `Failed to fetch URL: ${response.statusText}` },
        { status: response.status }
      )
    }

    const html = await response.text()

    // Extract metadata from HTML
    const metadata: LinkMetadata = {
      url: url,
    }

    // Extract Open Graph tags
    const ogTitleMatch = html.match(/<meta\s+property=["']og:title["']\s+content=["']([^"']+)["']/i)
    const ogDescriptionMatch = html.match(/<meta\s+property=["']og:description["']\s+content=["']([^"']+)["']/i)
    const ogImageMatch = html.match(/<meta\s+property=["']og:image["']\s+content=["']([^"']+)["']/i)
    const ogSiteNameMatch = html.match(/<meta\s+property=["']og:site_name["']\s+content=["']([^"']+)["']/i)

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
      const imageUrl = ogImageMatch[1]
      if (imageUrl.startsWith('http://') || imageUrl.startsWith('https://')) {
        metadata.image = imageUrl
      } else if (imageUrl.startsWith('//')) {
        metadata.image = `${parsedUrl.protocol}${imageUrl}`
      } else if (imageUrl.startsWith('/')) {
        metadata.image = `${parsedUrl.origin}${imageUrl}`
      } else {
        metadata.image = new URL(imageUrl, url).href
      }
    }

    // Use Open Graph site name
    metadata.siteName = ogSiteNameMatch?.[1] || parsedUrl.hostname.replace('www.', '')

    return NextResponse.json(metadata)
  } catch (error) {
    console.error('Error fetching link metadata:', error)
    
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

