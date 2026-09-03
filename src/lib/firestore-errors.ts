/**
 * A Firestore rules refusal, as opposed to a network or client fault.
 *
 * Firestore reports these as `permission-denied` on a FirebaseError; the SDK
 * does not export a type guard, and the message alone ("Missing or insufficient
 * permissions.") is not something to match on.
 *
 * Shared, because two callers now need the same judgement for opposite reasons:
 * `auth-context` uses it to recover from the signup create-race, and the
 * account-count hooks use it to tell a rules refusal that follows a sign-out —
 * routine, and not a defect — from one that does not.
 */
export function isPermissionDenied(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 'permission-denied'
  );
}
