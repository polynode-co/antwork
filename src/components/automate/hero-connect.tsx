import React from 'react'
import { ArrowUpRight, Info, Smartphone } from 'lucide-react'
import { CopyButton } from '@/components/docs/copy-button'
import { ConnectClaudeCta } from '@/components/automate/connect-claude-cta'
import { ANTWORK_MCP_NAME, ANTWORK_MCP_URL } from '@/lib/mcp-install'
import type { AutomationLocale } from '@/lib/automation-pages'

/**
 * Everything needed to connect Claude or ChatGPT, in the hero.
 *
 * Their setup is a dialog to open and two values to paste, so the reader
 * should not have to scroll to a steps section to find what to paste. Same
 * facts as the `aiNative.mcpInstall.<client>` steps the install panel shows
 * (dialog path, field names, the Developer mode switch); the long versions
 * stay in the setup band below for anyone who gets stuck.
 */

type HeroConnectClient = 'claude-desktop' | 'chatgpt'

export function isHeroConnectClient(client: string): client is HeroConnectClient {
  return client === 'claude-desktop' || client === 'chatgpt'
}

const CLAUDE_NAME = 'Antwork'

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
      urlCopied: 'URL copied, paste it in Claude',
      step2: 'Paste these, click Continue, then Add',
      step2Note: 'Keep the options Claude detects: Sign in now and Register automatically.',
      step3: 'Sign in to Antwork and approve',
      step3Note: 'Then ask Claude to connect your social accounts.',
      name: 'Name',
      url: 'Remote MCP server URL',
      phone: 'On a phone? Add it once in claude.ai in your browser, not the Claude app. It then works in the app too.',
      plan: 'Free plan works. It allows one custom connector.',
    },
    chatgpt: {
      time: 'A few minutes',
      first: 'First: in ChatGPT, Settings, Security and login, switch on Developer mode.',
      step1: 'Plugins, then +, Create app, Create MCP App',
      step1Note: 'On chatgpt.com in a browser. No + means Developer mode is still off.',
      open: 'Open ChatGPT',
      step2: 'Paste these, keep Authentication on OAuth',
      step2Note: 'Name taken? Use antwork-io; it connects to the same account.',
      step3: 'Tick the box, Create, then sign in to Antwork',
      step3Note: 'Approve the permissions. There is no API key to copy.',
      name: 'Name',
      url: 'Connection URL',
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
      urlCopied: 'URL copiada, pégala en Claude',
      step2: 'Pega esto, pulsa Continuar y luego Añadir',
      step2Note: 'Deja las opciones que detecta Claude: Iniciar sesión ahora y Registrar automáticamente.',
      step3: 'Inicia sesión en Antwork y aprueba',
      step3Note: 'Después pide a Claude que conecte tus redes sociales.',
      name: 'Nombre',
      url: 'URL del servidor MCP remoto',
      phone: '¿Desde el móvil? Añádelo una vez en claude.ai desde el navegador, no en la app de Claude. Después también funciona en la app.',
      plan: 'Funciona con el plan gratuito, que permite un conector personalizado.',
    },
    chatgpt: {
      time: 'Unos minutos',
      first: 'Antes: en ChatGPT, Ajustes, Seguridad e inicio de sesión, activa el Modo Desarrollador.',
      step1: 'Plugins, luego +, Crear app, Crear app MCP',
      step1Note: 'En chatgpt.com desde el navegador. Si no hay +, el Modo Desarrollador sigue desactivado.',
      open: 'Abrir ChatGPT',
      step2: 'Pega esto y deja la autenticación en OAuth',
      step2Note: '¿Nombre en uso? Usa antwork-io; se conecta a la misma cuenta.',
      step3: 'Marca la casilla, Crear, e inicia sesión en Antwork',
      step3Note: 'Aprueba los permisos. No hay ninguna clave de API que copiar.',
      name: 'Nombre',
      url: 'URL de conexión',
    },
  },
} as const

export function HeroConnect({
  client,
  locale,
  surface,
}: {
  client: HeroConnectClient
  locale: AutomationLocale
  surface: string
}) {
  const t = L[locale]
  const isClaude = client === 'claude-desktop'
  const c = isClaude ? t.claude : t.chatgpt
  const fields = [
    { label: c.name, value: isClaude ? CLAUDE_NAME : ANTWORK_MCP_NAME },
    { label: c.url, value: ANTWORK_MCP_URL },
  ]

  return (
    <div className="flex flex-col bg-paper border-[1.5px] border-ink rounded-[8px] shadow-[0_6px_0_0_theme(colors.lift)] overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-band border-b border-[#D8D3C9]">
        <span className="font-mono text-[10px] font-semibold tracking-[0.12em] uppercase text-ink">{t.head(3)}</span>
        <span className="font-mono text-[10px] tracking-[0.08em] uppercase text-ink-muted">{c.time}</span>
      </div>

      {!isClaude && (
        <p className="flex items-start gap-2 px-4 py-2.5 bg-flame-tint border-b border-[#F2C9A8] font-sans text-[13px] leading-[19px] text-ink">
          <Info aria-hidden="true" className="w-4 h-4 shrink-0 mt-[1px] text-flame" strokeWidth={2} />
          {t.chatgpt.first}
        </p>
      )}

      <ol className="flex flex-col">
        <Step n={1} title={c.step1} note={c.step1Note}>
          {isClaude ? (
            <ConnectClaudeCta label={t.claude.open} copiedLabel={t.claude.urlCopied} surface={surface} size="sm" />
          ) : (
            <a
              href="https://chatgpt.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 self-start px-3 py-1.5 bg-paper border-[1.5px] border-ink rounded-[4px] font-sans text-[13px] font-semibold text-ink hover:bg-band transition-colors"
            >
              {t.chatgpt.open}
              <ArrowUpRight aria-hidden="true" className="w-3.5 h-3.5" strokeWidth={2.5} />
            </a>
          )}
        </Step>
        <Step n={2} title={c.step2} note={c.step2Note}>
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
        </Step>
        <Step n={3} title={c.step3} note={c.step3Note} />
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
}

function Step({ n, title, note, children }: { n: number; title: string; note?: string; children?: React.ReactNode }) {
  return (
    <li className="flex gap-3 px-4 py-3.5 border-t border-rule first:border-t-0">
      <span className="w-6 h-6 shrink-0 flex items-center justify-center rounded-full bg-ink font-mono text-[11px] font-bold text-white">
        {n}
      </span>
      <div className="flex-1 min-w-0 flex flex-col gap-2">
        <div className="flex flex-col gap-0.5">
          <span className="font-sans text-[14.5px] font-semibold leading-[20px] text-ink">{title}</span>
          {note && <span className="font-sans text-[12.5px] leading-[18px] text-ink-muted">{note}</span>}
        </div>
        {children}
      </div>
    </li>
  )
}
