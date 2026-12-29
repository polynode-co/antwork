import { getAdminDb } from '@/lib/firebase-admin';

/** The `?error=` codes the data deletion request page explains. */
type VerificationProblem = 'missing_token' | 'invalid_token' | 'already_verified' | 'token_expired';

/**
 * What the token in a verification email stands for, or why it cannot be used.
 * Only reads: the confirmation page and the POST behind its button both ask.
 */
export async function readDeletionVerification(
  token: string | null | undefined,
): Promise<{ token: string; email: string; userId: string | null } | { problem: VerificationProblem }> {
  if (!token) return { problem: 'missing_token' };
  // Anything else is a probe, and a `/` would make Firestore throw.
  if (!/^[\w-]+$/.test(token)) return { problem: 'invalid_token' };
  const data = (await getAdminDb().collection('dataDeletionVerifications').doc(token).get()).data();
  if (!data) return { problem: 'invalid_token' };
  if (data.verified) return { problem: 'already_verified' };
  const expiresAt: Date | undefined = data.expiresAt?.toDate();
  if (expiresAt && expiresAt < new Date()) return { problem: 'token_expired' };
  return { token, email: data.email, userId: data.userId ?? null };
}
