/**
 * Shared auth mock for API-route integration tests.
 *
 * Routes under `src/app/api/stripe/*` now gate on `verifyAuthOrRespond`
 * from `@/lib/api-auth`, which returns an `AuthResult`
 * (`{ userId, decodedToken }`) on success or a `NextResponse` (401/403) on
 * failure. The integration tests don't send a real Firebase token, so without
 * a mock every request short-circuits to 401.
 *
 * Usage — register the module mock at the top of a test file (jest hoists it):
 *
 *   jest.mock('@/lib/api-auth', () => require('../utils/auth-mock').apiAuthMockFactory());
 *
 * The factory preserves the rest of the real module (`verifyAuth`,
 * `verifySubscriptionAccess`, …) and only overrides `verifyAuthOrRespond`.
 */

/** The verified user every mocked request resolves to. */
export const MOCK_AUTH_RESULT = {
  userId: 'test_user_123',
  decodedToken: {
    uid: 'test_user_123',
    email_verified: true,
    firebase: { sign_in_provider: 'password' },
  },
};

/**
 * Build the mock module object for `@/lib/api-auth`.
 * Kept as a function so it can be called lazily from inside a hoisted
 * `jest.mock(..., () => require(...).apiAuthMockFactory())` factory.
 */
export function apiAuthMockFactory() {
  const actual = jest.requireActual('@/lib/api-auth');
  return {
    ...actual,
    verifyAuthOrRespond: jest.fn().mockResolvedValue(MOCK_AUTH_RESULT),
  };
}
