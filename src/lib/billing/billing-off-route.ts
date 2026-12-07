import { NextResponse } from 'next/server';
import { isBillingOff } from './billing-off';

/**
 * A 404 for a billing route while billing is off (`billing-off.ts`), or null
 * to serve it. The first line of every route under `/api/stripe` and
 * `/api/billing` (`billing-off.test.ts`): with no billing there is nothing
 * for them to do, and answering as if they did not exist says so.
 */
export function billingOffNotFound(): NextResponse | null {
  return isBillingOff() ? NextResponse.json({ error: 'Not found' }, { status: 404 }) : null;
}
