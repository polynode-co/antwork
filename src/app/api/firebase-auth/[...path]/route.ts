import { getConfig } from '@/lib/config';
import { serveFirebaseAuthHelper } from '@/lib/firebase-auth-helper';

/**
 * `/__/auth/*`, by the rewrite in next.config.mjs: Firebase Auth's popup
 * handler and helper iframe. See `firebase-auth-helper.ts`.
 */
export async function GET(request: Request, { params }: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const { path } = await params;
  return serveFirebaseAuthHelper(request, path, { projectId: getConfig().projectId });
}
