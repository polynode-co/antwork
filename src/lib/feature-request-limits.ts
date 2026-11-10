/** Field limits for the in-app feature request, shared by the modal and the route. */
export const FEATURE_REQUEST_LIMITS = {
  request: { min: 10, max: 5_000 },
  why: { max: 2_000 },
} as const
