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
