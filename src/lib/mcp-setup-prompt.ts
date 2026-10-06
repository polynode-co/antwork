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
export const ANTWORK_PLUGIN_MARKETPLACE = 'iker-gonzalez/antwork-skills'
export const ANTWORK_PLUGIN_ID = 'antwork-skills@antwork'

/**
 * The same skills packaged as one claude.ai upload. A rolling release asset in
 * antwork-skills, rebuilt from that repo's `main` by its `claude-ai-skill`
 * workflow, so this URL never changes. GitHub counts its downloads.
 */
export const ANTWORK_CLAUDE_AI_SKILL_URL =
  'https://github.com/iker-gonzalez/antwork-skills/releases/download/claude-ai-skill/antwork-claude-ai-skill.zip'

/**
 * The two reads the prompt asks for as proof of life. Both are free, neither
 * writes, and between them they prove the three separate things a connection
 * can fail at: the server answers, OAuth completed, and the account has a
 * workspace to act on.
 */
export const SETUP_VERIFY_TOOLS = ['whoami', 'list_workspaces'] as const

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
Once the tools load in this session, run \`${SETUP_VERIFY_TOOLS[0]}\` and \`${SETUP_VERIFY_TOOLS[1]}\`. Both are free reads. Check skill discovery too, if you installed the plugin.
Track installation, sign-in and verification separately. A registered server is not proof that this session can call its tools. Never claim verification before those two reads succeed. If a reload needs my action, give me the instruction rather than retrying unavailable tools.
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
- Keep tool names such as \`${SETUP_VERIFY_TOOLS[0]}\` and \`${SETUP_VERIFY_TOOLS[1]}\` in your checks, not in the final reply. Omit versions, paths, connection details, skill counts, other integrations and cleanup commands unless they explain the blocker or I ask. Do not add sections or a verification checklist.`

  const language = LANGUAGE_LINE[locale]
  return language ? `${body}\n\n${language}` : body
}

/**
 * The same job in four lines, for a surface that cannot hold the long one.
 *
 * The welcome email is the only caller so far. An email has no copy button and
 * no room, so this keeps the four instructions that decide whether the setup
 * lands — the URL and transport, OAuth instead of a key, the Claude Code
 * plugin, and verify-before-claiming — and drops the rest of the long prompt's
 * guard rails, which exist for an agent improvising rather than following.
 *
 * Lines rather than one string: the email renders them with `<br />` in HTML
 * and newlines in the plain-text part, and neither wants the other's joiner.
 */
export function shortSetupPromptLines(locale = 'en'): string[] {
  const lines = [
    'Set up Antwork in this agent.',
    `Add ${ANTWORK_MCP_URL} as a streamable HTTP MCP server named ${ANTWORK_MCP_NAME}, then sign me in with OAuth in my browser. There is no API key.`,
    `On Claude Code, install the plugin instead: /plugin marketplace add ${ANTWORK_PLUGIN_MARKETPLACE} then /plugin install ${ANTWORK_PLUGIN_ID}.`,
    `Reload, then run ${SETUP_VERIFY_TOOLS[0]} and ${SETUP_VERIFY_TOOLS[1]} to confirm it works. Do not create or publish anything during setup.`,
  ]
  const language = LANGUAGE_LINE[locale]
  return language ? [...lines, language] : lines
}
