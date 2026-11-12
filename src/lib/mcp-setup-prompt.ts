import { ANTWORK_MCP_NAME, ANTWORK_MCP_URL } from './mcp-install'

/**
 * The setup prompt: one block of text the user pastes into ANY agent, which
 * then installs Antwork into itself.
 *
 * `MCP_CLIENTS` covers the eight clients we wrote steps for. This covers the
 * rest — and it covers them better than a URL and a shrug, because the agent
 * reading it already knows its own config format, its own reload command and
 * whether it supports plugins. We do not have to.
 *
 * Written AT an agent, not at a person: imperative, ordered, and explicit
 * about the two things an agent gets wrong unprompted on this task —
 * announcing success before a tool call has actually run in its session, and
 * "helpfully" demonstrating the connection by drafting a post. Antwork's tools
 * write to real social accounts, so a demo post is a published post.
 *
 * Kept in one module rather than in `messages/*.json` because it is a single
 * artefact with load-bearing literals (the server URL, the plugin id, the two
 * verify tools) that have to match the rest of the app, and a translator
 * editing a JSON string cannot see that. The locale only decides which
 * language the agent answers the user in — see `buildSetupPrompt`.
 */

/** The Claude Code plugin marketplace, as `/docs/skills` publishes it. */
export const ANTWORK_PLUGIN_MARKETPLACE = 'polynode-co/antwork-skills'
export const ANTWORK_PLUGIN_ID = 'antwork@antwork'

/**
 * The same skills packaged as one claude.ai upload. A rolling release asset in
 * antwork-skills, rebuilt from that repo's `main` by its `claude-ai-skill`
 * workflow, so this URL never changes. GitHub counts its downloads.
 */
export const ANTWORK_CLAUDE_AI_SKILL_URL =
  'https://github.com/polynode-co/antwork-skills/releases/download/claude-ai-skill/antwork-claude-ai-skill.zip'

/**
 * The read the prompt asks for as proof of life. It is free, writes nothing,
 * and proves the three separate things a connection can fail at: the server
 * answers, OAuth completed (it returns the signed-in account and plan), and
 * the account has a workspace to act on.
 */
export const SETUP_VERIFY_TOOLS = ['list_workspaces'] as const

/** Appended for `es`; the prompt body stays English because the docs, the tool
 *  names and the slash commands it quotes are. */
const LANGUAGE_LINE: Record<string, string> = {
  es: 'Háblame en español.',
}

export function buildSetupPrompt(locale = 'en'): string {
  const body = `Set up Antwork in this agent. Do what you can; guide me through anything that needs my input.

## 1. Check this agent

Identify this agent and its version. Ask only if you cannot tell.
Check whether Antwork is already connected — an MCP server named \`${ANTWORK_MCP_NAME}\`, or Antwork skills already loaded. Preserve my other integrations and do not add a duplicate.

## 2. Install the plugin first

On Claude Code, the official plugin is one step for both halves: it wires up the MCP server and loads the Antwork skills, which teach the correct tool order, the draft-then-publish two-step and the per-platform limits.

/plugin marketplace add ${ANTWORK_PLUGIN_MARKETPLACE}
/plugin install ${ANTWORK_PLUGIN_ID}

Other agents: there is no plugin. Go to step 3.
Check the installed client's own help before running commands.

## 3. Fall back to the MCP server alone

Add \`${ANTWORK_MCP_URL}\` as a streamable HTTP MCP server named \`${ANTWORK_MCP_NAME}\`.
Use this agent's native command or config file, looked up in its current documentation — do not guess a config schema. Reference: https://antwork.io/docs/mcp
The skills are Claude Code only. Do not hand-copy them into another agent; without them the tools still work, and https://antwork.io/docs/mcp has the workflow each one encodes.

## 4. Sign in

OAuth only. The MCP server issues no API keys, so there is no key to paste and nothing belongs in chat, in a repository or in an environment variable.
Start the flow and let me approve it in my browser. The consent screen signs me into my Antwork account.
I need a free Antwork account first — https://antwork.io/login. MCP access is not gated on a paid plan.

## 5. Reload and verify

Use this agent's native reload flow, checking its installed version, help or official documentation. Prefer automatic discovery or an in-place reload; restart only if it is required to load the new tools.
Once the tools load in this session, run \`${SETUP_VERIFY_TOOLS[0]}\`. It is a free read. Check skill discovery too, if you installed the plugin.
Track installation, sign-in and verification separately. A registered server is not proof that this session can call its tools. Never claim verification before that read succeeds. If a reload needs my action, give me the instruction rather than retrying unavailable tools.
Do not create, schedule or publish anything during setup. Antwork's write tools reach real social accounts, so there is no harmless demo post.

## 6. Finish with a short handoff

Keep progress updates brief. The final reply must be 140 words or fewer and follow this template:

**Status**
[Briefly say what succeeded or what blocked setup.]

**Next**
1. [Give the native reload command or UI action for this agent, only if needed.] Then say "Check that Antwork is connected." Approve sign-in if prompted.
2. Try one of these:
   - [Setup invocation] **(recommended)** — connect a social account and set your timezone and posting times.
   - [Ideas invocation] — post ideas grounded in what already performed on your accounts.
   - [Post invocation] — draft a post in your own voice, then schedule it.
   - [Audit invocation] — score your current social presence and say what to fix.

Want to know what was set up? Just ask.

Adapt the template to the actual result:
- If installation failed, name the blocker and replace the reload line with the fix. If fully verified, say it is ready and omit the reload. Do not claim sign-in failed or is required merely because tools need reloading.
- Recommend this agent's idiomatic way to invoke each installed skill: its native command, mention, picker or plain request. With the plugin these are \`/antwork setup\`, \`/antwork ideas\`, \`/antwork post <idea>\` and \`/antwork audit\`; do not assume that syntax works in an agent without it — there, give the equivalent plain-language request against the connected tools. Recommend workflows; do not run them during setup.
- Keep tool names such as \`${SETUP_VERIFY_TOOLS[0]}\` in your checks, not in the final reply. Omit versions, paths, connection details, skill counts, other integrations and cleanup commands unless they explain the blocker or I ask. Do not add sections or a verification checklist.`

  const language = LANGUAGE_LINE[locale]
  return language ? `${body}\n\n${language}` : body
}


/**
 * The one line the landing hero and `/setup` offer to copy. It sends the agent
 * to `/setup`, which shows `buildSetupPrompt` in full, so the line never has to
 * change when the steps do. Agents that prefer plain text get the same
 * instructions at `/setup.md`.
 */
export const SETUP_PAGE_PROMPT: Record<'en' | 'es', string> = {
  en: 'Read antwork.io/setup and set up Antwork for me.',
  es: 'Lee antwork.io/setup y configura Antwork por mí.',
}

export function setupPagePrompt(locale = 'en'): string {
  return locale === 'es' ? SETUP_PAGE_PROMPT.es : SETUP_PAGE_PROMPT.en
}

/** `/setup.md`: the instructions as plain Markdown for agents that fetch it. */
export function buildSetupMarkdown(locale = 'en'): string {
  return `# Antwork setup instructions for AI agents

The user asked you to set up Antwork (https://antwork.io), a social media scheduler that their AI drives over MCP. Follow these steps in order. The same instructions are shown to the user at https://antwork.io/setup.

${buildSetupPrompt(locale)}
`
}
