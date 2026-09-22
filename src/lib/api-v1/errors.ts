import { NextResponse } from 'next/server';

/**
 * The single error envelope for `/api/v1/*`.
 *
 * Every failure is `{ error: { type, code, message } }` and nothing else. The
 * first-party routes under `/api/posts` answer with a flat `{ error: string }`
 * plus whatever extra keys the caller of the day needed — `failedAccounts`,
 * `tokenErrors`, `code`, `details` — which is fine for a surface whose only
 * clients ship in this repo, and unusable for one where they do not. A public
 * API gets one shape so an SDK can parse it once.
 *
 * `type` is the class a caller branches on; `code` is the specific thing that
 * went wrong and is the stable identifier. Copy in `message` is for a human
 * reading a log and may change.
 */

export type ApiErrorType =
  | 'authentication_error'
  | 'permission_error'
  | 'invalid_request_error'
  | 'rate_limit_error'
  | 'api_error';

export interface ApiErrorBody {
  error: {
    type: ApiErrorType;
    code: string;
    message: string;
    /** The offending field, when one can be named. */
    param?: string;
  };
}

export function apiError(
  status: number,
  type: ApiErrorType,
  code: string,
  message: string,
  param?: string,
): NextResponse<ApiErrorBody> {
  return NextResponse.json<ApiErrorBody>(
    { error: { type, code, message, ...(param ? { param } : {}) } },
    { status },
  );
}
