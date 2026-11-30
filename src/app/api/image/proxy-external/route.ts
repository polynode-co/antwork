import { NextRequest, NextResponse } from 'next/server';
import { ssrfSafeFetch } from '@/lib/ssrf-safe-fetch';
import {
  SERVED_MEDIA_HEADERS,
  isUntypedContentType,
  servedMediaType,
  sniffRasterImage,
} from '@/lib/media/served-media';
import { limitByIp } from '@/lib/ip-rate-limit';

export const dynamic = 'force-dynamic';

const TRANSPARENT_PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

/**
 * A 1x1 transparent PNG: every refusal answers with it, so the `<img>` that
 * asked simply shows nothing.
 */
function transparentPixel(): NextResponse {
  return new NextResponse(new Uint8Array(TRANSPARENT_PIXEL), {
    status: 200,
    headers: {
      ...SERVED_MEDIA_HEADERS,
      'Content-Type': 'image/png',
      'Cache-Control': 'no-cache',
    },
  });
}

/**
 * Fetches one IP may make per minute. Each one is an outbound fetch of up to
 * 15 MB from a third party, so a script must not be able to drive it without
 * limit; a composer previewing link cards sends a few.
 */
const PER_IP = { count: 60, windowMs: 60 * 1000 };

/**
 * Proxy endpoint for external images (for link previews)
 * Fetches images from external URLs to avoid CORS and domain configuration issues
 * Usage: /api/image/proxy-external?url=https://example.com/image.jpg
 *
 * It answers only media (raster images, video, PDF, see served-media.ts):
 * anything else, an HTML page or an SVG among them, is the transparent pixel,
 * because whatever this route returns is served on our own origin (#3641).
 */
export async function GET(request: NextRequest) {
  const limited = limitByIp(request.headers, 'image-proxy-external', PER_IP, { headers: SERVED_MEDIA_HEADERS });
  if (limited) return limited;

  try {
    const { searchParams } = new URL(request.url);
    let imageUrl = searchParams.get('url');

    if (!imageUrl) return transparentPixel();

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
    } catch {
      // error-reporting: log-only — a URL that will not parse is answered with
      // the transparent pixel
      return transparentPixel();
    }

    // Only allow HTTPS URLs for security, but return transparent pixel instead of error
    if (url.protocol !== 'https:') return transparentPixel();

    // Fetch the image through the SSRF-safe wrapper (https-only, blocks
    // internal/metadata IPs, re-validates redirects, caps size at 15 MB).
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

    if (!response.ok) return transparentPixel();

    const imageBuffer = new Uint8Array(response.body);
    const declared = response.headers.get('content-type');
    // A CDN that labels nothing (or everything octet-stream) still serves
    // images; those are recognised by their first bytes.
    const contentType = isUntypedContentType(declared)
      ? sniffRasterImage(imageBuffer)
      : servedMediaType(declared);
    if (!contentType) {
      console.warn('[image-proxy-external] refused a non-media answer', declared);
      return transparentPixel();
    }

    return new NextResponse(imageBuffer, {
      status: 200,
      headers: {
        ...SERVED_MEDIA_HEADERS,
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=86400, s-maxage=86400', // Cache for 24 hours
        'Access-Control-Allow-Origin': '*',
      },
    });
  } catch (error) {
    // error-reporting: log-only — proxies arbitrary third-party URLs, which is
    // the documented log tier
    console.error('Error proxying external image:', error);
    return transparentPixel();
  }
}
