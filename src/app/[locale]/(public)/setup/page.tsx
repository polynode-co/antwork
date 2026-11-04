import { Metadata } from 'next'
import Image from 'next/image'
import { setRequestLocale } from 'next-intl/server'
import { FileText, Gift, Hand, Key } from 'lucide-react'
import { generatePageMetadata } from '@/lib/seo'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { CopySetupPrompt } from '@/components/setup/copy-setup-prompt'
import { CopyMcpUrl } from '@/components/landing/v5/copy-mcp-url'
import { MCP_CLIENTS } from '@/lib/mcp-install'
import { ANTWORK_PLUGIN_ID, ANTWORK_PLUGIN_MARKETPLACE, buildSetupPrompt, setupPagePrompt } from '@/lib/mcp-setup-prompt'
import { PAID_PLAN_NAMES, PLANS } from '@/lib/billing/entitlements'

/**
 * `/setup` (antwork.pen "Page - Setup (/setup, read by your AI)"): the page the
 * one-line setup prompt sends an agent to. People see what the agent will do
 * and how to do it by hand; the agent reads the instructions block, which is
 * `buildSetupPrompt`, the same text as `/setup.md` and the long prompt on
 * /docs/mcp, so the three never drift apart.
 */

const PRO = PAID_PLAN_NAMES.builder

const L = {
  en: {
    metaTitle: 'Set up Antwork from your AI: one prompt for Claude, ChatGPT and any agent | Antwork',
    metaDescription:
      'Paste one sentence into Claude, ChatGPT, Claude Code, Cursor or any AI agent. It reads this page, installs Antwork, walks you through sign-in and checks the connection.',
    kicker: 'Setup · one prompt',
    h1: 'Set up Antwork from your AI',
    lede: 'Paste one sentence into the AI you already use. It reads this page, installs Antwork where it can, walks you through signing in and checks the connection. You approve every step, and nothing is posted during setup.',
    promptLabel: 'Paste this into your AI',
    copy: 'Copy prompt',
    copied: 'Copied, paste it into your AI',
    doesLabel: 'What your AI does',
    steps: [
      ['Checks where it is running', 'Which AI and version, and whether Antwork is already connected. It keeps your other tools as they are.'],
      ['Installs Antwork', 'Claude Code gets the plugin, with the Antwork skills. Other agents add the server at api.antwork.io/mcp. In Claude and ChatGPT it tells you the clicks to make instead.'],
      ['Signs you in', 'Your browser opens Antwork’s sign-in. There is no API key and nothing to paste into the chat.'],
      ['Checks the connection', 'It reads your workspace, a free and harmless check, and only says it works once that read succeeds.'],
      ['Hands you the next step', 'Connect your first social account, then ask for a week of posts. It suggests; you decide.'],
    ],
    byHandLabel: 'Prefer to click it yourself',
    byHand: {
      claude: 'Customize › Connectors › Add › Add custom connector, then paste the URL below.',
      chatgpt: 'Apps › search “Antwork” › Connect. Antwork is an official ChatGPT app.',
      other: 'Add a streamable HTTP MCP server with the URL below.',
      otherName: 'Cursor, Codex, VS Code and others',
    },
    copyUrl: 'Copy',
    copiedUrl: 'Copied',
    trust: [
      ['Sign in, no keys', 'OAuth in your browser. There is no API key to paste into a chat, a file or a repository.'],
      ['Nothing posts during setup', 'Your AI only reads to check the connection. Every post later starts as a draft you approve.'],
      ['Free to start', `The Free plan has ${PLANS.free.accounts} accounts and ${PLANS.free.postsPerMonth} posts a month, and every new account starts with a ${PLANS.trialDays}-day ${PRO} trial. No card.`],
    ],
    agentsLabel: 'For AI agents',
    agentsTitle: 'The instructions your AI reads',
    agentsSub: 'Shown in full so you can see exactly what you are asking it to do. Agents can also fetch the plain text at antwork.io/setup.md.',
  },
  es: {
    metaTitle: 'Configura Antwork desde tu IA: un prompt para Claude, ChatGPT y cualquier agente | Antwork',
    metaDescription:
      'Pega una frase en Claude, ChatGPT, Claude Code, Cursor o cualquier agente de IA. Lee esta página, instala Antwork, te guía para iniciar sesión y comprueba la conexión.',
    kicker: 'Configuración · un prompt',
    h1: 'Configura Antwork desde tu IA',
    lede: 'Pega una frase en la IA que ya usas. Lee esta página, instala Antwork donde puede, te guía para iniciar sesión y comprueba la conexión. Tú apruebas cada paso, y durante la configuración no se publica nada.',
    promptLabel: 'Pega esto en tu IA',
    copy: 'Copiar prompt',
    copied: 'Copiado, pégalo en tu IA',
    doesLabel: 'Qué hace tu IA',
    steps: [
      ['Comprueba dónde se ejecuta', 'Qué IA y qué versión, y si Antwork ya está conectado. Deja tus otras herramientas como están.'],
      ['Instala Antwork', 'En Claude Code instala el plugin, con las skills de Antwork. Otros agentes añaden el servidor api.antwork.io/mcp. En Claude y ChatGPT te dice qué pulsar.'],
      ['Te hace iniciar sesión', 'Tu navegador abre el inicio de sesión de Antwork. No hay clave de API ni nada que pegar en el chat.'],
      ['Comprueba la conexión', 'Lee tu espacio de trabajo, una comprobación gratuita e inofensiva, y solo dice que funciona cuando esa lectura sale bien.'],
      ['Te da el siguiente paso', 'Conecta tu primera cuenta social y pide una semana de posts. Propone; tú decides.'],
    ],
    byHandLabel: 'Si prefieres hacerlo tú',
    byHand: {
      claude: 'Personalizar › Conectores › Añadir › Añadir conector personalizado, y pega la URL de abajo.',
      chatgpt: 'Apps › busca “Antwork” › Conectar. Antwork es una app oficial de ChatGPT.',
      other: 'Añade un servidor MCP HTTP (streamable) con la URL de abajo.',
      otherName: 'Cursor, Codex, VS Code y otros',
    },
    copyUrl: 'Copiar',
    copiedUrl: 'Copiado',
    trust: [
      ['Inicio de sesión, sin claves', 'OAuth en tu navegador. No hay clave de API que pegar en un chat, un archivo o un repositorio.'],
      ['No se publica nada al configurar', 'Tu IA solo lee para comprobar la conexión. Cada post empieza después como un borrador que apruebas.'],
      ['Gratis para empezar', `El plan Free tiene ${PLANS.free.accounts} cuentas y ${PLANS.free.postsPerMonth} publicaciones al mes, y toda cuenta nueva empieza con una prueba de ${PLANS.trialDays} días de ${PRO}. Sin tarjeta.`],
    ],
    agentsLabel: 'Para agentes de IA',
    agentsTitle: 'Las instrucciones que lee tu IA',
    agentsSub: 'Completas, para que veas exactamente qué le pides que haga. Los agentes también pueden leer el texto plano en antwork.io/setup.md.',
  },
}

