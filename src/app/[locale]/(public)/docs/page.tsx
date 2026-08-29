import React from 'react'
import { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { ArrowRight, BookOpen, Terminal } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { generatePageMetadata, breadcrumbStructuredData, siteConfig } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { raisedCardClass } from '@/components/ui/raised-button'

export const revalidate = 3600

/**
 * The `/docs` index.
 *
 * It exists because this path 404'd while `/docs/mcp` and `/docs/cli` both
 * lived beneath it — the same shape of gap this repo has hit three times before
 * (the eight `/docs/mcp/<client>` URLs that 404'd for the life of the welcome
 * emails, the 119 `/blog/tags/<tag>` archives, and `/automate/<client>/<platform>`
 * shipping outside the link graph entirely). A parent that 404s is worse than a
 * thin one: anything linking to `/docs` — a person guessing the URL, an agent
 * trimming a path, a future breadcrumb — lands on an error.
 *
 * Deliberately a directory, not a landing page. Two surfaces, one card each,
 * no marketing. `/connect` already sells connecting an AI; duplicating that
 * here would compete with it for the same query.
 */

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const isEs = locale === 'es'

  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'

  return generatePageMetadata({
    locale,
    title: isEs ? 'Documentación de Antwork' : 'Antwork documentation',
    description: isEs
      ? 'Documentación para desarrolladores de Antwork: el servidor MCP, con su catálogo de herramientas y OAuth, y la CLI para publicar desde la terminal.'
      : "Developer documentation for Antwork: the MCP server, with its tool catalogue and OAuth, and the CLI for posting from a terminal.",
    type: 'docs',
    path: '/docs',
    noIndex: isDev,
  })
}

export default async function DocsIndexPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  const isEs = locale === 'es'

  const surfaces = [
    {
      href: '/docs/mcp',
      icon: BookOpen,
      name: isEs ? 'Servidor MCP' : 'MCP server',
      lede: isEs
        ? 'Conecta Antwork a cualquier cliente compatible con MCP. Catálogo completo de herramientas, permisos de OAuth, paneles interactivos y resolución de problemas.'
        : 'Connect Antwork to any MCP-aware client. Full tool catalogue, OAuth scopes, interactive panels and troubleshooting.',
      meta: isEs ? 'Claude · ChatGPT · Cursor · VS Code · y más' : 'Claude · ChatGPT · Cursor · VS Code · and more',
    },
    {
      href: '/docs/cli',
      icon: Terminal,
      name: isEs ? 'CLI de Antwork' : 'Antwork CLI',
      lede: isEs
        ? 'Redacta, programa y publica desde la terminal, sin abrir un asistente. Inicio de sesión en el navegador, sin claves de API.'
        : 'Draft, schedule and publish from a terminal, without opening an assistant. Browser sign-in, no API keys.',
      meta: 'npm install -g antwork',
    },
  ] as const

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />

      <main>
        <section className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 pt-14 md:pt-20">
          <div className="flex items-baseline gap-4 mb-7">
            <span className="font-mono text-[12px] font-bold tracking-[0.28em] text-[#FF6D1F] uppercase">
              {isEs ? 'Documentación' : 'Docs'}
            </span>
            <span className="grow h-px bg-[#EAE7E0]" />
          </div>

          <div className="flex flex-col gap-6 max-w-[900px]">
            <h1 className="text-[42px] md:text-[62px] lg:text-[74px] font-extrabold tracking-[-0.035em] leading-[0.98]">
              {isEs ? 'Dos formas de ' : 'Two ways to '}
              <span className="text-[#FF6D1F]">{isEs ? 'automatizar Antwork' : 'drive Antwork'}</span>
            </h1>
            <p className="font-sans text-[17px] md:text-[20px] leading-[1.55] text-[#333333] max-w-[52ch]">
              {isEs
                ? 'Desde el asistente de IA que ya usas, o desde tu terminal. Ambos hablan con el mismo servidor y ven los mismos datos.'
                : 'From the AI assistant you already use, or from your terminal. Both speak to the same server and see the same data.'}
            </p>
          </div>
        </section>

        <section className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 pt-14 md:pt-16 pb-24 md:pb-28">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 max-w-[1000px]">
            {surfaces.map((s) => {
              const Icon = s.icon
              return (
                <Link
                  key={s.href}
                  href={s.href as never}
                  className={raisedCardClass('group bg-[#FDFCF9] p-7 flex flex-col gap-4')}
                >
                  <div className="flex items-center gap-3">
                    <Icon
                      aria-hidden
                      strokeWidth={1.75}
                      className="w-5 h-5 shrink-0 text-[#FF6D1F]"
                    />
                    <h2 className="font-semibold text-[20px] tracking-[-0.02em]">{s.name}</h2>
                  </div>
                  <p className="font-sans text-[14.5px] leading-[1.65] text-[#555555]">{s.lede}</p>
                  <span className="font-mono text-[11px] tracking-[0.08em] text-[#8C857D]">
                    {s.meta}
                  </span>
                  <span className="mt-auto pt-2 inline-flex items-center gap-2 font-sans text-[13px] font-semibold text-[#1A1A1A]">
                    {isEs ? 'Leer la documentación' : 'Read the docs'}
                    <ArrowRight className="w-4 h-4 text-[#FF6D1F] transition-transform group-hover:translate-x-0.5" />
                  </span>
                </Link>
              )
            })}
          </div>
        </section>
      </main>

      <LandingFooter />

      <StructuredData
        data={breadcrumbStructuredData([
          { name: 'Antwork', url: siteConfig.url },
          { name: isEs ? 'Documentación' : 'Docs', url: `${siteConfig.url}/docs` },
        ])}
      />
    </div>
  )
}
