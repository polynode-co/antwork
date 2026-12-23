/** The route that answers Meta's data deletion callback. */
export const META_DELETION_CALLBACK_ROUTE = '/api/socials/meta/data-deletion';

const PAGE_PATHS = new Set(['/data-deletion-request', '/es/data-deletion-request', '/en/data-deletion-request']);

/**
 * Whether a request is Meta's callback: a POST to the public data-deletion
 * page, in either locale. The page's own form posts to `/api/…`, so nothing
 * else sends a POST here.
 */
export function isMetaDeletionCallback(method: string, pathname: string): boolean {
  if (method !== 'POST') return false;
  return PAGE_PATHS.has(pathname.replace(/\/+$/, '') || '/');
}
