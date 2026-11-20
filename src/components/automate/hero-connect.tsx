import React from 'react'
import { Smartphone } from 'lucide-react'
import { CopyButton } from '@/components/docs/copy-button'
import { ConnectCta } from '@/components/automate/connect-cta'
import { ClaudeLeafSetup, SetupStepRow } from '@/components/automate/claude-leaf-setup'
import { claudeAiSetupHref } from '@/lib/automate-setup'
import { ANTWORK_MCP_URL, CLAUDE_CONNECTOR_NAME } from '@/lib/mcp-install'
import type { AutomationLocale } from '@/lib/automation-pages'

/**
 * Everything needed to connect Claude or ChatGPT, in the hero.
 *
 * Claude's setup is a dialog to open and two values to paste, so the reader
 * should not have to scroll to a steps section to find what to paste.
 * ChatGPT's is the official app's directory listing and a Connect button, so
 * it has nothing to paste. Same facts as the `aiNative.mcpInstall.<client>`
 * steps the install panel shows; the long versions stay in the setup band
 * below for anyone who gets stuck.
 *
 * On a leaf page (`leaf` set) Claude's card is the v3 one in
 * `claude-leaf-setup.tsx`: phone steps first on a phone, and a step tracker
 * once the reader comes back from Claude. This card stays the desktop one.
 */

type HeroConnectClient = 'claude-desktop' | 'chatgpt'

export function isHeroConnectClient(client: string): client is HeroConnectClient {
  return client === 'claude-desktop' || client === 'chatgpt'
}

/** The name the link prefills in Claude's dialog, shown here to paste where it opens empty. */
const CLAUDE_NAME = CLAUDE_CONNECTOR_NAME

const L = {
  en: {
    copy: 'Copy',
    copied: 'Copied',
    head: (n: number) => `Connect in ${n} steps`,
    claude: {
      time: 'About two minutes',
      step1: 'Open Claude’s connector dialog',
      step1Note: 'Or in claude.ai: Customize, Connectors, Add, Add custom connector.',
      open: 'Open Claude',
      urlCopied: 'Claude opened, URL copied too',
      step2: 'Check these are filled in, click Continue, then Add',
      step2Note: 'Keep the options Claude detects: Sign in now and Register automatically.',
      step3: 'Sign in to Antwork and approve',
      step3Note: 'Then ask Claude to connect your social accounts.',
      name: 'Name',
      url: 'Remote MCP server URL',
      phone: 'On a phone? In the Claude app: Settings, Connectors, Add custom connector. Paste the same name and URL.',
      plan: 'Free plan works. It allows one custom connector.',
    },
    chatgpt: {
      time: 'About a minute',
      step1: 'Open Antwork in ChatGPT',
      step1Note: 'The official Antwork app, in ChatGPT’s app directory.',
      open: 'Open in ChatGPT',
      step2: 'Click Connect',
      step2Note: 'No Developer mode, nothing to paste.',
      step3: 'Sign in to Antwork and approve',
      step3Note: 'There is no API key to copy. Then pick Antwork in a chat and ask for a post.',
    },
  },
  es: {
    copy: 'Copiar',
    copied: 'Copiado',
    head: (n: number) => `Conéctalo en ${n} pasos`,
    claude: {
      time: 'Unos dos minutos',
      step1: 'Abre el diálogo de conectores de Claude',
      step1Note: 'O en claude.ai: Personalizar, Conectores, Añadir, Añadir conector personalizado.',
      open: 'Abrir Claude',
      urlCopied: 'Claude abierto, URL copiada también',
      step2: 'Comprueba que esto está rellenado, pulsa Continuar y luego Añadir',
      step2Note: 'Deja las opciones que detecta Claude: Iniciar sesión ahora y Registrar automáticamente.',
      step3: 'Inicia sesión en Antwork y aprueba',
      step3Note: 'Después pide a Claude que conecte tus redes sociales.',
      name: 'Nombre',
      url: 'URL del servidor MCP remoto',
      phone: '¿Desde el móvil? En la app de Claude: Ajustes, Conectores, Añadir conector personalizado. Pega el mismo nombre y URL.',
      plan: 'Funciona con el plan gratuito, que permite un conector personalizado.',
    },
    chatgpt: {
      time: 'Un minuto',
      step1: 'Abre Antwork en ChatGPT',
      step1Note: 'La app oficial de Antwork, en el directorio de apps de ChatGPT.',
      open: 'Abrir en ChatGPT',
      step2: 'Pulsa Conectar',
      step2Note: 'Sin Modo Desarrollador y sin nada que pegar.',
      step3: 'Inicia sesión en Antwork y aprueba',
      step3Note: 'No hay ninguna clave de API que copiar. Después elige Antwork en un chat y pide un post.',
    },
  },
} as const

