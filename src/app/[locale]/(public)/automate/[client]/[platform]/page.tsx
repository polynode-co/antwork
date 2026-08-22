import React from 'react'
import { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { setRequestLocale } from 'next-intl/server'
import { Link } from '@/i18n/routing'
import {
  generatePageMetadata,
  faqStructuredData,
  breadcrumbStructuredData,
  siteConfig,
} from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import {
  AUTOMATION_MATRIX,
  CLIENT_ANGLE,
  PLATFORM_ANGLE,
  getClientFacts,
  getPlatformFacts,
  isAutomationPair,
  type AutomationLocale,
} from '@/lib/automation-pages'
import type { McpClientId } from '@/lib/mcp-install'
import type { Platform } from '@/lib/platforms/common/text-validations'

export const revalidate = 3600

/**
 * `/automate/<client>/<platform>` — the intent these pages catch is
 * "post to LinkedIn from OpenClaw", which neither `/docs/mcp/<client>` nor
 * `/socials/<platform>` answers.
 *
 * Every number on the page is read from `platform-rules.json` at build time
 * through the same accessors the publishers use, so the page cannot claim a
 * limit the server does not enforce. See the header of `automation-pages.ts`.
 */

const LOCALES: AutomationLocale[] = ['en', 'es']

export async function generateStaticParams() {
  return LOCALES.flatMap((locale) =>
    AUTOMATION_MATRIX.map(({ client, platform }) => ({ locale, client, platform }))
  )
}

type PageParams = { locale: string; client: string; platform: string }

export async function generateMetadata({
  params,
}: {
  params: Promise<PageParams>
}): Promise<Metadata> {
  const { locale, client, platform } = await params
  setRequestLocale(locale)
  if (!isAutomationPair(client, platform)) return {}

  const isEs = locale === 'es'
  const c = getClientFacts(client as McpClientId)
  const p = getPlatformFacts(platform as Platform)

  const title = isEs
    ? `Automatiza ${p.displayName} con ${c.name} | Antwork`
    : `Automate ${p.displayName} with ${c.name} | Antwork`
  const description = isEs
    ? `Redacta, programa y publica en ${p.displayName} desde ${c.name}. Conexión OAuth en un clic, sin claves de API, y paneles que se renderizan dentro del chat.`
    : `Draft, schedule and publish to ${p.displayName} from ${c.name}. One-click OAuth, no API key, and panels that render inside the chat.`

  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'

  return generatePageMetadata({
    locale,
    title,
    description,
    type: 'docs',
    path: `/automate/${client}/${platform}`,
    noIndex: isDev,
  })
}

export default async function Page({ params }: { params: Promise<PageParams> }) {
  const { locale, client, platform } = await params
  setRequestLocale(locale)

  if (!isAutomationPair(client, platform)) {
    notFound()
  }

  const isEs = locale === 'es'
  const l: AutomationLocale = isEs ? 'es' : 'en'
  const localePath = isEs ? '/es' : ''

  const c = getClientFacts(client as McpClientId)
  const p = getPlatformFacts(platform as Platform, l)
  const clientAngle = CLIENT_ANGLE[client][l]
  const platformAngle = PLATFORM_ANGLE[platform][l]
  const t = LABELS[l]

  const title = isEs
    ? `Automatiza ${p.displayName} con ${c.name}`
    : `Automate ${p.displayName} with ${c.name}`

  const faq = buildFaq(l, c.name, p.displayName, p.textLimit)

  return (
    <>
      <main className="bg-[#FDFCF9] px-6 md:px-12 lg:px-[72px] py-20 md:py-28">
        <div className="max-w-[820px] mx-auto flex flex-col gap-16">
          <header className="flex flex-col gap-5">
            <p className="font-sans text-[13px] uppercase tracking-[0.12em] text-[#A8A29B]">
              {t.eyebrow}
            </p>
            <h1 className="text-[38px] md:text-[52px] font-bold text-[#1A1A1A] tracking-[-0.02em] leading-[1.1]">
              {title}
            </h1>
            <p className="font-sans text-[17px] leading-[1.7] text-[#555555]">
              {platformAngle.lede}
            </p>
            <p className="font-sans text-[15.5px] leading-[1.75] text-[#666666]">
              {clientAngle.lede}
            </p>
          </header>

          {/* Quick start */}
          <section className="flex flex-col gap-5">
            <h2 className="text-[26px] font-bold text-[#1A1A1A] tracking-[-0.01em]">
              {t.quickStart}
            </h2>
            <pre className="overflow-x-auto rounded-lg bg-[#1A1A1A] px-5 py-4 font-mono text-[13.5px] leading-[1.8] text-[#FDFCF9]">
              <code>{c.install}</code>
            </pre>
            <ol className="flex flex-col gap-4">
              {clientAngle.steps.map((step, i) => (
                <li key={step.title} className="flex gap-3">
                  <span className="font-mono text-[13px] text-[#A8A29B] pt-[3px]">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <span className="flex flex-col gap-1">
                    <span className="font-sans text-[15.5px] font-semibold text-[#1A1A1A]">
                      {step.title}
                    </span>
                    <span className="font-sans text-[15px] leading-[1.7] text-[#555555]">
                      {step.body}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          </section>

          {/* Prompts */}
          <section className="flex flex-col gap-5">
            <h2 className="text-[26px] font-bold text-[#1A1A1A] tracking-[-0.01em]">
              {t.promptsTitle(p.displayName)}
            </h2>
            <ul className="flex flex-col gap-3">
              {platformAngle.prompts.map((prompt) => (
                <li
                  key={prompt}
                  className="rounded-lg border border-[#EAE7E0] bg-white px-5 py-4 font-sans text-[15px] leading-[1.65] text-[#333333]"
                >
                  &ldquo;{prompt}&rdquo;
                </li>
              ))}
            </ul>
          </section>

          {/* The differentiator */}
          <section className="flex flex-col gap-5">
            <h2 className="text-[26px] font-bold text-[#1A1A1A] tracking-[-0.01em]">
              {t.panelsTitle}
            </h2>
            <p className="font-sans text-[15.5px] leading-[1.75] text-[#555555]">
              {t.panelsBody(c.name)}
            </p>
            <ul className="flex flex-col gap-2.5">
              {t.panels.map((panel) => (
                <li key={panel} className="font-sans text-[15px] leading-[1.7] text-[#555555]">
                  — {panel}
                </li>
              ))}
            </ul>
          </section>

          {/* Platform-only facts */}
          <section className="flex flex-col gap-5">
            <h2 className="text-[26px] font-bold text-[#1A1A1A] tracking-[-0.01em]">
              {t.onlyTitle(p.displayName)}
            </h2>
            <div className="flex flex-col gap-6">
              {platformAngle.only.map((item) => (
                <div key={item.title} className="flex flex-col gap-1.5">
                  <h3 className="font-sans text-[15.5px] font-semibold text-[#1A1A1A]">
                    {item.title}
                  </h3>
                  <p className="font-sans text-[15px] leading-[1.75] text-[#555555]">
                    {item.body}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Derived limits */}
          <section className="flex flex-col gap-5">
            <h2 className="text-[26px] font-bold text-[#1A1A1A] tracking-[-0.01em]">
              {t.limitsTitle(p.displayName)}
            </h2>
            <p className="font-sans text-[15.5px] leading-[1.75] text-[#555555]">
              {t.limitsBody(p.textLimit.toLocaleString(isEs ? 'es-ES' : 'en-US'))}
              {p.weightedCounting ? ` ${t.weighted}` : ''}
              {p.derivedTitleLimit ? ` ${t.derivedTitle(p.derivedTitleLimit)}` : ''}
            </p>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse font-sans text-[14.5px]">
                <thead>
                  <tr className="border-b border-[#EAE7E0] text-left text-[#A8A29B]">
                    <th className="py-2.5 pr-4 font-medium">{t.colType}</th>
                    <th className="py-2.5 pr-4 font-medium">{t.colFormats}</th>
                    <th className="py-2.5 pr-4 font-medium">{t.colMaxSize}</th>
                    <th className="py-2.5 pr-4 font-medium">{t.colPerPost}</th>
                    <th className="py-2.5 font-medium">{t.colCeiling}</th>
                  </tr>
                </thead>
                <tbody>
                  {p.media.map((row) => (
                    <tr key={row.type} className="border-b border-[#F0EDE7] text-[#555555]">
                      <td className="py-2.5 pr-4 text-[#1A1A1A]">{t.mediaType[row.type]}</td>
                      <td className="py-2.5 pr-4 font-mono text-[13px]">{row.extensions}</td>
                      <td className="py-2.5 pr-4">{row.maxSize}</td>
                      <td className="py-2.5 pr-4">{row.maxItems}</td>
                      <td className="py-2.5">{row.ceiling || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="flex flex-col gap-2 font-sans text-[14.5px] leading-[1.7] text-[#666666]">
              <li>— {t.maxTotal(p.maxTotalItems)}</li>
              <li>
                —{' '}
                {p.canMixImageAndVideo ? t.mixImageVideoYes : t.mixImageVideoNo}
              </li>
              {p.media.some((m) => m.type === 'document') ? (
                <li>
                  —{' '}
                  {p.canMixDocumentWithMedia ? t.mixDocYes : t.mixDocNo}
                </li>
              ) : null}
            </ul>
            <p className="font-sans text-[13.5px] leading-[1.7] text-[#8C867E]">
              {t.limitsSource}
            </p>
          </section>

          {/* FAQ */}
          <section className="flex flex-col gap-5">
            <h2 className="text-[26px] font-bold text-[#1A1A1A] tracking-[-0.01em]">
              {t.faqTitle}
            </h2>
            <dl className="flex flex-col gap-6">
              {faq.map((item) => (
                <div key={item.question} className="flex flex-col gap-1.5">
                  <dt className="font-sans text-[15.5px] font-semibold text-[#1A1A1A]">
                    {item.question}
                  </dt>
                  <dd className="font-sans text-[15px] leading-[1.75] text-[#555555]">
                    {item.answer}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          {/* Onward links */}
          <section className="flex flex-wrap gap-3 border-t border-[#EAE7E0] pt-8">
            <Link
              href={`/docs/mcp/${client}` as never}
              className="inline-flex items-center rounded-lg border border-[#EAE7E0] bg-white px-5 py-3 font-sans text-[14px] font-medium text-[#1A1A1A] hover:border-[#A8A29B] transition-colors"
            >
              {t.linkClientDocs(c.name)}
            </Link>
            <Link
              href={`/socials/${platform}` as never}
              className="inline-flex items-center rounded-lg border border-[#EAE7E0] bg-white px-5 py-3 font-sans text-[14px] font-medium text-[#1A1A1A] hover:border-[#A8A29B] transition-colors"
            >
              {t.linkPlatform(p.displayName)}
            </Link>
            <Link
              href="/skills"
              className="inline-flex items-center rounded-lg border border-[#EAE7E0] bg-white px-5 py-3 font-sans text-[14px] font-medium text-[#1A1A1A] hover:border-[#A8A29B] transition-colors"
            >
              {t.linkSkills}
            </Link>
          </section>
        </div>
      </main>

      <StructuredData
        data={[
          breadcrumbStructuredData([
            { name: 'Antwork', url: `${siteConfig.url}${localePath}` },
            { name: t.eyebrow, url: `${siteConfig.url}${localePath}/automate/${client}` },
            { name: title, url: `${siteConfig.url}${localePath}/automate/${client}/${platform}` },
          ]),
          faqStructuredData(faq),
        ]}
      />
    </>
  )
}

/* -------------------------------------------------------------------------- */
/* Locale-static chrome                                                        */
/* -------------------------------------------------------------------------- */

const LABELS = {
  en: {
    eyebrow: 'Automate',
    quickStart: 'Connect it',
    promptsTitle: (p: string) => `What you can say once ${p} is connected`,
    panelsTitle: 'You see it before it goes out',
    panelsBody: (c: string) =>
      `Antwork does not answer with a wall of text. It renders real, clickable panels inside ${c} — the same interface you would get in a dashboard, in the conversation you are already in. No other social tool does this.`,
    panels: [
      'A post card with the draft, editable in place, with the publish and schedule buttons on it',
      'A month calendar of everything scheduled across every connected account',
      'Your media library as a thumbnail grid you can attach from',
      'A connections panel with a Connect button per platform',
      'A table of recent posts you can click into',
    ],
    onlyTitle: (p: string) => `What is different about ${p}`,
    limitsTitle: (p: string) => `${p} limits, as the server enforces them`,
    limitsBody: (n: string) =>
      `Posts are capped at ${n} characters, and the cap is enforced when you schedule or publish, not silently truncated.`,
    weighted: 'X counts weighted rather than by character: every URL counts as 23 regardless of length, and non-Latin characters count double.',
    derivedTitle: (n: number) =>
      `Note that the first ${n} characters of the body also become the video title.`,
    colType: 'Type',
    colFormats: 'Formats',
    colMaxSize: 'Max size',
    colPerPost: 'Per post',
    colCeiling: 'Ceiling',
    mediaType: { image: 'Image', gif: 'GIF', video: 'Video', document: 'Document' },
    maxTotal: (n: number) => `${n} media items per post, in total.`,
    mixImageVideoYes: 'Images and video can share a post.',
    mixImageVideoNo: 'Images and video can never share a post. Ask for both and it has to be split into two.',
    mixDocYes: 'A document can be attached alongside images.',
    mixDocNo: 'A document cannot be attached alongside other media.',
    limitsSource:
      'These numbers are read at build time from the same rules file the publishers validate against, so this page cannot claim a limit the server does not enforce.',
    faqTitle: 'Questions',
    linkClientDocs: (c: string) => `Full ${c} setup`,
    linkPlatform: (p: string) => `Antwork for ${p}`,
    linkSkills: 'Open-source agent skills',
  },
  es: {
    eyebrow: 'Automatiza',
    quickStart: 'Conéctalo',
    promptsTitle: (p: string) => `Qué puedes pedir una vez conectado ${p}`,
    panelsTitle: 'Lo ves antes de que salga',
    panelsBody: (c: string) =>
      `Antwork no responde con un muro de texto. Renderiza paneles reales en los que puedes hacer clic dentro de ${c}: la misma interfaz que tendrías en un panel de control, en la conversación en la que ya estás. Ninguna otra herramienta social hace esto.`,
    panels: [
      'Una tarjeta con el borrador, editable ahí mismo, con los botones de publicar y programar',
      'Un calendario mensual con todo lo programado en todas las cuentas conectadas',
      'Tu biblioteca de medios como cuadrícula desde la que adjuntar',
      'Un panel de conexiones con un botón Conectar por plataforma',
      'Una tabla de publicaciones recientes en la que puedes entrar',
    ],
    onlyTitle: (p: string) => `Qué tiene ${p} de distinto`,
    limitsTitle: (p: string) => `Límites de ${p}, tal y como los aplica el servidor`,
    limitsBody: (n: string) =>
      `Las publicaciones tienen un tope de ${n} caracteres, y se aplica al programar o publicar: no se recorta en silencio.`,
    weighted: 'X cuenta con pesos en vez de por carácter: cada URL cuenta como 23 sin importar su longitud, y los caracteres no latinos cuentan doble.',
    derivedTitle: (n: number) =>
      `Ten en cuenta que los primeros ${n} caracteres del cuerpo se convierten además en el título del vídeo.`,
    colType: 'Tipo',
    colFormats: 'Formatos',
    colMaxSize: 'Tamaño máx.',
    colPerPost: 'Por post',
    colCeiling: 'Tope',
    mediaType: { image: 'Imagen', gif: 'GIF', video: 'Vídeo', document: 'Documento' },
    maxTotal: (n: number) => `${n} elementos multimedia por publicación, en total.`,
    mixImageVideoYes: 'Imágenes y vídeo pueden ir en la misma publicación.',
    mixImageVideoNo: 'Imágenes y vídeo nunca pueden ir en la misma publicación. Si pides ambos hay que dividirlo en dos.',
    mixDocYes: 'Un documento se puede adjuntar junto a imágenes.',
    mixDocNo: 'Un documento no se puede adjuntar junto a otros medios.',
    limitsSource:
      'Estos números se leen en tiempo de compilación del mismo archivo de reglas contra el que validan los publicadores, así que esta página no puede afirmar un límite que el servidor no aplique.',
    faqTitle: 'Preguntas',
    linkClientDocs: (c: string) => `Configuración completa de ${c}`,
    linkPlatform: (p: string) => `Antwork para ${p}`,
    linkSkills: 'Skills de agente de código abierto',
  },
} as const

function buildFaq(
  l: AutomationLocale,
  clientName: string,
  platformName: string,
  textLimit: number
): { question: string; answer: string }[] {
  if (l === 'es') {
    return [
      {
        question: `¿Necesito una clave de API para conectar ${clientName}?`,
        answer:
          'No. Antwork se conecta por OAuth: apruebas una pantalla de consentimiento en el navegador y ya está. No hay ninguna clave que generar ni que pegar en una URL, que es como la mayoría de servidores MCP de redes sociales lo resuelven.',
      },
      {
        question: '¿Necesito una cuenta de pago?',
        answer:
          'No. El plan gratuito cubre un espacio de trabajo, dos cuentas conectadas y 20 publicaciones por ciclo, y el acceso por MCP no está limitado por plan.',
      },
      {
        question: `¿Publica ${clientName} sin que yo lo vea?`,
        answer: `No, salvo que se lo pidas. Crear un borrador y publicarlo son dos pasos distintos: el agente redacta, te muestra la tarjeta y solo publica cuando se lo confirmas.`,
      },
      {
        question: `¿Suena el texto a IA?`,
        answer: `Antwork aprende un perfil de voz por cada cuenta conectada leyendo lo que ya has publicado en ella, y el agente redacta desde ese perfil. En ${platformName} eso incluye la longitud que el formato premia, hasta ${textLimit.toLocaleString('es-ES')} caracteres.`,
      },
    ]
  }
  return [
    {
      question: `Do I need an API key to connect ${clientName}?`,
      answer:
        'No. Antwork connects over OAuth — you approve a consent screen in the browser and you are done. There is no key to generate or paste into a URL, which is how most social MCP servers handle it.',
    },
    {
      question: 'Do I need a paid account?',
      answer:
        'No. The free tier covers one workspace, two connected accounts and 20 posts per cycle, and there is no plan gate on MCP access.',
    },
    {
      question: `Will ${clientName} post without showing me first?`,
      answer:
        'Not unless you ask it to. Drafting and publishing are two separate steps: the agent writes, renders the post card, and only publishes when you confirm.',
    },
    {
      question: 'Does the writing sound like AI?',
      answer: `Antwork learns a voice profile per connected account by reading what you have already published there, and the agent drafts from that profile. On ${platformName} that includes writing to the length the format rewards, up to ${textLimit.toLocaleString('en-US')} characters.`,
    },
  ]
}
