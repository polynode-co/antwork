import { trackEvent } from '@/lib/analytics'
import { EVENTS } from '@/lib/events'
import type { InstallMethod, McpClientMeta } from '@/lib/mcp-install'

/** Where in the signed-in app the install steps were showing. */
export type InstallSurface = 'app_onboarding' | 'app_install_panel'

/**
 * Counts an install handoff from the signed-in app. `ai_connect_attempted`
 * says which way in was taken by its `method`: for Claude, `deeplink` is the
 * main button to the plugin page (`appListing`) and `deeplink-copy` the
 * connector form under it. The main button also sends
 * `official_listing_clicked`, as the public pages' listing buttons do.
 */
export function recordInstallAttempt(
  client: McpClientMeta,
  method: InstallMethod['kind'],
  surface: InstallSurface
): void {
  if (client.appListing && method === 'deeplink') {
    trackEvent(EVENTS.OFFICIAL_LISTING_CLICKED, { client: client.id, location: surface })
  }
  trackEvent(EVENTS.AI_CONNECT_ATTEMPTED, { client_id: client.id, method, surface })
}
