import { PERPLEXITY_PLUGIN_FILENAME, PERPLEXITY_PLUGIN_GITHUB_URL, perplexityPluginEnabled } from '@/lib/perplexity-plugin'
import { getPerplexityPluginZip } from '@/lib/perplexity-plugin-zip'

/**
 * `/downloads/antwork-perplexity-plugin.zip`: the Antwork plugin to upload in
 * Perplexity (Plugins, Add custom, Upload plugin or skill). Built in
 * polynode-co/antwork-skills and fetched per request from its release (see
 * `src/lib/perplexity-plugin.ts`), so no binary is committed here and the
 * download always matches that repo's `main`.
 */
export const dynamic = 'force-dynamic'

export async function GET(): Promise<Response> {
  // Off in prd until antwork-skills#36 ships (perplexity-plugin.ts).
  if (!perplexityPluginEnabled()) {
    return new Response('Not found\n', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })
  }
  const zip = await getPerplexityPluginZip()
  if (!zip) {
    return new Response(
      `The plugin download is unavailable right now. Import it in Perplexity from GitHub instead: ${PERPLEXITY_PLUGIN_GITHUB_URL}\n`,
      { status: 502, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } }
    )
  }
  return new Response(zip as BodyInit, {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${PERPLEXITY_PLUGIN_FILENAME}"`,
      'Content-Length': String(zip.byteLength),
      'Cache-Control': 'public, max-age=600',
    },
  })
}
