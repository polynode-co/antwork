import { readFileSync } from 'fs'
import { join } from 'path'
import { ANTWORK_MCP_NAME, ANTWORK_MCP_URL } from '@/lib/mcp-install'
import {
  ANTWORK_PLUGIN_ID,
  ANTWORK_PLUGIN_MARKETPLACE,
  SETUP_VERIFY_TOOLS,
  buildSetupPrompt,
  shortSetupPromptLines,
} from '@/lib/mcp-setup-prompt'
import { welcomeEn, welcomeEs } from '@/lib/emails/lifecycle/welcome'

const SKILLS_PAGE = readFileSync(
  join(process.cwd(), 'src/app/[locale]/(public)/docs/skills/page.tsx'),
  'utf8'
)

describe('the setup prompt', () => {
  const prompt = buildSetupPrompt('en')

  it('hands the agent the same server the rest of the app installs', () => {
    expect(prompt).toContain(ANTWORK_MCP_URL)
    expect(prompt).toContain(`named \`${ANTWORK_MCP_NAME}\``)
  })

  // The prompt tells an agent to run these two commands. `/docs/skills` is
  // where a human reads them. They are two hand-typed copies of one fact, so
  // the moment the marketplace or the plugin id changes, one of them is a
  // command that fails in someone's terminal.
  it('quotes the plugin install the docs publish', () => {
    expect(prompt).toContain(`/plugin marketplace add ${ANTWORK_PLUGIN_MARKETPLACE}`)
    expect(prompt).toContain(`/plugin install ${ANTWORK_PLUGIN_ID}`)
    expect(SKILLS_PAGE).toContain(`/plugin marketplace add ${ANTWORK_PLUGIN_MARKETPLACE}`)
    expect(SKILLS_PAGE).toContain(`/plugin install ${ANTWORK_PLUGIN_ID}`)
  })

  it('verifies with reads only', () => {
    for (const tool of SETUP_VERIFY_TOOLS) {
      expect(prompt).toContain(tool)
    }
  })

  /**
   * The one property this prompt cannot lose. Antwork's write tools reach real
   * social accounts, so an agent that "demonstrates" the connection has posted
   * to a stranger's LinkedIn. Naming a write tool here is how that starts —
   * a model reads `publish_post` in its own setup instructions as permission.
   */
  it('never names a write tool', () => {
    for (const tool of ['create_post', 'schedule_post', 'publish_post', 'create_campaign']) {
      expect(prompt).not.toContain(tool)
    }
    expect(prompt).toContain('Do not create, schedule or publish anything during setup')
  })

  it('does not send the user looking for an API key', () => {
    expect(prompt).toContain('OAuth only')
    expect(prompt).toMatch(/issues no API keys/)
  })

  it('asks a Spanish reader\'s agent to answer in Spanish', () => {
    const es = buildSetupPrompt('es')
    expect(es.startsWith(prompt)).toBe(true)
    expect(es.trimEnd().endsWith('Háblame en español.')).toBe(true)
  })

  it('leaves an unknown locale alone', () => {
    expect(buildSetupPrompt('fr')).toBe(prompt)
  })

  describe('the short form, for the welcome email', () => {
    const lines = shortSetupPromptLines('en')

    it('keeps the instructions that decide whether setup lands', () => {
      const joined = lines.join(' ')
      expect(joined).toContain(ANTWORK_MCP_URL)
      expect(joined).toContain('OAuth')
      expect(joined).toContain(ANTWORK_PLUGIN_MARKETPLACE)
      for (const tool of SETUP_VERIFY_TOOLS) expect(joined).toContain(tool)
      expect(joined).toContain('Do not create or publish anything during setup')
    })

    /**
     * `ANTWORK_MCP_URL` reads `NEXT_PUBLIC_MCP_URL`, which nothing sets today —
     * so it is the production URL everywhere, including in the email artifact
     * generated from a developer's machine. If that ever stops being true, a
     * welcome email ships a dev server URL to every new signup, and the render
     * is offline so nothing else would notice.
     */
    it('is pinned to the production server', () => {
      expect(lines.join(' ')).toContain('https://api.antwork.io/mcp')
    })

    it('reaches the welcome email in both locales', () => {
      for (const line of lines) expect(welcomeEn.text).toContain(line)
      for (const line of shortSetupPromptLines('es')) {
        expect(welcomeEs.text).toContain(line)
      }
    })

    it('is shown only to a signup that has not connected an AI', () => {
      // Inside the `{% unless mcp %}` block — an MCP-first user already did this.
      const [, afterUnless] = welcomeEn.html.split(
        "{% unless person.properties.signup_surface == 'mcp' %}"
      )
      const block = afterUnless.split('{% endunless %}')[0]
      expect(block).toContain(lines[0])
    })
  })
})
