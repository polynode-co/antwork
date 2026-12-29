import { connectedAiNoAccount } from '@/lib/emails/lifecycle/connected-ai-no-account'

/**
 * A reader of this email may have connected an AI that never called an Antwork
 * tool (#3225), so the email branches on `mcp_last_tool_at`: unset gets the
 * first message for the chat, set keeps the connect-first copy.
 */
const parts = [connectedAiNoAccount.subject, connectedAiNoAccount.preheader, connectedAiNoAccount.html, connectedAiNoAccount.text]
const bodies = [connectedAiNoAccount.html, connectedAiNoAccount.text]

const PROMPT_EN = 'Use Antwork to give me the links that connect my social accounts.'
const PROMPT_ES = 'Usa Antwork para darme los enlaces que conectan mis redes sociales.'

describe('connected-ai-no-account email', () => {
  it('branches every part on whether the AI has ever called a tool', () => {
    for (const part of parts) {
      expect(part).toContain('{% if person.properties.mcp_last_tool_at %}')
    }
  })

  it('keeps the connect-first copy for a reader whose AI has used Antwork', () => {
    const asked = (part: string, copy: string) =>
      expect(part).toContain(`{% if person.properties.mcp_last_tool_at %}${copy}{% else %}`)
    asked(connectedAiNoAccount.subject, 'Connect the account you post on. It takes a minute, even from your phone.')
    asked(connectedAiNoAccount.subject, 'Conecta la cuenta en la que publicas. Es un minuto, también desde el móvil.')
    asked(connectedAiNoAccount.preheader, 'Tap a platform below and sign in. Your AI can then draft for it in your voice.')
    asked(connectedAiNoAccount.preheader, 'Toca una red e inicia sesión. Tu IA podrá escribir borradores con tu voz.')
    for (const body of bodies) {
      expect(body).toContain('Connect the account you post on most')
      expect(body).toContain('Conecta la cuenta en la que más publicas')
    }
  })

  it('tells a reader whose AI was never asked to send it one message', () => {
    const neverAsked = (part: string, copy: string) => expect(part).toContain(`{% else %}${copy}{% endif %}`)
    neverAsked(connectedAiNoAccount.subject, 'Your first post is one message away')
    neverAsked(connectedAiNoAccount.subject, 'Tu primer post está a un mensaje')
    neverAsked(
      connectedAiNoAccount.preheader,
      "One message to {{ person.properties.mcp_client_name | default: 'your AI' }} gets you the link to connect the account you post on. Then it can draft your first post."
    )
    neverAsked(
      connectedAiNoAccount.preheader,
      "Un mensaje a {{ person.properties.mcp_client_name | default: 'tu IA' }} y tienes el enlace para conectar la cuenta en la que publicas. Después puede escribir el borrador de tu primer post."
    )
    for (const body of bodies) {
      expect(body).toContain(PROMPT_EN)
      expect(body).toContain(PROMPT_ES)
      expect(body).toContain('it has not been asked anything yet')
      expect(body).toContain('aún no le has pedido nada')
    }
  })

  it('opens Claude and ChatGPT with the message already in a new chat', () => {
    const claudeEn = `https://claude.ai/new?q=${encodeURIComponent(PROMPT_EN)}`
    const chatgptEs = `https://chatgpt.com/?q=${encodeURIComponent(PROMPT_ES)}`
    for (const body of bodies) {
      expect(body).toContain("{% if person.properties.mcp_client_name == 'Claude' %}")
      expect(body).toContain("{% elsif person.properties.mcp_client_name == 'ChatGPT' %}")
      expect(body).toContain('Open Claude with this message')
      expect(body).toContain('Abrir ChatGPT con este mensaje')
      expect(body).toContain('Send this in a new chat')
    }
    // `escapeHtml` leaves a percent-encoded URL alone.
    expect(connectedAiNoAccount.html).toContain(`href="${claudeEn}"`)
    expect(connectedAiNoAccount.html).toContain(`href="${chatgptEs}"`)
    expect(connectedAiNoAccount.text).toContain(`Open Claude with this message: ${claudeEn}`)
  })

  it('still offers the web connect links below the message', () => {
    for (const body of bodies) {
      expect(body).toContain('Or connect it on the web')
      expect(body).toContain('O conéctala en la web')
    }
  })

  it('closes every Liquid tag it opens', () => {
    for (const part of parts) {
      const opened = part.match(/\{% if /g)?.length ?? 0
      const closed = part.match(/\{% endif %\}/g)?.length ?? 0
      expect(closed).toBe(opened)
    }
  })

  it('has no em dash in its copy', () => {
    for (const part of parts) expect(part).not.toContain('—')
  })
})