export function HeroConnect({
  client,
  locale,
  surface,
  leaf,
}: {
  client: HeroConnectClient
  locale: AutomationLocale
  surface: string
  /** Set on /automate/<client>/<platform>: the platform, and the hero's Connect label for the phone's sticky bar. */
  leaf?: { platform: string; platformName: string; prerequisite?: string; ctaLabel: string; copiedLabel: string }
}) {
  const t = L[locale]
  const isClaude = client === 'claude-desktop'
  const c = isClaude ? t.claude : t.chatgpt
  const fields = [
    { label: t.claude.name, value: CLAUDE_NAME },
    { label: t.claude.url, value: ANTWORK_MCP_URL },
  ]

  const card = (
    <div className="flex flex-col bg-paper border-[1.5px] border-ink rounded-[8px] shadow-[0_6px_0_0_theme(colors.lift)] overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-band border-b border-[#D8D3C9]">
        <span className="font-mono text-[10px] font-semibold tracking-[0.12em] uppercase text-ink">{t.head(3)}</span>
        <span className="font-mono text-[10px] tracking-[0.08em] uppercase text-ink-muted">{c.time}</span>
      </div>

      <ol className="flex flex-col">
        <SetupStepRow n={1} title={c.step1} note={c.step1Note}>
          <ConnectCta client={client} label={c.open} copiedLabel={isClaude ? t.claude.urlCopied : c.open} surface={surface} size="sm" />
        </SetupStepRow>
        <SetupStepRow n={2} title={c.step2} note={c.step2Note}>
          {isClaude && (
            <dl className="flex flex-col gap-1.5">
              {fields.map((f) => (
                <div
                  key={f.label}
                  className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[92px_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 pl-3 pr-2 py-1.5 bg-band border border-rule rounded-[4px]"
                >
                  {/* Above the value on a phone, beside it from `sm`: the URL is
                      26 characters of mono and breaks mid-word in a 92px-shy row. */}
                  <dt className="col-span-2 sm:col-span-1 font-mono text-[10.5px] text-ink-muted">{f.label}</dt>
                  <dd className="min-w-0 break-all font-mono text-[12.5px] text-ink">{f.value}</dd>
                  <CopyButton value={f.value} label={t.copy} copiedLabel={t.copied} iconOnly className="p-1 text-ink-soft hover:text-ink" />
                </div>
              ))}
            </dl>
          )}
        </SetupStepRow>
        <SetupStepRow n={3} title={c.step3} note={c.step3Note} />
      </ol>

      {isClaude && (
        <div className="flex flex-col gap-1.5 px-4 py-3 border-t border-rule bg-band">
          <p className="flex items-start gap-2 font-sans text-[12.5px] leading-[18px] text-ink-soft">
            <Smartphone aria-hidden="true" className="w-3.5 h-3.5 shrink-0 mt-[2px] text-flame" strokeWidth={2} />
            {t.claude.phone}
          </p>
          <p className="pl-[22px] font-sans text-[12.5px] leading-[18px] text-ink-muted">{t.claude.plan}</p>
        </div>
      )}
    </div>
  )

  if (leaf && client === 'claude-desktop' && claudeAiSetupHref(client)) {
    return <ClaudeLeafSetup client={client} locale={locale} desktopCard={card} {...leaf} />
  }
  return card
}
