import { NextRequest, NextResponse } from 'next/server';
import { ssrfSafeFetch } from '@/lib/ssrf-safe-fetch';

export const dynamic = 'force-dynamic';

/**
 * Proxy endpoint for external images (for link previews)
 * Fetches images from external URLs to avoid CORS and domain configuration issues
 * Usage: /api/image/proxy-external?url=https://example.com/image.jpg
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    let imageUrl = searchParams.get('url');

    console.log('Proxy external image request:', imageUrl);

    if (!imageUrl) {
      console.error('No image URL provided');
      // Return transparent pixel instead of error
      const transparentPixel = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        'base64'
      );
      return new NextResponse(transparentPixel, {
        status: 200,
        headers: {
          'Content-Type': 'image/png',
          'Cache-Control': 'no-cache',
        },
      });
    }

    // Decode URL if it's encoded
    try {
      imageUrl = decodeURIComponent(imageUrl);
    } catch {
      // error-reporting: log-only — a URL that will not parse is handled by the
      // fallback below
      // If decoding fails, use original
    }

    // Validate URL
    let url: URL;
    try {
      url = new URL(imageUrl);
    } catch (error) {
      // error-reporting: log-only — a URL that will not parse is handled by the
      // fallback below
      console.error('Invalid URL format:', imageUrl, error);
      // Return transparent pixel instead of error
      const transparentPixel = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        'base64'
      );
      return new NextResponse(transparentPixel, {
        status: 200,
        headers: {
          'Content-Type': 'image/png',
          'Cache-Control': 'no-cache',
        },
      });
    }

    // Only allow HTTPS URLs for security, but return transparent pixel instead of error
    if (url.protocol !== 'https:') {
      console.warn('Non-HTTPS URL rejected:', imageUrl);
      // Return transparent pixel instead of error
      const transparentPixel = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        'base64'
      );
      return new NextResponse(transparentPixel, {
        status: 200,
        headers: {
          'Content-Type': 'image/png',
          'Cache-Control': 'no-cache',
        },
      });
    }

    // Fetch the image through the SSRF-safe wrapper (https-only, blocks
    // internal/metadata IPs, re-validates redirects, caps size at 15 MB).
    console.log('Fetching image from:', imageUrl);
    const response = await ssrfSafeFetch(imageUrl, {
      allowedProtocols: ['https:'],
      maxBytes: 15 * 1024 * 1024,
      timeoutMs: 10000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; AntworkBot/1.0; +https://antwork.io)',
        'Accept': 'image/*',
        'Referer': url.origin,
      },
    });

    console.log('Image fetch response status:', response.status);

    if (!response.ok) {
      console.error('Failed to fetch image:', response.status);
      // Return a 1x1 transparent pixel instead of JSON error so img tag can handle it
      const transparentPixel = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        'base64'
      );
      return new NextResponse(transparentPixel, {
        status: 200,
        headers: {
          'Content-Type': 'image/png',
          'Cache-Control': 'no-cache',
        },
      });
    }

    // Get the image data
    const imageBuffer = new Uint8Array(response.body);
    const contentType = response.headers.get('content-type') || 'image/jpeg';
    console.log('Image fetched successfully, content-type:', contentType, 'size:', imageBuffer.byteLength);

    // Return the image with appropriate headers
    return new NextResponse(imageBuffer, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=86400, s-maxage=86400', // Cache for 24 hours
        'Access-Control-Allow-Origin': '*',
      },
    });
  } catch (error) {
    // error-reporting: log-only — proxies arbitrary third-party URLs, which is
    // the documented log tier
    console.error('Error proxying external image:', error);

    // Return a 1x1 transparent pixel instead of JSON error so img tag can handle it
    const transparentPixel = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64'
    );
    
    return new NextResponse(transparentPixel, {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'no-cache',
      },
    });
  }
}

