/**
 * The Antwork plugin for Perplexity: the skills plus a connector entry that
 * Perplexity accepts (`"type": "http"`, no fixed headers; it silently skips a
 * server with either missing). It is generated in the public
 * polynode-co/antwork-skills repo by `perplexity/build.sh` from the same
 * `skills/` the Claude Code plugin, the claude.ai ZIP and skills-over-MCP
 * (`agent-service/app/mcp/skills.py`) serve, and that repo's workflow fails a
 * PR that leaves the folder stale. Nothing is copied into this repo.
 *
 * Two ways in, both from that one folder:
 * - the upload ZIP, which the same workflow publishes on every change to its
 *   `main` as the `perplexity-plugin` release asset, served here at
 *   PERPLEXITY_PLUGIN_DOWNLOAD_PATH (`perplexity-plugin-zip.ts`) so the page
 *   links to antwork.io;
 * - Perplexity's Import plugin from GitHub, which takes the folder's URL.
 */

export const PERPLEXITY_PLUGIN_DOWNLOAD_PATH = '/downloads/antwork-perplexity-plugin.zip'

export const PERPLEXITY_PLUGIN_FILENAME = 'antwork-perplexity-plugin.zip'

/** The plugin folder, for Import plugin from GitHub. */
export const PERPLEXITY_PLUGIN_GITHUB_URL = 'https://github.com/polynode-co/antwork-skills/tree/main/perplexity/antwork'

/** The ZIP the antwork-skills workflow publishes. Never renamed there. */
export const PERPLEXITY_PLUGIN_RELEASE_URL =
  'https://github.com/polynode-co/antwork-skills/releases/download/perplexity-plugin/antwork-perplexity-plugin.zip'
