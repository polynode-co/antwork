import { NextRequest, NextResponse } from 'next/server';
import { validateWebsiteFormat, normalizeWebsiteUrl } from '@/lib/website-validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Validates if a website domain exists and is reachable
 * Uses HEAD request with timeout for efficiency
 */
export async function POST(request: NextRequest) {
  try {
    const { website } = await request.json();

    if (!website || typeof website !== 'string') {
      return NextResponse.json(
        { valid: false, error: 'Website URL is required' },
        { status: 400 }
      );
    }

    // First, validate format
    const formatError = validateWebsiteFormat(website);
    if (formatError) {
      return NextResponse.json({
        valid: false,
        error: formatError,
        errorType: 'format'
      });
    }

    // Normalize the URL
    const normalizedUrl = normalizeWebsiteUrl(website);
    const fullUrl = `https://${normalizedUrl}`;

    // Try to reach the website with a HEAD request
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000); // 5 second timeout

    try {
      const response = await fetch(fullUrl, {
        method: 'HEAD',
        signal: controller.signal,
        redirect: 'follow',
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; AntworkBot/1.0; +https://antwork.io)',
        },
      });

      clearTimeout(timeoutId);

      console.log(`[validate-website] ${normalizedUrl} responded with HTTP ${response.status}`);

      // Accept any response that indicates the server exists
      // Even 403/404 means the domain is valid and has a server
      if (response.ok || response.status < 500) {
        return NextResponse.json({
          valid: true,
          normalizedUrl,
          statusCode: response.status
        });
      }

      // Server error - domain exists but having issues
      return NextResponse.json({
        valid: true, // Domain exists, just having server issues
        normalizedUrl,
        warning: 'serverError',
        statusCode: response.status
      });

    } catch (fetchError) {
      clearTimeout(timeoutId);

      // Check if it's a timeout or abort
      if (fetchError instanceof Error) {
        if (fetchError.name === 'AbortError') {
          // Timeout - could be slow server, still might be valid
          return NextResponse.json({
            valid: false,
            error: 'timeout',
            errorType: 'reachability'
          });
        }

        // DNS resolution failure or connection refused
        const errorMessage = fetchError.message.toLowerCase();
        const errorCause = (fetchError as Error & { cause?: { code?: string } }).cause;

        if (errorMessage.includes('enotfound') ||
            errorMessage.includes('getaddrinfo') ||
            (errorCause && errorCause.code === 'ENOTFOUND')) {
          return NextResponse.json({
            valid: false,
            error: 'domainNotFound',
            errorType: 'dns'
          });
        }

        // SSL/TLS errors - domain exists but HTTPS isn't configured
        if (errorMessage.includes('ssl') ||
            errorMessage.includes('certificate') ||
            errorMessage.includes('cert')) {
          // Try HTTP as fallback
          try {
            const httpResponse = await fetch(`http://${normalizedUrl}`, {
              method: 'HEAD',
              signal: AbortSignal.timeout(3000),
              redirect: 'follow',
              headers: {
                'User-Agent': 'Mozilla/5.0 (compatible; AntworkBot/1.0; +https://antwork.io)',
              },
            });

            if (httpResponse.ok || httpResponse.status < 500) {
              return NextResponse.json({
                valid: true,
                normalizedUrl,
                warning: 'httpOnly',
                statusCode: httpResponse.status
              });
            }
          } catch {
            // HTTP also failed
          }

          return NextResponse.json({
            valid: false,
            error: 'sslError',
            errorType: 'ssl'
          });
        }

        // Connection refused - server not running
        if (errorMessage.includes('econnrefused')) {
          return NextResponse.json({
            valid: false,
            error: 'connectionRefused',
            errorType: 'reachability'
          });
        }
      }

      // Generic network error
      return NextResponse.json({
        valid: false,
        error: 'networkError',
        errorType: 'network'
      });
    }

  } catch (error) {
    console.error('[validate-website] Error:', error);
    return NextResponse.json(
      { valid: false, error: 'serverError', errorType: 'internal' },
      { status: 500 }
    );
  }
}
