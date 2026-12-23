/**
 * Antwork's published listings in the AI clients' own directories, in one
 * place. The `/automate` pages of a client listed here send the reader to the
 * listing, whose own button adds Antwork, in place of setup steps to follow
 * by hand.
 *
 * A listing belongs here only while its public URL opens signed out. Checked
 * 2026-12-23: both below open; Cursor's marketplace, Perplexity's plugin
 * directory and ClawHub have no Antwork page, so those clients keep their
 * own steps.
 *
 * This module imports nothing, so `mcp-install.ts` and client components can
 * both read it.
 */

/**
 * The Antwork plugin in Claude's directory: the connector plus the workflow
 * skills, added with the listing's "Add to Claude" button. It is the plugin
 * that is listed; there is no listing for the connector on its own.
 */
export const CLAUDE_PLUGIN_LISTING_URL = 'https://claude.com/marketplace/plugins/antwork'

/**
 * Antwork's official app in ChatGPT's app directory. Its Connect button
 * replaces the Developer-mode "Create app" form, so there is no URL to paste
 * and no prerequisite.
 */
export const CHATGPT_APP_LISTING_URL = 'https://chatgpt.com/plugins/plugin_asdk_app_6ac36cf55bac8191817aa3d3d7cf7b80'

/**
 * Listing per client id (`McpClientId`). OpenAI dots use the plugins enabled
 * in ChatGPT, so they share ChatGPT's listing.
 */
export const OFFICIAL_LISTING_URLS: Readonly<Record<string, string>> = {
  'claude-desktop': CLAUDE_PLUGIN_LISTING_URL,
  chatgpt: CHATGPT_APP_LISTING_URL,
  'openai-dots': CHATGPT_APP_LISTING_URL,
}

/** The client's official listing, or null when it has none. */
export function officialListingUrl(client: string): string | null {
  return OFFICIAL_LISTING_URLS[client] ?? null
}
