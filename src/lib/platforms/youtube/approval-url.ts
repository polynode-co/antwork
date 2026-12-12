/**
 * Antwork's YouTube approval page for these posts: each upload's summary and
 * one Approve (`youtube-approval/page.tsx`). The link only opens the page;
 * nothing is approved until the signed-in owner taps the button, since link
 * previews and prefetchers open links too.
 */
export function youtubeApprovalUrl(workspaceId: string, postIds: readonly string[], baseUrl?: string): string {
  const base = (baseUrl || process.env.APP_URL || 'https://antwork.io').replace(/\/+$/, '');
  return `${base}/workspace/${workspaceId}/youtube-approval?posts=${postIds.map(encodeURIComponent).join(',')}`;
}
