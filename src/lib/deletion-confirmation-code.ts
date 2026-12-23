import crypto from 'crypto';

/**
 * Mint the confirmation code for a data-deletion request.
 *
 * This code is the Firestore document ID for the request AND an unauthenticated
 * bearer token: `/data-deletion-status?id=<code>` looks the request up and
 * renders its email and status with no further auth. The identifier and
 * timestamp segments are guessable, so the random suffix is the only thing
 * protecting the record — it must come from a CSPRNG.
 *
 * Do not swap `crypto.randomBytes` for `Math.random()`. An earlier copy of this
 * helper in the delete-account route did exactly that, giving ~31 bits from a
 * non-cryptographic PRNG.
 */
export function generateDeletionConfirmationCode(identifier: string): string {
  const timestamp = Date.now();
  const random = crypto.randomBytes(8).toString('hex');
  return `user_${identifier}_${timestamp}_${random}`;
}

/**
 * The code for a request Meta's callback made: letters and digits only, which
 * is the form Meta documents. The random part is what protects the record, as above.
 */
export function generateMetaConfirmationCode(): string {
  return `meta${Date.now()}${crypto.randomBytes(8).toString('hex')}`;
}

/**
 * Whether `code` could name a stored deletion request at all.
 *
 * `/data-deletion-status?id=` is public, so scanners fill it with XSS payloads
 * (`<img/src=…>`, `http://…`). Any value with a `/` is read by Firestore as a
 * multi-segment path and `doc()` throws, which the page used to report as an
 * `$exception` (a web scanner sends plenty). A code we minted never
 * contains one, and Firestore could not have stored such an id, so these are
 * not-found, not errors. The checks mirror Firestore's document-id rules.
 */
export function isPossibleDeletionConfirmationCode(code: string): boolean {
  if (!code || code.includes('/')) return false;
  if (code === '.' || code === '..') return false;
  if (/^__.*__$/.test(code)) return false;
  return Buffer.byteLength(code, 'utf8') <= 1500;
}
