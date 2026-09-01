import crypto from 'crypto';
import type { NextRequest } from 'next/server';

/**
 * Shared `ADMIN_API_TOKEN` check for operator-only routes.
 *
 * Extracted so the testimonial admin routes enforce byte-for-byte what the
 * data-deletion processor already enforced. Fails closed when the token is not
 * configured: an unset secret disables the endpoint rather than opening it.
 */
export function verifyAdminToken(request: NextRequest): boolean {
  const adminToken = process.env.ADMIN_API_TOKEN;
  if (!adminToken) {
    console.error('⚠️ ADMIN_API_TOKEN not configured! Endpoint is disabled.');
    return false;
  }

  const headerToken = request.headers.get('x-admin-token');
  const authHeader = request.headers.get('authorization');
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null;
  const providedToken = headerToken || bearerToken;
  if (!providedToken) return false;

  // Length is checked first because timingSafeEqual throws on a length
  // mismatch. It leaks only the length of the secret, not its bytes.
  if (providedToken.length !== adminToken.length) return false;
  return crypto.timingSafeEqual(Buffer.from(providedToken), Buffer.from(adminToken));
}