const TRUST_ICONS = [Key, Hand, Gift]
const LABEL = 'font-mono text-[11px] font-medium uppercase tracking-[0.14em]'

function clientLogo(id: string): string {
  return MCP_CLIENTS.find((c) => c.id === id)?.logo ?? ''
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const t = L[locale === 'es' ? 'es' : 'en']
  return generatePageMetadata({ locale, title: t.metaTitle, description: t.metaDescription, path: '/setup' })
}

export default async function SetupPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const es = locale === 'es'
  const t = L[es ? 'es' : 'en']
  const instructions = buildSetupPrompt(locale)

  const byHand = [
    { name: 'Claude', logo: clientLogo('claude-desktop'), how: t.byHand.claude, mono: false },
    { name: 'ChatGPT', logo: clientLogo('chatgpt'), how: t.byHand.chatgpt, mono: false },
    {
      name: 'Claude Code',
      logo: clientLogo('claude-code'),
      how: `/plugin marketplace add ${ANTWORK_PLUGIN_MARKETPLACE}\n/plugin install ${ANTWORK_PLUGIN_ID}`,
      mono: true,
    },
    { name: t.byHand.otherName, logo: clientLogo('cursor'), how: t.byHand.other, mono: false },
  ]

  return (
    <div className="min-h-screen bg-[#FFFEF9] text-ink">
      <LandingHeader />
      <main className="px-[18px] md:px-10 lg:px-[160px]">
        <section className="mx-auto max-w-[860px] pt-14 md:pt-[88px]">
          <span className={`${LABEL} text-flame`}>[{t.kicker}]</span>
          <h1 className="mt-[18px] font-ibm-plex text-[40px] font-light leading-[1.06] tracking-[-0.03em] text-ink md:text-[56px]">
            {t.h1}
          </h1>
          <p className="mt-[18px] text-[16px] leading-[1.55] text-ink-soft md:text-[18px]">{t.lede}</p>
          <div className="mt-8 flex flex-col gap-2.5">
            <span className={`${LABEL} text-flame`}>[{t.promptLabel}]</span>
            <CopySetupPrompt prompt={setupPagePrompt(locale)} variant="bar" copyLabel={t.copy} copiedLabel={t.copied} />
          </div>
        </section>

        <section className="mx-auto mt-16 grid max-w-[1120px] gap-10 md:mt-20 lg:grid-cols-[1fr_440px] lg:gap-16">
          <div>
            <span className={`${LABEL} text-ink-soft`}>[{t.doesLabel}]</span>
            <ol className="mt-5 flex flex-col">
              {t.steps.map(([title, body], i) => (
                <li key={title} className="flex gap-[18px] border-b border-rule py-5 first:pt-0">
                  <span className="font-mono text-[13px] text-flame">{String(i + 1).padStart(2, '0')}</span>
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[17px] font-semibold text-ink">{title}</span>
                    <span className="text-[14.5px] leading-[1.55] text-ink-soft">{body}</span>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <aside className="flex h-fit flex-col gap-4 rounded-[4px] border border-rule bg-[#F6F3EC] p-7">
            <span className={`${LABEL} text-ink-soft`}>[{t.byHandLabel}]</span>
            {byHand.map((c) => (
              <div key={c.name} className="flex flex-col gap-1.5 border-b border-rule pb-3.5">
                <span className="flex items-center gap-2">
                  {c.logo && <Image src={c.logo} alt="" width={16} height={16} className="h-4 w-4 object-contain" />}
                  <span className="text-[14.5px] font-semibold text-ink">{c.name}</span>
                </span>
                <span className={c.mono ? 'whitespace-pre-line break-all font-mono text-[12.5px] leading-[1.6] text-ink-soft' : 'text-[14px] leading-[1.5] text-ink-soft'}>
                  {c.how}
                </span>
              </div>
            ))}
            <CopyMcpUrl label={t.copyUrl} copiedLabel={t.copiedUrl} />
          </aside>
        </section>

        <section className="mx-auto mt-16 grid max-w-[1120px] gap-8 border-y border-ink/30 py-7 md:mt-[72px] md:grid-cols-3 md:gap-10">
          {t.trust.map(([title, body], i) => {
            const Icon = TRUST_ICONS[i]
            return (
              <div key={title} className="flex flex-col gap-2">
                <span className="flex items-center gap-2">
                  <Icon className="h-[17px] w-[17px] text-flame" aria-hidden />
                  <span className="text-[15.5px] font-semibold text-ink">{title}</span>
                </span>
                <span className="text-[14px] leading-[1.55] text-ink-soft">{body}</span>
              </div>
            )
          })}
        </section>

        <section className="mx-auto mt-16 max-w-[1120px] pb-24 md:mt-[72px]">
          <div className="flex flex-col gap-4 pb-4 md:flex-row md:items-end">
            <div className="flex flex-1 flex-col gap-1.5">
              <span className={`${LABEL} text-ink-soft`}>[{t.agentsLabel}]</span>
              <h2 className="font-ibm-plex text-[26px] font-light tracking-[-0.02em] text-ink md:text-[28px]">{t.agentsTitle}</h2>
              <p className="text-[14.5px] text-ink-soft">{t.agentsSub}</p>
            </div>
            <a href={es ? '/setup.md?lang=es' : '/setup.md'} className="inline-flex items-center gap-1.5 font-mono text-[13px] text-ink underline hover:text-flame">
              <FileText className="h-3.5 w-3.5" aria-hidden />
              setup.md
            </a>
          </div>
          <pre className="overflow-x-auto whitespace-pre-wrap rounded-[4px] border-t-2 border-flame bg-[#1C1B19] px-6 py-7 font-mono text-[13px] leading-[1.6] text-[#D9D4CC] md:px-8">
            {instructions}
          </pre>
        </section>
      </main>
      <LandingFooter />
    </div>
  )
}
