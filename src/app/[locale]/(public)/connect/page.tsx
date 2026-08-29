import React, { Suspense } from 'react'
import { Metadata } from 'next'
import { setRequestLocale, getTranslations } from 'next-intl/server'
import { generatePageMetadata } from '@/lib/seo'
import { Link } from '@/i18n/routing'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { ConnectPageClient } from '@/components/landing/ai-native/connect-page-client'
import { Section, SectionHeading, StepList, Faq } from '@/components/marketing/page-sections'

export const revalidate = 3600

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)

  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'

  return generatePageMetadata({
    locale,
    path: '/connect',
    noIndex: isDev,
  })
}

export default async function ConnectPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = await getTranslations('aiNative.connectPage')
  const isEs = locale === 'es'
  // Moved here from /features/connect-your-ai — connecting an AI is the setup
  // step, not a feature, and this page was already the canonical installer.
  const howItWorksTitle = isEs
    ? 'Tres pasos. Cero configuración.'
    : 'Three steps. Zero config.'
  const howItWorksSteps = [
    {
      title: isEs ? 'Elige tu IA' : 'Pick your AI',
      description: isEs
        ? 'Funciona con Claude Desktop, Claude Code, ChatGPT, Cursor, Windsurf, VS Code, Gemini CLI y OpenClaw. Si tu IA habla MCP, Antwork se instala.'
        : 'Works with Claude Desktop, Claude Code, ChatGPT, Cursor, Windsurf, VS Code, Gemini CLI and OpenClaw. If your AI speaks MCP, Antwork plugs in.',
    },
    {
      title: isEs ? 'Pega la URL' : 'Paste the URL',
      description: isEs
        ? 'Una URL única para todos los usuarios. Para clientes con deep-link (Cursor, VS Code) es un único clic. Para los demás, copy-paste de la config.'
        : 'A single URL for everyone. For deep-link clients (Cursor, VS Code) it\'s one click. For the rest, paste the config snippet.',
    },
    {
      title: isEs ? 'Autoriza con OAuth' : 'Authorize with OAuth',
      description: isEs
        ? 'La primera tool call abre el flujo OAuth en tu navegador. Aceptas, vuelves a tu IA, y a partir de ahí actúa como tú. Token revocable cuando quieras.'
        : 'The first tool call opens the OAuth flow in your browser. You approve, return to your AI, and from then on it acts as you. Token is revocable any time.',
    },
  ];
  const faqTitle = isEs ? 'Preguntas habituales.' : 'Common questions.'
  const faqItems = isEs
    ? [
        { question: '¿Qué es MCP exactamente?', answer: (<>Model Context Protocol — un estándar abierto creado por Anthropic para que las IAs hablen con herramientas externas. Antwork es un servidor MCP, lo que significa que cualquier cliente MCP-aware puede usarlo sin integraciones a medida. Para detalles técnicos —scopes OAuth, catálogo de tools, troubleshooting— consulta la documentación del servidor en <Link href="/docs/mcp" className="text-[#FF6D1F] underline underline-offset-2 hover:no-underline">/docs/mcp</Link>.</>) },
        { question: '¿Mi IA tiene acceso ilimitado a mis cuentas?', answer: 'Solo a las acciones que tú apruebes durante OAuth: publicar, programar, leer analytics. Puedes revocar el token desde Antwork en cualquier momento. Cada cliente MCP que conectas es un token separado y revocable.' },
        { question: '¿Funciona con asistentes de IA personalizados?', answer: 'Sí, si soportan MCP. La spec es abierta — añadir Antwork a un asistente propio se hace con el mismo paquete cliente que usa Claude Desktop.' },
        { question: '¿Qué pasa si cambio de IA?', answer: 'Conecta la nueva. Tu workspace, voz de marca, cuentas conectadas y posts programados siguen ahí. Antwork no vive en tu IA; vive en Antwork. La IA es el cliente.' },
      ]
    : [
        { question: 'What is MCP exactly?', answer: (<>Model Context Protocol — an open standard created by Anthropic for AIs to talk to external tools. Antwork is an MCP server, which means any MCP-aware client can use it without bespoke integration work. For technical details — OAuth scopes, the full tool catalog, troubleshooting — see the server reference at <Link href="/docs/mcp" className="text-[#FF6D1F] underline underline-offset-2 hover:no-underline">/docs/mcp</Link>.</>) },
        { question: 'Does my AI have unlimited access to my accounts?', answer: 'Only the scopes you approve during OAuth: publish, schedule, read analytics. You can revoke the token from Antwork at any time. Each MCP client you connect is a separate, revocable token.' },
        { question: 'Does it work with custom AI assistants?', answer: 'Yes, if they support MCP. The spec is open — wiring Antwork into your own assistant uses the same client package Claude Desktop uses.' },
        { question: 'What if I switch AIs?', answer: 'Connect the new one. Your workspace, brand voice, connected accounts and scheduled posts are still there. Antwork doesn\'t live inside your AI; it lives in Antwork. The AI is the client.' },
      ];
  const headlineLines = t('headline').split('\n')

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen flex flex-col">
      <LandingHeader />

      <main className="flex-1">
        <section className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 py-16 md:py-24 max-w-[1100px] mx-auto w-full flex flex-col gap-12">
          <div className="flex flex-col gap-5 max-w-[760px]">
            <h1 className="font-semibold text-[#1A1A1A] text-[40px] md:text-[56px] leading-[1.05] tracking-[-0.015em]">
              {headlineLines.map((line, i) => (
                <React.Fragment key={i}>
                  {line}
                  {i < headlineLines.length - 1 && <br />}
                </React.Fragment>
              ))}
            </h1>
            <p className="font-sans text-[#555555] text-[16px] leading-[1.6] max-w-[600px]">
              {t('description')}
            </p>
          </div>

          <Suspense fallback={null}>
            <ConnectPageClient />
          </Suspense>

          <p className="font-sans text-[12px] text-[#777777] text-center">
            {t('alreadyHaveAccount')}{' '}
            <Link
              href="/login"
              className="font-semibold text-[#FF6D1F] hover:underline"
            >
              {t('signIn')}
            </Link>
          </p>
        </section>
      </main>
      <Section tinted>
        <div className="max-w-5xl mx-auto flex flex-col gap-10">
          <SectionHeading title={howItWorksTitle} />
          <StepList steps={howItWorksSteps} locale={locale} />
        </div>
      </Section>

      <Section>
        <Faq title={faqTitle} items={faqItems} />
      </Section>


      <LandingFooter />
    </div>
  )
}
