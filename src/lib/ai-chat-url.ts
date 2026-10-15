import type { McpClientId } from '@/lib/mcp-install'

/**
 * A link that opens the user's AI with `prompt` already in the chat, or null
 * when the client has no such link (VS Code, Codex, Gemini CLI, Windsurf,
 * OpenClaw), where the caller copies the prompt instead.
 *
 * - Claude (web and desktop share claude.ai): `/new?q=` prefills the composer.
 *   Claude shows a caution banner above a prefilled prompt.
 * - ChatGPT: `/?q=` opens a chat with the prompt.
 * - Claude Code: the `claude-cli://open?q=` deep link opens a session with it.
 * - Cursor: the prompt deep link opens it in the chat.
 */
export function aiChatUrl(clientId: McpClientId | 'other', prompt: string): string | null {
  const q = encodeURIComponent(prompt)
  switch (clientId) {
    case 'claude-desktop':
      return `https://claude.ai/new?q=${q}`
    case 'chatgpt':
      return `https://chatgpt.com/?q=${q}`
    case 'claude-code':
      return `claude-cli://open?q=${q}`
    case 'cursor':
      return `cursor://anysphere.cursor-deeplink/prompt?text=${q}`
    default:
      return null
  }
}
