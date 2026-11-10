import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { receiveCanary } from '@/lib/routines/canary';

/**
 * POST /api/routines/canary: the receiver of the Autopilot canary's
 * `routine.due` webhook (`src/lib/routines/canary.ts`). Public by necessity,
 * since webhooks are delivered over the internet; the signature is the guard.
 */

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const body = await request.text();
    const result = await receiveCanary({
      body,
      headers: {
        id: request.headers.get('webhook-id'),
        timestamp: request.headers.get('webhook-timestamp'),
        signature: request.headers.get('webhook-signature'),
      },
    });
    return NextResponse.json(result, { status: result.status });
  } catch (error) {
    // `$exception`: the canary's own receiver broke, which would also read as
    // Autopilot failing; the code here is the thing to fix.
    return serverErrorResponse(error, 'api.routines.canary', { fingerprint: 'routines:canary' });
  }
}
