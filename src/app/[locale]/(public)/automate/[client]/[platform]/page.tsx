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
import Image from 'next/image'
import { StructuredData } from '@/components/seo/structured-data'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { raisedClass, raisedCardClass } from '@/components/ui/raised-button'
import { ArrowRight, Check, Info } from 'lucide-react'
import {
  AUTOMATION_MATRIX,
  CLIENT_ANGLE,
  PLATFORM_ANGLE,
  getClientFacts,
  getClientMark,
  getPlatformFacts,
  getPlatformMark,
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

  const sampleDraft = t.sampleDraft(p.displayName)
  const sectionIds = sectionIdsFor(clientAngle.rendersPanels)
  const clientMark = getClientMark(client)
  const platformMark = getPlatformMark(platform)

  return (
    // Header and footer are not decoration here: this page shipped without
    // either, which left it outside the site's link graph entirely — no inbound
    // links and no outbound ones beyond its own three pills.
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />

      {/* Hero. Asymmetric on purpose: the headline carries the query this page
          exists to answer, and the install line sits beside it rather than
          below, because "one command" is the whole pitch. */}
      <section className="px-6 md:px-12 lg:px-[72px] pt-14 md:pt-20">
        <div className="flex items-baseline gap-4 mb-7">
          <span className="font-mono text-[12px] font-bold tracking-[0.28em] text-[#FF6D1F] uppercase">
            {t.eyebrow}
          </span>
          <span className="grow h-px bg-[#EAE7E0]" />
          <span className="font-mono text-[12px] tracking-[0.1em] text-[#A8A29B] hidden sm:inline">
            {client} &nbsp;×&nbsp; {platform}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
          <div className="lg:col-span-7 flex flex-col gap-6">
            {/* The intersection, drawn. This page exists because two things
                meet on it, and until now the only thing saying so was a mono
                line of slugs. */}
            <div className="flex items-center gap-4">
              <Mark mark={clientMark} label={c.name} />
              <span
                className="font-mono text-[20px] text-[#FF6D1F] leading-none"
                aria-hidden="true"
              >
                ×
              </span>
              <Mark mark={platformMark} label={p.displayName} />
            </div>
            <h1 className="text-[42px] md:text-[62px] lg:text-[78px] font-extrabold tracking-[-0.035em] leading-[0.98]">
              {t.h1Lead(p.displayName)}{' '}
              <span className="text-[#FF6D1F]">{c.name}</span>
            </h1>
            <p className="font-sans text-[17px] md:text-[20px] leading-[1.55] text-[#333333] max-w-[36ch]">
              {platformAngle.lede}
            </p>
          </div>

          <div className="lg:col-span-5 flex flex-col gap-5">
            <InstallBlock facts={c} labels={t} />
            <div className="flex gap-3 items-start">
              <Check
                aria-hidden="true"
                className="w-[18px] h-[18px] text-[#FF6D1F] shrink-0 mt-0.5"
                strokeWidth={2.2}
              />
              <p className="font-sans text-[14.5px] leading-[1.6] text-[#555555]">
                {clientAngle.lede}
              </p>
            </div>
            {/* The client-side gate, where there is one. Cheaper to read here
                than to discover after following four setup steps. */}
            {clientAngle.prerequisite ? (
              <div className="flex gap-3 items-start bg-[#FAF7F1] border-l-[3px] border-[#FF6D1F] px-4 py-3">
                <Info aria-hidden="true" className="w-4 h-4 text-[#FF6D1F] shrink-0 mt-0.5" strokeWidth={2} />
                <p className="font-sans text-[13.5px] leading-[1.6] text-[#555555]">
                  {clientAngle.prerequisite}
                </p>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {/* Body. The rail is the terminal-ish device that holds the long page
          together; it is desktop-only because on a phone it would cost a
          screenful before any content. */}
      <div className="px-6 md:px-12 lg:px-[72px] pt-16 md:pt-24 grid grid-cols-1 lg:grid-cols-[172px_minmax(0,1fr)] lg:gap-[72px]">
        <aside className="hidden lg:flex flex-col gap-3.5 font-mono text-[11px] tracking-[0.12em] uppercase sticky top-24 self-start">
          <span className="text-[#A8A29B]">{t.railTitle}</span>
          <span className="h-px bg-[#EAE7E0]" />
          {sectionIds.map((id, i) => (
            <a
              key={id}
              href={`#${id}`}
              className="text-[#A8A29B] hover:text-[#1A1A1A] transition-colors"
            >
              {String(i + 1).padStart(2, '0')} &nbsp;{t.rail[id]}
            </a>
          ))}
        </aside>

        <div className="flex flex-col gap-20 md:gap-24">
          {/* Quick start */}
          <section id="connect" className="flex flex-col gap-7 scroll-mt-24">
            <SectionHead title={t.quickStart} />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {clientAngle.steps.map((step, i) => (
                <div
                  key={step.title}
                  className={raisedCardClass('bg-[#FDFCF9] p-6 flex flex-col gap-3')}
                >
                  <span className="font-mono text-[26px] font-bold text-[#FF6D1F] leading-none">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <span className="font-sans text-[17px] font-semibold">{step.title}</span>
                  <span className="font-sans text-[14.5px] leading-[1.65] text-[#555555]">
                    {step.body}
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* Prompts */}
          <section id="prompts" className="flex flex-col gap-7 scroll-mt-24">
            <SectionHead title={t.promptsTitle(p.displayName)} />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {platformAngle.prompts.map((prompt) => (
                <div
                  key={prompt}
                  className="flex gap-3.5 items-start bg-white border border-[#EAE7E0] border-l-[3px] border-l-[#FF6D1F] px-5 py-5"
                >
                  <span className="font-mono text-[18px] text-[#FF6D1F] leading-[1.3]" aria-hidden="true">
                    ›
                  </span>
                  <span className="font-sans text-[15.5px] leading-[1.6] text-[#333333]">
                    {prompt}
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* The differentiator. Shown rather than described: this is the one
              claim no competitor can make, and five bullets did not carry it.
              Rendered only where the client actually draws the iframes — in a
              terminal or an IDE chat pane it would be describing something the
              reader will never see. */}
          {clientAngle.rendersPanels ? (
          <section id="panels" className="flex flex-col gap-7 scroll-mt-24">
            <SectionHead title={t.panelsTitle} />
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_420px] gap-10 items-start">
              <div className="flex flex-col gap-5">
                <p className="font-sans text-[17px] leading-[1.7] text-[#555555]">
                  {t.panelsBody(c.name)}
                </p>
                <ul className="flex flex-col">
                  {t.panels.map((panel, i) => (
                    <li
                      key={panel}
                      className="flex gap-3.5 py-3.5 border-t border-[#EAE7E0] last:border-b"
                    >
                      <span className="font-mono text-[11px] text-[#FF6D1F] pt-1">
                        {String(i + 1).padStart(2, '0')}
                      </span>
                      <span className="font-sans text-[15px] leading-[1.6] text-[#333333]">
                        {panel}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* A still of the post-card iframe. Not a screenshot: a real
                  render, so it stays honest when the panel changes. */}
              <div className="flex flex-col gap-2.5">
                <span className="font-mono text-[10px] font-bold tracking-[0.22em] text-[#A8A29B] uppercase">
                  {t.renderedInChat}
                </span>
                <div className={raisedCardClass('bg-white overflow-hidden')}>
                  <div className="flex items-center gap-2.5 px-4 py-3.5 border-b border-[#EAE7E0] bg-[#FAF7F1]">
                    <span className="font-sans text-[13.5px] font-semibold">
                      {t.draftLabel(p.displayName)}
                    </span>
                    <span className="ml-auto font-mono text-[11px] text-[#A8A29B]">
                      {sampleDraft.length.toLocaleString(isEs ? 'es-ES' : 'en-US')} /{' '}
                      {p.textLimit.toLocaleString(isEs ? 'es-ES' : 'en-US')}
                    </span>
                  </div>
                  <p className="px-4 py-4 font-sans text-[14px] leading-[1.7] text-[#333333] whitespace-pre-line">
                    {sampleDraft}
                  </p>
                  <div className="flex items-center gap-2.5 px-4 py-3.5 border-t border-[#EAE7E0]">
                    <span className={raisedClass('primary', 'px-4 py-2 font-sans text-[13px] font-semibold')}>
                      {t.publishBtn}
                    </span>
                    <span className={raisedClass('neutral', 'px-4 py-2 font-sans text-[13px] font-semibold')}>
                      {t.scheduleBtn}
                    </span>
                    <span className="ml-auto font-mono text-[11px] text-[#A8A29B]">
                      {t.editInPlace}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </section>
          ) : null}

          {/* Platform-only facts */}
          <section id="only" className="flex flex-col gap-7 scroll-mt-24">
            <SectionHead title={t.onlyTitle(p.displayName)} />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {platformAngle.only.map((item) => (
                <div
                  key={item.title}
                  className={raisedCardClass('bg-[#FDFCF9] p-6 md:p-7 flex flex-col gap-3')}
                >
                  <span className="font-mono text-[10px] font-bold tracking-[0.22em] text-[#FF6D1F] uppercase">
                    {t.onlyHere}
                  </span>
                  <h3 className="text-[20px] font-bold tracking-[-0.015em]">{item.title}</h3>
                  <p className="font-sans text-[15px] leading-[1.65] text-[#555555]">{item.body}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Derived limits */}
          <section id="limits" className="flex flex-col gap-7 scroll-mt-24">
            <SectionHead title={t.limitsTitle(p.displayName)} />

            <div className="grid grid-cols-2 md:grid-cols-3 border-[1.5px] border-[#1A1A1A] bg-white">
              <Stat
                label={t.statChars}
                value={p.textLimit.toLocaleString(isEs ? 'es-ES' : 'en-US')}
                className="border-r border-[#EAE7E0]"
              />
              <Stat
                label={t.statMedia}
                value={String(p.maxTotalItems)}
                className="md:border-r border-[#EAE7E0]"
              />
              <Stat
                label={t.statCounting}
                value={p.weightedCounting ? t.countingWeighted : t.countingCodePoints}
                className="col-span-2 md:col-span-1 border-t md:border-t-0 border-[#EAE7E0]"
              />
            </div>

            {/* The prose the stat strip cannot carry. `weighted` explains what
                the COUNTING cell means, and `derivedTitle` is the only place
                YouTube's title-from-body rule appears at all — both were lost
                for a moment when this section became a stat strip. */}
            <p className="font-sans text-[15.5px] leading-[1.75] text-[#555555]">
              {t.limitsBody(p.textLimit.toLocaleString(isEs ? 'es-ES' : 'en-US'))}
              {p.weightedCounting ? ` ${t.weighted}` : ''}
              {p.derivedTitleLimit ? ` ${t.derivedTitle(p.derivedTitleLimit)}` : ''}
            </p>

            {/* Desktop: one ruled table. Phone: a card per media type — five
                columns cannot survive 390px and a scroller hides the ceiling. */}
            <div className="hidden md:block font-mono text-[13px]">
              <div className="grid grid-cols-[130px_minmax(0,1.4fr)_110px_110px_minmax(0,1.6fr)] py-3 border-b-[1.5px] border-[#1A1A1A] font-sans text-[10px] font-bold tracking-[0.2em] text-[#A8A29B] uppercase">
                <span>{t.colType}</span>
                <span>{t.colFormats}</span>
                <span>{t.colMaxSize}</span>
                <span>{t.colPerPost}</span>
                <span>{t.colCeiling}</span>
              </div>
              {p.media.map((row) => (
                <div
                  key={row.type}
                  className="grid grid-cols-[130px_minmax(0,1.4fr)_110px_110px_minmax(0,1.6fr)] py-4 border-b border-[#EAE7E0] items-center"
                >
                  <span className="font-sans text-[15px] font-semibold text-[#1A1A1A]">
                    {t.mediaType[row.type]}
                  </span>
                  <span className="text-[#555555]">{row.extensions}</span>
                  <span>{row.maxSize}</span>
                  <span>{row.maxItems}</span>
                  <span className="text-[#555555]">{row.ceiling || '—'}</span>
                </div>
              ))}
            </div>

            <div className="md:hidden flex flex-col gap-3">
              {p.media.map((row) => (
                <div key={row.type} className="border border-[#EAE7E0] bg-white px-4 py-4 flex flex-col gap-2.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-sans text-[16px] font-bold">{t.mediaType[row.type]}</span>
                    <span className="font-mono text-[12px] text-[#555555]">{row.extensions}</span>
                  </div>
                  <dl className="flex flex-col gap-1.5 font-mono text-[12px]">
                    <div className="flex justify-between border-t border-[#EAE7E0] pt-1.5">
                      <dt className="text-[#A8A29B] uppercase">{t.colMaxSize}</dt>
                      <dd>{row.maxSize}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#A8A29B] uppercase">{t.colPerPost}</dt>
                      <dd>{row.maxItems}</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-[#A8A29B] uppercase">{t.colCeiling}</dt>
                      <dd className="text-right">{row.ceiling || '—'}</dd>
                    </div>
                  </dl>
                </div>
              ))}
            </div>

            <ul className="flex flex-col gap-2 font-sans text-[14.5px] leading-[1.7] text-[#666666]">
              <li>— {t.maxTotal(p.maxTotalItems)}</li>
              <li>— {p.canMixImageAndVideo ? t.mixImageVideoYes : t.mixImageVideoNo}</li>
              {p.media.some((m) => m.type === 'document') ? (
                <li>— {p.canMixDocumentWithMedia ? t.mixDocYes : t.mixDocNo}</li>
              ) : null}
            </ul>

            <div className="flex gap-3 items-start bg-[#FAF7F1] border-l-[3px] border-[#FF6D1F] px-5 py-4">
              <Info aria-hidden="true" className="w-4 h-4 text-[#FF6D1F] shrink-0 mt-0.5" strokeWidth={2} />
              <p className="font-sans text-[13.5px] leading-[1.6] text-[#555555]">{t.limitsSource}</p>
            </div>
          </section>

          {/* FAQ */}
          <section id="questions" className="flex flex-col gap-7 scroll-mt-24">
            <SectionHead title={t.faqTitle} />
            <dl className="flex flex-col">
              {faq.map((item) => (
                <div
                  key={item.question}
                  className="grid grid-cols-1 md:grid-cols-[300px_minmax(0,1fr)] gap-2 md:gap-10 py-6 border-t border-[#EAE7E0] last:border-b"
                >
                  <dt className="font-sans text-[17px] font-semibold tracking-[-0.01em]">
                    {item.question}
                  </dt>
                  <dd className="font-sans text-[15.5px] leading-[1.7] text-[#555555]">
                    {item.answer}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </div>

      {/* Onward links */}
      <section className="px-6 md:px-12 lg:px-[72px] pt-20 md:pt-24">
        <div className="flex items-center gap-4 mb-6">
          <span className="font-mono text-[11px] font-bold tracking-[0.24em] text-[#A8A29B] uppercase">
            {t.keepGoing}
          </span>
          <span className="grow h-px bg-[#EAE7E0]" />
        </div>
        <div className="flex flex-wrap gap-3.5">
          {/* Up-link to the hub. Postiz's equivalent leaf pages have no path
              back to their agent hub at all, which strands them one click from
              the rest of the cluster. */}
          <OnwardLink href="/automate" label={t.linkIndex} />
          <OnwardLink href={`/automate/${client}`} label={t.linkHub(c.name)} />
          <OnwardLink href={`/docs/mcp/${client}`} label={t.linkClientDocs(c.name)} />
          <OnwardLink href={`/socials/${platform}`} label={t.linkPlatform(p.displayName)} />
          <OnwardLink href="/skills" label={t.linkSkills} />
        </div>
      </section>

      {/* Closing CTA */}
      <section className="px-6 md:px-12 lg:px-[72px] pt-20 md:pt-24 pb-20 md:pb-24">
        <div className="bg-[#1A1A1A] text-[#FDFCF9] px-8 md:px-14 py-12 md:py-14 flex flex-col md:flex-row md:items-center justify-between gap-8">
          <div className="flex flex-col gap-3 max-w-[640px]">
            <h2 className="text-[30px] md:text-[42px] font-bold tracking-[-0.03em] leading-[1.05]">
              {t.ctaTitle(c.name)}
            </h2>
            <p className="font-sans text-[16px] leading-[1.6] text-[#FDFCF9]/70">
              {t.ctaBody(p.displayName)}
            </p>
          </div>
          <Link
            href="/connect"
            className={raisedClass(
              'primary',
              'shrink-0 gap-2.5 px-7 py-4 font-sans text-[16px] font-semibold border-[#FDFCF9]'
            )}
          >
            {t.ctaButton}
            <ArrowRight aria-hidden="true" className="w-4 h-4" strokeWidth={2.5} />
          </Link>
        </div>
      </section>

      <LandingFooter />

      <StructuredData
        data={[
          breadcrumbStructuredData([
            { name: 'Antwork', url: `${siteConfig.url}${localePath}` },
            { name: t.eyebrow, url: `${siteConfig.url}${localePath}/automate` },
            { name: c.name, url: `${siteConfig.url}${localePath}/automate/${client}` },
            { name: title, url: `${siteConfig.url}${localePath}/automate/${client}/${platform}` },
          ]),
          faqStructuredData(faq),
        ]}
      />
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Page-local pieces                                                           */
/* -------------------------------------------------------------------------- */

type SectionId = 'connect' | 'prompts' | 'panels' | 'only' | 'limits' | 'questions'

/**
 * The rail must list what the page actually renders. The panels section is
 * conditional, so a static list would number the rail wrong on every client
 * that does not render Antwork's iframes.
 */
function sectionIdsFor(rendersPanels: boolean): SectionId[] {
  return rendersPanels
    ? ['connect', 'prompts', 'panels', 'only', 'limits', 'questions']
    : ['connect', 'prompts', 'only', 'limits', 'questions']
}

/** Section head: an orange tick over the heading, the cluster's one motif. */
function SectionHead({ title }: { title: string }) {
  return (
    <div className="flex flex-col gap-3.5">
      <span className="w-7 h-0.5 bg-[#FF6D1F]" aria-hidden="true" />
      <h2 className="text-[28px] md:text-[38px] font-bold tracking-[-0.025em] leading-[1.1]">
        {title}
      </h2>
    </div>
  )
}

/**
 * Three install shapes, three renderings.
 *
 * A `command` is a terminal line, a `paste` is a value you copy, and a
 * `deeplink` is a button. Folding the third into the second is what produced a
 * `cursor://...<base64>` string sitting behind a `$` prompt as though it were
 * something to type.
 */
function InstallBlock({
  facts,
  labels,
}: {
  facts: ReturnType<typeof getClientFacts>
  labels: (typeof LABELS)['en'] | (typeof LABELS)['es']
}) {
  if (facts.installKind === 'deeplink') {
    return (
      <div className={raisedCardClass('bg-[#1A1A1A] p-6 flex flex-col gap-4')}>
        <span className="font-mono text-[10px] font-bold tracking-[0.24em] text-[#FF6D1F] uppercase">
          {labels.oneClick}
        </span>
        <a
          href={facts.deeplinkUrl}
          className={raisedClass(
            'primary',
            'self-start gap-2.5 px-5 py-3 font-sans text-[14.5px] font-semibold'
          )}
        >
          {labels.installButton(facts.name)}
          <ArrowRight aria-hidden="true" className="w-3.5 h-3.5" strokeWidth={2.5} />
        </a>
        <span className="font-mono text-[11px] leading-[1.6] text-[#A8A29B]">
          {labels.deeplinkNote}
        </span>
      </div>
    )
  }

  return (
    <div className={raisedCardClass('bg-[#1A1A1A] p-6')}>
      <div className="flex items-center justify-between mb-4">
        <span className="font-mono text-[10px] font-bold tracking-[0.24em] text-[#FF6D1F] uppercase">
          {facts.installKind === 'command' ? labels.oneCommand : labels.onePaste}
        </span>
        <span className="flex gap-1.5" aria-hidden="true">
          <span className="w-[7px] h-[7px] rounded-full bg-[#525252]" />
          <span className="w-[7px] h-[7px] rounded-full bg-[#525252]" />
          <span className="w-[7px] h-[7px] rounded-full bg-[#FF6D1F]" />
        </span>
      </div>
      {/* Wraps rather than scrolls: the command is long enough to clip on a
          desktop card, and a scrollbar inside the hero hides the half of it
          that names the auth mode. */}
      <pre className="font-mono text-[13px] leading-[1.75] text-[#FDFCF9] whitespace-pre-wrap break-all">
        <code>
          {facts.installKind === 'command' ? <span className="text-[#FF6D1F]">$ </span> : null}
          {facts.install}
        </code>
      </pre>
    </div>
  )
}

/**
 * One mark in a bordered tile. Falls back to the first letter of the name so a
 * missing asset leaves a deliberate-looking initial rather than a gap.
 */
function Mark({ mark, label }: { mark: { src: string; invert: boolean } | null; label: string }) {
  return (
    <span
      className="inline-flex items-center justify-center w-[52px] h-[52px] bg-white border-[1.5px] border-[#1A1A1A]"
      title={label}
    >
      {mark ? (
        <Image
          src={mark.src}
          alt=""
          aria-hidden
          width={26}
          height={26}
          className={`w-[26px] h-[26px] object-contain ${mark.invert ? 'brightness-0' : ''}`}
        />
      ) : (
        <span className="font-mono text-[18px] font-bold text-[#1A1A1A]">{label.charAt(0)}</span>
      )}
    </span>
  )
}

function Stat({
  label,
  value,
  className,
}: {
  label: string
  value: string
  className?: string
}) {
  return (
    <div className={`px-6 py-5 flex flex-col gap-1.5 ${className ?? ''}`}>
      <span className="font-mono text-[10px] font-bold tracking-[0.2em] text-[#A8A29B] uppercase">
        {label}
      </span>
      <span className="text-[26px] md:text-[34px] font-bold tracking-[-0.03em] leading-none">
        {value}
      </span>
    </div>
  )
}

function OnwardLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href as never}
      className={raisedClass('neutral', 'gap-2.5 px-5 py-3.5 font-sans text-[14.5px] font-medium')}
    >
      {label}
      <ArrowRight aria-hidden="true" className="w-3.5 h-3.5 text-[#FF6D1F]" strokeWidth={2.5} />
    </Link>
  )
}

/* -------------------------------------------------------------------------- */
/* Locale-static chrome                                                        */
/* -------------------------------------------------------------------------- */

const LABELS = {
  en: {
    eyebrow: 'Automate',
    h1Lead: (p: string) => `Automate ${p} with`,
    oneCommand: 'One command',
    onePaste: 'One value to paste',
    oneClick: 'One click',
    installButton: (c: string) => `Add to ${c}`,
    deeplinkNote: 'the server name and URL travel inside the link',
    railTitle: 'On this page',
    rail: {
      connect: 'Connect',
      prompts: 'Prompts',
      panels: 'Panels',
      only: 'Only here',
      limits: 'Limits',
      questions: 'Questions',
    },
    renderedInChat: 'Rendered in the chat',
    draftLabel: (p: string) => `Draft · ${p}`,
    publishBtn: 'Publish',
    scheduleBtn: 'Schedule',
    editInPlace: 'edit in place',
    // Illustrative, and deliberately about a real thing that happened rather
    // than lorem: the panel is the product, so a hollow draft undersells it.
    sampleDraft: (p: string) =>
      `Shipped something small this week that fixed a big thing. Our token refresh ran daily but checked ${p} against a five minute expiry window, so it could only ever catch a token that happened to die inside those five minutes.\n\nIt never did. Accounts just went quiet.`,
    onlyHere: 'Only here',
    statChars: 'Max characters',
    statMedia: 'Media per post',
    statCounting: 'Counting',
    countingWeighted: 'weighted',
    countingCodePoints: 'code points',
    keepGoing: 'Keep going',
    ctaTitle: (c: string) => `Never leave ${c} to post again.`,
    ctaBody: (p: string) =>
      `One command, one consent screen, and ${p} is something you can just ask for.`,
    ctaButton: 'Connect your AI',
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
    linkIndex: 'All agents',
    linkHub: (c: string) => `All platforms for ${c}`,
    linkClientDocs: (c: string) => `Full ${c} setup`,
    linkPlatform: (p: string) => `Antwork for ${p}`,
    linkSkills: 'Open-source agent skills',
  },
  es: {
    eyebrow: 'Automatiza',
    h1Lead: (p: string) => `Automatiza ${p} con`,
    oneCommand: 'Un comando',
    onePaste: 'Un valor que pegar',
    oneClick: 'Un clic',
    installButton: (c: string) => `Añadir a ${c}`,
    deeplinkNote: 'el nombre del servidor y la URL van dentro del enlace',
    railTitle: 'En esta página',
    rail: {
      connect: 'Conectar',
      prompts: 'Prompts',
      panels: 'Paneles',
      only: 'Solo aquí',
      limits: 'Límites',
      questions: 'Preguntas',
    },
    renderedInChat: 'Renderizado en el chat',
    draftLabel: (p: string) => `Borrador · ${p}`,
    publishBtn: 'Publicar',
    scheduleBtn: 'Programar',
    editInPlace: 'editar ahí mismo',
    sampleDraft: (p: string) =>
      `Esta semana lancé algo pequeño que arreglaba algo grande. Nuestro refresco de tokens corría a diario pero comprobaba ${p} contra una ventana de caducidad de cinco minutos, así que solo podía pillar un token que muriera justo dentro de esos cinco minutos.\n\nNunca pasó. Las cuentas simplemente se quedaban mudas.`,
    onlyHere: 'Solo aquí',
    statChars: 'Caracteres máx.',
    statMedia: 'Medios por post',
    statCounting: 'Recuento',
    countingWeighted: 'con pesos',
    countingCodePoints: 'code points',
    keepGoing: 'Sigue',
    ctaTitle: (c: string) => `No vuelvas a salir de ${c} para publicar.`,
    ctaBody: (p: string) =>
      `Un comando, una pantalla de consentimiento, y ${p} pasa a ser algo que simplemente pides.`,
    ctaButton: 'Conecta tu IA',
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
    linkIndex: 'Todos los agentes',
    linkHub: (c: string) => `Todas las plataformas de ${c}`,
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
