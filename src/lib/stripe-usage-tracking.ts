/**
 * Stripe Usage Tracking Service (deprecated — AI engine disabled)
 *
 * These functions are kept as stubs for backward compatibility.
 * AI credit metering has been removed.
 */

/* eslint-disable @typescript-eslint/no-unused-vars */

export async function hasExceededMonthlyAllocation(_userId: string, _creditsUsed: number): Promise<boolean> {
  return false;
}

export async function getOverageCredits(_userId: string, _creditsToUse: number): Promise<number> {
  return 0;
}

export async function recordUsageToStripe(_userId: string, _creditsUsed: number): Promise<void> {
  // no-op
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function recordAICreditUsage(_userId: string, _credits: number, _metadata?: any): Promise<void> {
  // no-op — AI credit tracking disabled
}
