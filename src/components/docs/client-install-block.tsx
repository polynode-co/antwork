import React from 'react'
import Image from 'next/image'
import type { getMessages } from '@/lib/translations'
import type { McpClientMeta } from '@/lib/mcp-install'
import { Pre } from '@/components/docs/docs-page-layout'

// Per-client install block — logo + name header + accurate steps from the
// canonical mcp-install translation namespace + the correct install affordance
// (deeplink button, terminal command, JSON config, or URL). Pulled from the
// same MCP_CLIENTS data the marketing install panel uses, so the two surfaces
// can never drift.
export function ClientInstallBlock({
  client,
  messages,
  prerequisiteLabel,
  learnMoreLabel,
  deeplinkNote,
}: {
  client: McpClientMeta
  messages: ReturnType<typeof getMessages>
  prerequisiteLabel: string
  learnMoreLabel: string
  deeplinkNote: string
}) {
  // stepKeys / descriptionKey / labelKey hold absolute paths (e.g.
  // `aiNative.mcpInstall.cursor.step1`). createTranslator's namespace param is
  // mandatory and would prepend itself, so resolve absolute paths manually.
  const resolve = (path: string): string => {
    const parts = path.split('.')
    let cur: unknown = messages
    for (const k of parts) {
      if (cur && typeof cur === 'object' && k in (cur as Record<string, unknown>)) {
        cur = (cur as Record<string, unknown>)[k]
      } else {
        return path // fallback to the key so missing translations are visible
      }
    }
    return typeof cur === 'string' ? cur : path
  }

  const steps = client.stepKeys.map(resolve)

  const renderInstall = () => {
    const install = client.install
    if (install.kind === 'deeplink') {
      return (
        <div className="flex flex-col gap-2">
          <a
            href={install.url}
            className="self-start inline-flex items-center gap-2 px-4 py-2.5 bg-[#FF6D1F] text-[#FDFCF9] font-sans text-[13px] font-semibold hover:bg-[#FF6D1F]/90 transition-colors"
          >
            {resolve(install.labelKey)}
          </a>
          <p className="font-sans text-[12px] text-[#777777]">{deeplinkNote}</p>
        </div>
      )
    }
    if (install.kind === 'deeplink-copy') {
      return (
        <div className="flex flex-col gap-2">
          <a
            href={install.deeplinkUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="self-start inline-flex items-center gap-2 px-4 py-2.5 bg-[#FF6D1F] text-[#FDFCF9] font-sans text-[13px] font-semibold hover:bg-[#FF6D1F]/90 transition-colors"
          >
            {resolve(install.labelKey)}
          </a>
          {install.fields.map((field) => (
            <div key={field.labelKey} className="flex flex-col gap-1 mt-1">
              <span className="font-sans text-[10px] font-bold tracking-[0.2em] text-[#777777] uppercase">
                {resolve(field.labelKey)}
              </span>
              <Pre>{field.value}</Pre>
            </div>
          ))}
        </div>
      )
    }
    if (install.kind === 'command') {
      return (
        <div className="flex flex-col gap-2">
          <span className="font-sans text-[10px] font-bold tracking-[0.2em] text-[#777777] uppercase">
            {resolve(install.descriptionKey)}
          </span>
          <Pre>{`$ ${install.command}`}</Pre>
        </div>
      )
    }
    if (install.kind === 'paste-config') {
      return (
        <div className="flex flex-col gap-2">
          <span className="font-sans text-[10px] font-bold tracking-[0.2em] text-[#777777] uppercase">
            {resolve(install.descriptionKey)}
            {install.settingsPath ? ` · ${install.settingsPath}` : ''}
          </span>
          <Pre>{install.config}</Pre>
        </div>
      )
    }
    // paste-url
    return (
      <div className="flex flex-col gap-2">
        <span className="font-sans text-[10px] font-bold tracking-[0.2em] text-[#777777] uppercase">
          {resolve(install.descriptionKey)}
        </span>
        <Pre>{install.url}</Pre>
      </div>
    )
  }

  return (
    <div className="pt-2">
      <div id={`client-${client.id}`} className="flex items-center gap-3 pt-4 scroll-mt-[120px]">
        {/* `client.invert` flags logos whose source PNGs are white-on-transparent
            (ChatGPT, Windsurf). On the cream background those are invisible
            unflipped — `brightness-0` forces them to solid black, matching the
            install-panel's behavior on the same light background. */}
        <Image
          src={client.logo}
          alt={`${client.name} logo`}
          width={24}
          height={24}
          className={`w-6 h-6 object-contain ${client.invert ? 'brightness-0' : ''}`}
        />
        <h3 className="font-semibold text-[20px] text-[#1A1A1A] tracking-[-0.012em]">
          {client.name}
        </h3>
      </div>

      <ol className="flex flex-col gap-2.5 mt-4 ml-1">
        {steps.map((stepText, idx) => (
          <li key={idx} className="flex items-start gap-2.5">
            <span className="font-mono text-[12px] text-[#FF6D1F] font-semibold leading-[1.7] min-w-[18px]">
              {idx + 1}.
            </span>
            <span className="font-sans text-[15px] text-[#1A1A1A] leading-[1.7]">
              {stepText}
            </span>
          </li>
        ))}
      </ol>

      <div className="mt-4">{renderInstall()}</div>

      {client.prerequisite ? (
        <div className="mt-3 flex items-start gap-2 p-3 bg-[#FAF7F1] border-l-2 border-[#FF6D1F]">
          <span className="font-sans text-[10px] font-bold tracking-[0.2em] text-[#FF6D1F] uppercase pt-0.5">
            {prerequisiteLabel}
          </span>
          <div className="font-sans text-[13px] text-[#555555] leading-[1.55] flex-1">
            <strong className="text-[#1A1A1A]">{resolve(client.prerequisite.labelKey)}</strong>
            {' — '}
            {resolve(client.prerequisite.detailKey)}
            {client.prerequisite.learnMoreUrl ? (
              <>
                {' '}
                <a
                  href={client.prerequisite.learnMoreUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#FF6D1F] underline hover:no-underline"
                >
                  {learnMoreLabel} ↗
                </a>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}
