/**
 * Instagram's AI info label: `platformMetadata[accountId].aiGenerated`, the
 * `aiGenerated` setting in `postSettings` (composer, MCP and API), off unless
 * set to `true`.
 *
 * What Meta takes (IG User Media reference, Instagram Platform changelog):
 * `is_ai_generated=true` on `POST /{ig_user_id}/media`, on both sign-ins
 * (graph.facebook.com and graph.instagram.com). A carousel takes it on the
 * carousel container only, never on its children. Off, the parameter is left
 * out, so the request is what it was before the setting existed.
 */
export function aiGeneratedFor(platformMetadata: unknown, accountId: string | null | undefined): boolean {
  if (!accountId || !platformMetadata || typeof platformMetadata !== 'object') return false;
  const entry = (platformMetadata as Record<string, unknown>)[accountId];
  if (!entry || typeof entry !== 'object') return false;
  return (entry as { aiGenerated?: unknown }).aiGenerated === true;
}
