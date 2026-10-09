import React from 'react'
import { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { setRequestLocale } from 'next-intl/server'
import {
  generatePageMetadata,
  faqStructuredData,
  breadcrumbStructuredData,
  siteConfig,
} from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { raisedClass } from '@/components/ui/raised-button'
import {
  AutomateHero,
  ClosingCta,
  ContextBar,
  GUTTER,
  InstallBlock,
  Mark,
  OnwardLinks,
  SectionHead,
} from '@/components/automate/automate-chrome'
import { cn } from '@/lib/utils'
import { resolveClientAngle } from '@/lib/client-angle-server'
import { Link } from '@/i18n/routing'
import { Check, Info, Smartphone } from 'lucide-react'
import { CopyButton } from '@/components/docs/copy-button'
import {
  automationSlug,
  clientFromSlug,
  AUTOMATION_LEAF_PAGES,
  PLATFORM_ANGLE,
  getClientFacts,
  getClientMark,
  getPlatformFacts,
  getPlatformMark,
  hasAutomationLeafPage,
  leafAngle,
  type AutomationLocale,
  type LeafAngle,
} from '@/lib/automation-pages'
import { ANTWORK_MCP_URL, type McpClientId } from '@/lib/mcp-install'
import {
  walkthroughVideoSrc,
  walkthroughVideoStructuredData,
} from '@/components/video/walkthrough-video'
import { SyncedStepsGuide } from '@/components/video/synced-steps-guide'
import { GUIDE_LABELS } from '@/components/automate/guide-labels'
import type { Platform } from '@/lib/platforms/common/text-validations'

export const revalidate = 3600

/**
 * Nothing outside `AUTOMATION_LEAF_PAGES` renders. There were 64 pairs here and
 * there are now 5; without this, a delisted pair would still build on demand
 * and quietly undo the consolidation.
 */
export const dynamicParams = false

/**
 * `/automate/<client>/<platform>` — the intent these pages catch is
 * "connect Claude to LinkedIn" or "post to Instagram from ChatGPT", which
 * neither `/docs/mcp/<client>` nor `/socials/<platform>` answers.
 *
 * Five pairs, not the old cross product. `AUTOMATION_LEAF_PAGES` carries the
 * search volume that justifies each one and the reason the rest became
 * redirects to their client hub; `LEAF_ANGLE` carries what each page says,
 * because the answer to "can ChatGPT post to LinkedIn" is not the answer to
 * "can Claude".
 *
 * Every number on the page is read from `platform-rules.json` at build time
 * through the same accessors the publishers use, so the page cannot claim a
 * limit the server does not enforce. See the header of `automation-pages.ts`.
 */

const LOCALES: AutomationLocale[] = ['en', 'es']

export async function generateStaticParams() {
  return LOCALES.flatMap((locale) =>
    AUTOMATION_LEAF_PAGES.map(({ client, platform }) => ({ locale, client: automationSlug(client), platform }))
  )
}

type PageParams = { locale: string; client: string; platform: string }

export async function generateMetadata({
  params,
}: {
  params: Promise<PageParams>
}): Promise<Metadata> {
  const { locale, client: segment, platform } = await params
  // The URL carries the slug (`claude`); everything below keys on the client id.
  const client = clientFromSlug(segment) ?? ''
  const slug = automationSlug(client)
  setRequestLocale(locale)
  if (!hasAutomationLeafPage(client, platform)) return {}

  const leaf = leafAngle(client, platform, locale === 'es' ? 'es' : 'en')
  if (!leaf) return {}

  // Titled for the question people actually type, per pair. The old shared
  // title led with "Automate", which is not how the question is asked; then
  // "Connect <client> to <platform>", which fit one client's phrasing only.
  const { title, description } = leaf

  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'

  return generatePageMetadata({
    locale,
    title,
    description,
    type: 'docs',
    path: `/automate/${slug}/${platform}`,
    noIndex: isDev,
  })
}

export default async function Page({ params }: { params: Promise<PageParams> }) {
  const { locale, client: segment, platform } = await params
  // The URL carries the slug (`claude`); everything below keys on the client id.
  const client = clientFromSlug(segment) ?? ''
  const slug = automationSlug(client)
  setRequestLocale(locale)

  if (!hasAutomationLeafPage(client, platform)) {
    notFound()
  }

  const isEs = locale === 'es'
  const l: AutomationLocale = isEs ? 'es' : 'en'
  const localePath = isEs ? '/es' : ''

  const c = getClientFacts(client as McpClientId)
  const p = getPlatformFacts(platform as Platform, l)
  const clientAngle = await resolveClientAngle(client, l)
  const platformAngle = PLATFORM_ANGLE[platform][l]
  // `hasAutomationLeafPage` passed, and a test pins a LEAF_ANGLE entry to every
  // leaf, so this is present; the guard only narrows the type.
  const leaf = leafAngle(client, platform, l) as LeafAngle
  const t = LABELS[l]

  const title = leaf.h1.filter(Boolean).join(' ')

  const faq = buildFaq(l, c.name, p.displayName, p.textLimit, leaf)
  const guide = clientAngle.video?.chapters && clientAngle.guideSteps ? clientAngle.video : null

  const sampleDraft = t.sampleDraft(p.displayName)
  const clientMark = getClientMark(client)
  const platformMark = getPlatformMark(platform)

  return (
    // Header and footer are not decoration here: this page shipped without
    // either, which left it outside the site's link graph entirely — no inbound
    // links and no outbound ones beyond its own three pills.
    <div className="bg-paper text-ink min-h-screen">
      <LandingHeader />

      <ContextBar
        crumbs={[
          { label: 'Antwork', href: '/' },
          { label: t.eyebrow, href: '/automate' },
          { label: c.name, href: `/automate/${slug}` },
          { label: p.displayName },
        ]}
      />

      {/* Hero. The H1 is the query, the subhead what the connection gets
          you, the pills the yes/no answers a searcher arrives with, and the
          right-hand side the proof: what the post actually looks like in the
          chat. Built from the 2026-10-09 design ("Page - Automate (Claude ×
          Instagram) v2" in antwork.pen). */}
      <AutomateHero
        eyebrow={t.heroEyebrow(c.name, p.displayName)}
        title={
          <>
            {leaf.h1[0]} <span className="text-flame">{leaf.h1[1]}</span>
            {leaf.h1[2] ? ` ${leaf.h1[2]}` : null}
          </>
        }
        lede={leaf.subhead}
        answers={t.answers(client)}
        mark={
          <div className="flex items-center gap-3">
            <Mark mark={clientMark} label={c.name} size="lg" />
            <span className="font-mono text-[17px] text-flame leading-none" aria-hidden="true">
              ×
            </span>
            <Mark mark={platformMark} label={p.displayName} size="lg" />
          </div>
        }
        cta={{
          href: '/login',
          label: t.ctaButton(c.name, p.displayName),
          secondary: { href: '#connect', label: guide ? t.watchSetup : t.seeSetup },
        }}
        aside={
          clientAngle.rendersPanels ? (
            <PostCardStill
              t={t}
              platformName={p.displayName}
              textLimit={p.textLimit}
              sampleDraft={sampleDraft}
              isEs={isEs}
            />
          ) : (
            <InstallBlock facts={c} labels={t} />
          )
        }
      />

      {/* The extractable answer, and the first prose after the hero on
          purpose. An AI Overview or a ChatGPT answer lifts a passage and reuses
          it away from the page, so this one repeats every entity it depends on
          by name and carries no pronoun pointing outside itself. The facts
          beside it answer the objections that come with the query. */}
      <section className={cn(GUTTER, 'pt-10 md:pt-12')}>
        <div className="flex flex-col lg:flex-row gap-7 lg:gap-10 p-6 md:p-8 bg-paper border-[1.5px] border-ink rounded-[6px] shadow-[0_4px_0_0_theme(colors.lift)]">
          <div className="flex-1 min-w-0 flex flex-col gap-3">
            <span className="font-mono text-[10px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
              {t.shortAnswer}
            </span>
            <h2 className="font-ibm-plex text-[22px] md:text-[24px] font-bold leading-tight text-ink">
              {t.shortQuestion(c.name, p.displayName)}
            </h2>
            <p className="font-sans text-[16px] leading-[27px] text-ink-soft">{leaf.answer}</p>
            {platformAngle.compareLink ? (
              <Link
                href={platformAngle.compareLink.href}
                className="font-sans text-[14px] leading-[22px] text-ink underline decoration-flame underline-offset-4 hover:text-flame transition-colors"
              >
                {platformAngle.compareLink.label}
              </Link>
            ) : null}
            {/* Visible, not only in the JSON-LD: a setup guide is only worth
                following if it is current, and the reader cannot see a meta tag. */}
            <span className="font-mono text-[10.5px] text-ink-muted">
              {t.updated(formatUpdated(leaf.updated, l))}
            </span>
          </div>
          <ul className="lg:w-[340px] shrink-0 flex flex-col gap-4 lg:pl-8 lg:border-l border-rule">
            {[...(platformAngle.keyFacts ?? []), t.approvalFact].map((fact) => (
              <li key={fact.title} className="flex gap-3">
                <Check aria-hidden="true" className="w-4 h-4 shrink-0 mt-[3px] text-flame" strokeWidth={2.5} />
                <span className="flex flex-col gap-0.5">
                  <span className="font-sans text-[14.5px] font-semibold text-ink">{fact.title}</span>
                  <span className="font-sans text-[13.5px] leading-[21px] text-ink-soft">{fact.body}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Body. The rail is the device that holds the long page together; it is
          desktop-only because on a phone it would cost a screenful before any
          content. */}
      <div
        className={cn(
          GUTTER,
          'pt-10 md:pt-14 grid grid-cols-1 lg:grid-cols-[204px_minmax(0,1fr)] lg:gap-16'
        )}
      >
        <aside className="hidden lg:flex flex-col gap-3.5 sticky top-24 self-start">
          <span className="font-mono text-[10px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
            {t.railTitle}
          </span>
          <span className="h-px bg-rule" />
          <nav className="flex flex-col gap-px">
            {SECTION_IDS.map((id, i) => (
              <a
                key={id}
                href={`#${id}`}
                className="flex items-center gap-[11px] px-2.5 py-2 rounded-[3px] hover:bg-band transition-colors"
              >
                <span className="shrink-0 font-mono text-[10px] font-semibold tabular-nums text-[#D8D3C9]">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <span className="font-sans text-[13px] leading-[18px] text-ink-soft">
                  {t.rail[id]}
                </span>
              </a>
            ))}
          </nav>
        </aside>

        <div className="flex flex-col gap-12 md:gap-16">
          {/* Setup. The "how" intent, so it comes first. A client with a
              recorded walkthrough gets the steps and the video as one guide:
              the list follows playback and the player stays pinned. The gates
              sit above it, cheaper to read here than to discover after step 3. */}
          <section id="connect" className="flex flex-col gap-5 scroll-mt-24">
            <SectionHead title={t.setupTitle(c.name, p.displayName)} />
            {[clientAngle.prerequisite, platformAngle.prerequisite]
              .filter(Boolean)
              .map((prerequisite) => (
                <div
                  key={prerequisite}
                  className="flex items-start gap-[11px] px-4 py-3.5 bg-flame-tint border-l-[3px] border-flame rounded-[4px]"
                >
                  <Info aria-hidden="true" className="w-[15px] h-[15px] shrink-0 mt-[3px] text-flame" strokeWidth={2} />
                  <p className="font-sans text-[13.5px] leading-[22px] text-ink-soft">{prerequisite}</p>
                </div>
              ))}
            {guide?.chapters && clientAngle.guideSteps ? (
              <SyncedStepsGuide
                video={{ ...guide, chapters: guide.chapters.map((ch) => ch.start) }}
                src={walkthroughVideoSrc(guide.file)}
                steps={clientAngle.guideSteps}
                locale={l}
                copyValue={ANTWORK_MCP_URL}
                labels={GUIDE_LABELS[l]}
              />
            ) : (
              <>
                <InstallBlock facts={c} labels={t} />
                <ol className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                  {clientAngle.steps.map((step, i) => (
                    <li key={step.title} className="flex flex-col gap-2 p-5 bg-band border border-rule rounded-[4px]">
                      <span className="font-mono text-[11px] font-semibold tracking-[0.11em] text-flame">
                        {String(i + 1).padStart(2, '0')}
                      </span>
                      <span className="font-sans text-[15px] font-semibold text-ink">{step.title}</span>
                      <span className="font-sans text-[14px] leading-[23px] text-ink-soft">{step.body}</span>
                    </li>
                  ))}
                </ol>
              </>
            )}
            {/* Visitors may be on a phone, and the connector
                dialog lives in claude.ai, not the Claude app (an iPhone signup
                took 17 minutes to find that out, 2026-10-09). */}
            {t.mobileTip(client) ? (
              <div className="flex items-start gap-3 px-4 py-3.5 bg-flame-tint border border-[#F2C9A8] rounded-[6px]">
                <Smartphone aria-hidden="true" className="w-[17px] h-[17px] shrink-0 mt-[2px] text-flame" strokeWidth={2} />
                <p className="font-sans text-[14px] leading-[22px] text-ink">{t.mobileTip(client)}</p>
              </div>
            ) : null}
          </section>

          {/* Prompts: what to do once it works. */}
          <section id="prompts" className="flex flex-col gap-5 scroll-mt-24">
            <SectionHead title={t.promptsTitle(c.name)} meta={t.promptsMeta} />
            <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {platformAngle.prompts.map((prompt) => (
                <li
                  key={prompt}
                  className="flex items-start gap-3 px-4 py-3.5 bg-paper border border-rule border-l-2 border-l-flame rounded-[4px]"
                >
                  <span className="flex-1 font-sans text-[14.5px] leading-[24px] text-ink">&ldquo;{prompt}&rdquo;</span>
                  <CopyButton value={prompt} label={t.copy} copiedLabel={t.copied} iconOnly />
                </li>
              ))}
            </ul>
          </section>

          {/* What the platform accepts. The platform facts turned from trivia
              into a pre-flight check, read from platform-rules.json through the
              same accessors the publisher uses, so it cannot drift from what the
              server enforces. The platform-only facts follow it. */}
          <section id="accepts" className="flex flex-col gap-5 scroll-mt-24">
            <SectionHead title={t.acceptsTitle(p.displayName)} meta={t.acceptsMeta} />
            <p className="max-w-[680px] font-sans text-[15px] leading-[25px] text-ink-soft">{platformAngle.lede}</p>
            <dl className="flex flex-col border-[1.5px] border-ink rounded-[6px] overflow-hidden">
              {acceptsRows(p, t, isEs).map((row, i) => (
                <div
                  key={row.label}
                  className={cn(
                    'grid grid-cols-1 md:grid-cols-[150px_minmax(0,260px)_minmax(0,1fr)] gap-1 md:gap-6 px-5 py-4',
                    i % 2 ? 'bg-band' : 'bg-paper',
                    i ? 'border-t border-rule' : ''
                  )}
                >
                  <dt className="font-mono text-[11.5px] font-semibold tracking-[0.06em] uppercase text-[#8C857D] md:pt-0.5">
                    {row.label}
                  </dt>
                  <dd className="font-sans text-[15px] font-semibold text-ink">{row.value}</dd>
                  <dd className="font-sans text-[14px] leading-[22px] text-ink-soft">{row.note}</dd>
                </div>
              ))}
            </dl>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {platformAngle.only.map((item) => (
                <div key={item.title} className="flex flex-col gap-2 p-5 bg-band border border-rule rounded-[4px]">
                  <h3 className="font-sans text-[15.5px] font-semibold text-ink">{item.title}</h3>
                  <p className="font-sans text-[14px] leading-[23px] text-ink-soft">{item.body}</p>
                </div>
              ))}
            </div>
          </section>

          {/* The options. ChatGPT answers these queries by recommending an
              automation tool or a custom build, so the page compares the three
              honestly, including when an automation tool is the better fit.
              Approaches, never named products' claims we cannot keep accurate. */}
          <section id="options" className="flex flex-col gap-5 scroll-mt-24">
            <SectionHead title={t.optionsTitle(c.name, p.displayName)} />
            <p className="font-sans text-[15px] leading-[26px] text-ink-soft max-w-[720px]">{leaf.native}</p>
            <div className="overflow-x-auto -mx-1 px-1">
              <table className="w-full min-w-[640px] border-separate border-spacing-0 border-[1.5px] border-ink rounded-[6px] overflow-hidden text-left">
                <thead>
                  <tr>
                    <th className="w-[190px] bg-ink px-4 py-3" />
                    {t.optionsCols.map((col, i) => (
                      <th
                        key={col}
                        scope="col"
                        className={cn('px-4 py-3 font-sans text-[13.5px] font-bold text-white', i === 0 ? 'bg-flame' : 'bg-ink')}
                      >
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {t.optionsRows(c.name, p.displayName, platform === 'linkedin').map((row) => (
                    <tr key={row[0]}>
                      <th scope="row" className="px-4 py-3 bg-band border-t border-rule font-mono text-[11px] font-semibold tracking-[0.05em] uppercase text-[#8C857D] align-top">
                        {row[0]}
                      </th>
                      {row.slice(1).map((cell, i) => (
                        <td
                          key={i}
                          className={cn(
                            'px-4 py-3 border-t border-rule font-sans text-[14px] leading-[21px] align-top',
                            i === 0 ? 'bg-flame-tint font-semibold text-ink' : 'bg-paper text-ink-soft'
                          )}
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="font-sans text-[14px] leading-[23px] text-ink-soft max-w-[720px]">{t.optionsNote(c.name)}</p>
          </section>

          {/* What it does and does not do. The boundary is not hedging: being
              summarised as a prospecting or DM tool wins a citation the product
              then fails. */}
          <section id="does" className="flex flex-col gap-5 scroll-mt-24">
            <SectionHead title={t.doesTitle(c.name, p.displayName)} />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div className="flex flex-col gap-3 p-5 md:p-6 bg-paper border border-[#D8D3C9] rounded-[6px]">
                <span className="font-ibm-plex text-[17px] font-bold text-ink">{t.canTitle}</span>
                <ul className="flex flex-col gap-2.5">
                  {t.canItems(platform).map((item) => (
                    <li key={item} className="flex gap-2.5 font-sans text-[14.5px] leading-[22px] text-ink">
                      <Check aria-hidden="true" className="w-4 h-4 shrink-0 mt-[3px] text-ok" strokeWidth={2.5} />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex flex-col gap-3 p-5 md:p-6 bg-band border border-[#D8D3C9] rounded-[6px]">
                <span className="font-ibm-plex text-[17px] font-bold text-ink">{t.cantTitle}</span>
                <p className="font-sans text-[14.5px] leading-[23px] text-ink">{leaf.boundary}</p>
              </div>
            </div>
          </section>

          {/* FAQ */}
          <section id="questions" className="flex flex-col gap-5 scroll-mt-24">
            <SectionHead title={t.faqTitle} />
            <dl className="flex flex-col">
              {faq.map((item) => (
                <div
                  key={item.question}
                  className="grid grid-cols-1 md:grid-cols-[300px_minmax(0,1fr)] gap-2 md:gap-10 py-5 border-b border-rule last:border-b-0"
                >
                  <dt className="font-sans text-[15px] font-semibold text-ink">{item.question}</dt>
                  <dd className="font-sans text-[14.5px] leading-[24px] text-ink-soft">{item.answer}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </div>

      <OnwardLinks
        label={t.keepGoing}
        links={[
          /* Up-link to the hub. Postiz's equivalent leaf pages have no path
             back to their agent hub at all, which strands them one click from
             the rest of the cluster. */
          { href: '/automate', label: t.linkIndex },
          { href: `/automate/${slug}`, label: t.linkHub(c.name) },
          { href: '/docs/mcp', label: t.linkClientDocs },
          { href: `/socials/${platform}`, label: t.linkPlatform(p.displayName) },
          { href: '/docs/skills', label: t.linkSkills },
        ]}
      />

      <ClosingCta
        title={t.ctaTitle(c.name)}
        body={t.ctaBody(p.displayName)}
        button={t.ctaButton(c.name, p.displayName)}
      />

      <LandingFooter />

      <StructuredData
        data={[
          /* Built from the same steps the page renders, so it cannot drift.
             Google retired HowTo rich results, so this is not here for a SERP
             feature: it is here because it hands a crawler the setup as
             discrete ordered steps rather than leaving it to infer them from
             three styled list items. */
          {
            '@context': 'https://schema.org',
            '@type': 'HowTo',
            name: title,
            description: leaf.answer,
            step: clientAngle.steps.map((step, i) => ({
              '@type': 'HowToStep',
              position: i + 1,
              name: step.title,
              text: step.body,
            })),
          },
          breadcrumbStructuredData([
            { name: 'Antwork', url: `${siteConfig.url}${localePath}` },
            { name: t.eyebrow, url: `${siteConfig.url}${localePath}/automate` },
            { name: c.name, url: `${siteConfig.url}${localePath}/automate/${slug}` },
            { name: title, url: `${siteConfig.url}${localePath}/automate/${slug}/${platform}` },
          ]),
          faqStructuredData(faq),
          /* The date the copy was last checked against the product, which is
             the freshness claim a setup guide actually makes. */
          {
            '@context': 'https://schema.org',
            '@type': 'WebPage',
            name: leaf.title,
            url: `${siteConfig.url}${localePath}/automate/${slug}/${platform}`,
            dateModified: leaf.updated,
            inLanguage: l,
          },
          ...(guide ? [walkthroughVideoStructuredData(guide, siteConfig.url, l)] : []),
        ]}
      />
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Page-local pieces                                                           */
/* -------------------------------------------------------------------------- */

type SectionId = 'connect' | 'prompts' | 'accepts' | 'options' | 'does' | 'questions'

/** The rail, in page order. Every section renders for every leaf. */
const SECTION_IDS: SectionId[] = ['connect', 'prompts', 'accepts', 'options', 'does', 'questions']

/**
 * A still of the post-card iframe: what the reader gets in the chat. Shown in
 * the hero as the proof, for clients that render Antwork's panels.
 */
function PostCardStill({
  t,
  platformName,
  textLimit,
  sampleDraft,
  isEs,
}: {
  t: (typeof LABELS)['en'] | (typeof LABELS)['es']
  platformName: string
  textLimit: number
  sampleDraft: string
  isEs: boolean
}) {
  const n = (v: number) => v.toLocaleString(isEs ? 'es-ES' : 'en-US')
  return (
    <div className="flex flex-col gap-2.5">
      <span className="font-mono text-[9px] font-semibold tracking-[0.12em] uppercase text-[#8C857D]">
        {t.renderedInChat}
      </span>
      <div className="bg-paper border-[1.5px] border-ink rounded-[6px] shadow-[0_5px_0_0_theme(colors.lift)] overflow-hidden">
        <div className="flex items-center gap-2.5 px-4 py-3 bg-band border-b border-[#D8D3C9]">
          <span className="font-sans text-[13px] font-semibold text-ink">{t.draftLabel(platformName)}</span>
          <span className="ml-auto font-mono text-[10.5px] text-ink-muted tabular-nums">
            {n(sampleDraft.length)} / {n(textLimit)}
          </span>
        </div>
        <p className="px-4 py-4 font-sans text-[13.5px] leading-[23px] text-ink whitespace-pre-line">{sampleDraft}</p>
        <div className="flex items-center gap-2.5 px-4 py-3 border-t border-rule">
          <span className={raisedClass('primary', 'px-3.5 py-[7px] rounded-[4px] font-sans text-[12.5px] font-semibold')}>
            {t.publishBtn}
          </span>
          <span className={raisedClass('neutral', 'px-3.5 py-[7px] rounded-[4px] font-sans text-[12.5px] font-semibold')}>
            {t.scheduleBtn}
          </span>
          <span className="ml-auto font-mono text-[10.5px] text-ink-muted">{t.editInPlace}</span>
        </div>
      </div>
      <p className="font-sans text-[12.5px] leading-[19px] text-ink-muted">{t.stillNote}</p>
    </div>
  )
}

/**
 * The rows of "What <platform> accepts", from the platform facts the page
 * already derives from platform-rules.json. Nothing here is typed by hand.
 */
function acceptsRows(
  p: ReturnType<typeof getPlatformFacts>,
  t: (typeof LABELS)['en'] | (typeof LABELS)['es'],
  isEs: boolean
): { label: string; value: string; note: string }[] {
  const n = (v: number) => v.toLocaleString(isEs ? 'es-ES' : 'en-US')
  const media = p.media.map((m) => ({
    label: t.mediaLabel[m.type],
    value: t.mediaValue(m.extensions, m.maxSize),
    note: [m.ceiling, t.perPost(m.maxItems)].filter(Boolean).join(' · '),
  }))
  return [
    ...media,
    ...(p.maxTotalItems > 1
      ? [{ label: t.itemsLabel, value: t.itemsValue(p.maxTotalItems), note: p.canMixImageAndVideo ? t.canMix : t.cannotMix }]
      : []),
    {
      label: t.textLabel,
      value: t.textValue(n(p.textLimit)),
      note: p.weightedCounting ? t.weightedNote : t.plainNote,
    },
  ]
}

/* -------------------------------------------------------------------------- */
/* Locale-static chrome                                                        */
/* -------------------------------------------------------------------------- */

const LABELS = {
  en: {
    heroEyebrow: (c: string, p: string) => `${p} connector for ${c}`,
    answers: (client: string): string[] =>
      client === 'chatgpt'
        ? ['Yes, through an app', 'A few minutes to set up', 'Works on a free ChatGPT account', 'Nothing posts without your OK']
        : ['Yes, through a connector', 'About two minutes to set up', 'Free Claude plan works', 'Nothing posts without your OK'],
    watchSetup: 'Watch the setup',
    seeSetup: 'See the setup',
    shortQuestion: (c: string, p: string) => `Can ${c} post to ${p}?`,
    approvalFact: {
      title: 'You approve every post',
      body: 'Drafting and publishing are separate steps. Nothing goes out until you say so.',
    },
    setupTitle: (c: string, p: string) => `Connect ${c} to ${p}`,
    mobileTip: (client: string): string | null =>
      client === 'claude-desktop'
        ? 'On your phone? Add the connector once in claude.ai in your browser, not in the Claude app. After that it is there in the Claude app too.'
        : null,
    promptsTitle: (c: string) => `Things to ask ${c} once it is connected`,
    promptsMeta: 'copy one to try it',
    copy: 'Copy',
    copied: 'Copied',
    acceptsTitle: (p: string) => `What ${p} accepts`,
    acceptsMeta: 'checked before it drafts',
    mediaLabel: { image: 'Images', video: 'Video', gif: 'GIFs', document: 'Documents' } as Record<string, string>,
    mediaValue: (ext: string, size: string) => `${ext}, up to ${size}`,
    perPost: (n: number) => (n === 1 ? 'one per post' : `up to ${n} per post`),
    itemsLabel: 'Per post',
    itemsValue: (n: number) => `Up to ${n} items`,
    canMix: 'Images and video can share one post.',
    cannotMix: 'Images and video cannot share one post.',
    textLabel: 'Text',
    textValue: (n: string) => `Up to ${n} characters`,
    weightedNote: 'Counted the way the platform counts: links and some characters weigh more than one.',
    plainNote: 'Hashtags and links count toward the limit.',
    optionsTitle: (c: string, p: string) => `Three ways to get ${c} posting to ${p}`,
    optionsCols: ['Antwork connector', 'An automation tool', 'Build your own'],
    optionsRows: (c: string, _p: string, isLinkedin: boolean) => [
      ['Where you ask', `In the ${c} chat`, 'In a workflow you build', 'In your own code'],
      ['Setup', 'Paste one URL, sign in', 'Design a scenario per task', 'Developer app, API access, hosting'],
      [
        'Writes in your voice',
        isLinkedin ? 'From the posts you made through it' : 'Reads your recent posts',
        'Only what you wire in',
        'Only what you build',
      ],
      ['Schedules and publishes', 'Yes, from the chat', "On the workflow's trigger", 'If you build it'],
      ['Shows the post first', 'Every time', 'Depends on the workflow', 'Depends on your build'],
      ['Code needed', 'None', 'None', 'Yes'],
    ],
    optionsNote: (c: string) =>
      `An automation tool is the better fit when a post should be triggered by something outside the chat, like a new row in a spreadsheet. If you want to ask ${c} and see the post, the connector is the shortest path.`,
    doesTitle: (c: string, p: string) => `What ${c} can and cannot do on ${p}`,
    canTitle: 'Can',
    cantTitle: 'Cannot',
    canItems: (platform: string): string[] => [
      'Draft posts in the chat and show them to you before anything goes out',
      ...(platform === 'linkedin' ? [] : ['Write in the voice of your recent posts on that account']),
      'Publish now or schedule, and move or cancel what is scheduled',
      'Read how your own posts performed',
      'Draft the same idea for each of your other connected accounts',
    ],
    stillNote: 'The post card, rendered inside the chat: edit it in place, then publish or schedule.',
    eyebrow: 'Automate',
    oneCommand: 'One command',
    onePaste: 'One value to paste',
    oneClick: 'One click',
    installButton: (c: string) => `Add to ${c}`,
    deeplinkNote: 'the server name and URL travel inside the link',
    shortAnswer: 'The short answer',
    railTitle: 'On this page',
    rail: {
      connect: 'Set it up',
      prompts: 'What to ask',
      accepts: 'What it accepts',
      options: 'Your options',
      does: 'Can and cannot',
      questions: 'Questions',
    },
    renderedInChat: 'Rendered in the chat',
    draftLabel: (p: string) => `Draft · ${p}`,
    publishBtn: 'Publish',
    scheduleBtn: 'Schedule',
    editInPlace: 'edit in place',
    // Illustrative, and deliberately about a real thing that happened rather
    // than lorem: the panel is the product, so a hollow draft undersells it.
    // The proof in the hero, so it reads like a post a business would publish,
    // written to fit every platform's limit.
    sampleDraft: (_p: string) =>
      `Our autumn menu is in. Three new dishes, one returning favourite, and the pumpkin soup we have been testing since August.\n\nTables for Friday are open now.`,
    keepGoing: 'Keep going',
    ctaTitle: (c: string) => `Never leave ${c} to post again.`,
    ctaBody: (p: string) =>
      `One command, one consent screen, and ${p} is something you can just ask for.`,
    ctaButton: (c: string, p: string) => `Connect ${c} to ${p}`,
    /* The "native" block. This exists because of what the SERP for "<client>
       <platform> connector" actually contains: the top results are general
       integration toolkits and workflow builders, and one of them ranks with a
       snippet asserting that no native connector exists at all. That is the
       question the reader arrives with, and answering it plainly is worth more
       than another feature list. Deliberately says what each APPROACH leaves
       you holding rather than making claims about any named competitor's
       product, which we cannot keep accurate. */
    updated: (d: string) => `Checked against the product on ${d}`,
    faqTitle: 'Questions',
    linkIndex: 'All agents',
    linkHub: (c: string) => `All platforms for ${c}`,
    linkClientDocs: 'MCP server reference',
    linkPlatform: (p: string) => `${p} limits and media rules`,
    linkSkills: 'Open-source agent skills',
  },
  es: {
    heroEyebrow: (c: string, p: string) => `Conector de ${p} para ${c}`,
    answers: (client: string): string[] =>
      client === 'chatgpt'
        ? ['Sí, mediante una app', 'Se configura en unos minutos', 'Funciona con una cuenta gratuita de ChatGPT', 'Nada se publica sin tu OK']
        : ['Sí, mediante un conector', 'Unos dos minutos de configuración', 'Funciona con el plan gratuito de Claude', 'Nada se publica sin tu OK'],
    watchSetup: 'Ver la configuración',
    seeSetup: 'Ver los pasos',
    shortQuestion: (c: string, p: string) => `¿Puede ${c} publicar en ${p}?`,
    approvalFact: {
      title: 'Apruebas cada publicación',
      body: 'Redactar y publicar son pasos separados. Nada sale hasta que lo dices.',
    },
    setupTitle: (c: string, p: string) => `Conecta ${c} con ${p}`,
    mobileTip: (client: string): string | null =>
      client === 'claude-desktop'
        ? '¿Desde el móvil? Añade el conector una vez en claude.ai desde el navegador, no en la app de Claude. Después también está en la app de Claude.'
        : null,
    promptsTitle: (c: string) => `Qué pedirle a ${c} una vez conectado`,
    promptsMeta: 'copia uno para probar',
    copy: 'Copiar',
    copied: 'Copiado',
    acceptsTitle: (p: string) => `Qué acepta ${p}`,
    acceptsMeta: 'se comprueba antes de redactar',
    mediaLabel: { image: 'Imágenes', video: 'Vídeo', gif: 'GIFs', document: 'Documentos' } as Record<string, string>,
    mediaValue: (ext: string, size: string) => `${ext}, hasta ${size}`,
    perPost: (n: number) => (n === 1 ? 'uno por publicación' : `hasta ${n} por publicación`),
    itemsLabel: 'Por publicación',
    itemsValue: (n: number) => `Hasta ${n} elementos`,
    canMix: 'Imágenes y vídeo pueden ir en la misma publicación.',
    cannotMix: 'Imágenes y vídeo no pueden ir en la misma publicación.',
    textLabel: 'Texto',
    textValue: (n: string) => `Hasta ${n} caracteres`,
    weightedNote: 'Contados como los cuenta la plataforma: los enlaces y algunos caracteres pesan más de uno.',
    plainNote: 'Los hashtags y enlaces cuentan para el límite.',
    optionsTitle: (c: string, p: string) => `Tres formas de que ${c} publique en ${p}`,
    optionsCols: ['Conector de Antwork', 'Una herramienta de automatización', 'Hacerlo tú'],
    optionsRows: (c: string, _p: string, isLinkedin: boolean) => [
      ['Dónde lo pides', `En el chat de ${c}`, 'En un flujo que construyes', 'En tu propio código'],
      ['Configuración', 'Pegar una URL e iniciar sesión', 'Diseñar un escenario por tarea', 'App de desarrollador, acceso a la API, hosting'],
      [
        'Escribe con tu voz',
        isLinkedin ? 'A partir de lo que publicaste con él' : 'Lee tus publicaciones recientes',
        'Solo lo que conectes',
        'Solo lo que construyas',
      ],
      ['Programa y publica', 'Sí, desde el chat', 'Cuando se dispara el flujo', 'Si lo construyes'],
      ['Te enseña la publicación antes', 'Siempre', 'Depende del flujo', 'Depende de lo que construyas'],
      ['Código necesario', 'Ninguno', 'Ninguno', 'Sí'],
    ],
    optionsNote: (c: string) =>
      `Una herramienta de automatización encaja mejor cuando la publicación debe dispararse por algo fuera del chat, como una fila nueva en una hoja de cálculo. Si quieres pedírselo a ${c} y ver la publicación, el conector es el camino más corto.`,
    doesTitle: (c: string, p: string) => `Qué puede y qué no puede hacer ${c} en ${p}`,
    canTitle: 'Puede',
    cantTitle: 'No puede',
    canItems: (platform: string): string[] => [
      'Redactar publicaciones en el chat y enseñártelas antes de que salga nada',
      ...(platform === 'linkedin' ? [] : ['Escribir con la voz de tus publicaciones recientes en esa cuenta']),
      'Publicar ya o programar, y mover o cancelar lo programado',
      'Leer cómo rindieron tus propias publicaciones',
      'Redactar la misma idea para cada una de tus otras cuentas conectadas',
    ],
    stillNote: 'La tarjeta de publicación, renderizada dentro del chat: la editas ahí mismo y luego publicas o programas.',
    eyebrow: 'Automatiza',
    oneCommand: 'Un comando',
    onePaste: 'Un valor que pegar',
    oneClick: 'Un clic',
    installButton: (c: string) => `Añadir a ${c}`,
    deeplinkNote: 'el nombre del servidor y la URL van dentro del enlace',
    shortAnswer: 'La respuesta corta',
    railTitle: 'En esta página',
    rail: {
      connect: 'Configúralo',
      prompts: 'Qué pedir',
      accepts: 'Qué acepta',
      options: 'Tus opciones',
      does: 'Puede y no puede',
      questions: 'Preguntas',
    },
    renderedInChat: 'Renderizado en el chat',
    draftLabel: (p: string) => `Borrador · ${p}`,
    publishBtn: 'Publicar',
    scheduleBtn: 'Programar',
    editInPlace: 'editar ahí mismo',
    sampleDraft: (_p: string) =>
      `Ya está aquí la carta de otoño. Tres platos nuevos, un clásico que vuelve y la crema de calabaza que llevamos probando desde agosto.\n\nYa puedes reservar mesa para el viernes.`,
    keepGoing: 'Sigue',
    ctaTitle: (c: string) => `No vuelvas a salir de ${c} para publicar.`,
    ctaBody: (p: string) =>
      `Un comando, una pantalla de consentimiento, y ${p} pasa a ser algo que simplemente pides.`,
    ctaButton: (c: string, p: string) => `Conecta ${c} con ${p}`,
    updated: (d: string) => `Comprobado con el producto el ${d}`,
    faqTitle: 'Preguntas',
    linkIndex: 'Todos los agentes',
    linkHub: (c: string) => `Todas las plataformas de ${c}`,
    linkClientDocs: 'Referencia del servidor MCP',
    linkPlatform: (p: string) => `Límites y reglas de medios de ${p}`,
    linkSkills: 'Skills de agente de código abierto',
  },
} as const

type FaqItem = { question: string; answer: string }

/** "28 September 2026" / "28 de septiembre de 2026", from an ISO date. */
function formatUpdated(iso: string, l: AutomationLocale): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString(l === 'es' ? 'es-ES' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

/**
 * The shared questions, with the pair's own spliced in after the two openers.
 *
 * Position is the whole point. The first answers the query itself and the
 * second the objection that comes with it ("is there a native one?"), whose
 * honest answer differs by client, so it comes from `LEAF_ANGLE`. What follows
 * is the pair's own questions, taken from the `people_also_ask` block on the
 * SERP the page targets: real sub-questions, not invented ones.
 */
function buildFaq(
  l: AutomationLocale,
  clientName: string,
  platformName: string,
  textLimit: number,
  leaf: LeafAngle
): FaqItem[] {
  const base = baseFaq(l, clientName, platformName, textLimit, leaf.native)
  return [...base.slice(0, 2), ...leaf.faq, ...base.slice(2)]
}

function baseFaq(
  l: AutomationLocale,
  clientName: string,
  platformName: string,
  textLimit: number,
  native: string
): FaqItem[] {
  if (l === 'es') {
    return [
      // Primera a propósito. La página existe para responder "¿puede Claude
      // conectarse a LinkedIn?", y antes no respondía esa pregunta en
      // ninguna parte: empezaba por las claves de API.
      {
        question: `¿Puede ${clientName} conectarse a ${platformName}?`,
        answer: `Sí. Antwork es el conector: añades una URL a ${clientName}, apruebas ${platformName} una vez por OAuth y a partir de ahí ${clientName} redacta, programa y publica en tu cuenta desde el propio chat. No hay clave de API, ni extensión de navegador, ni copiar y pegar entre pestañas.`,
      },
      // Segunda porque es la objeción, no la pregunta. Quien busca "conector
      // de X para Y" se encuentra resultados que afirman que no existe uno
      // nativo; conviene responder eso literalmente y en una frase.
      {
        question: `¿Existe un conector nativo de ${clientName} para ${platformName}?`,
        answer: native,
      },
      {
        question: `¿En qué se diferencia de Zapier, n8n o un kit de integraciones?`,
        answer: `En qué dirige la acción. En un constructor de flujos, ${clientName} es un nodo dentro de una automatización que tú mantienes. Con Antwork, redactar, programar y publicar en ${platformName} son herramientas que ${clientName} maneja directamente en la conversación, y los límites de la plataforma se validan en el servidor en vez de depender de lo que tenga el flujo.`,
      },
      {
        question: `¿Necesito una clave de API para conectar ${clientName}?`,
        answer:
          'No. Antwork se conecta por OAuth: apruebas una pantalla de consentimiento en el navegador y ya está. No hay ninguna clave que generar ni que pegar en una URL, que es como la mayoría de servidores MCP de redes sociales lo resuelven.',
      },
      {
        question: '¿Necesito una cuenta de pago?',
        answer:
          'No. Tus dos primeras cuentas conectadas son gratis para siempre, con publicaciones y espacios ilimitados, y el acceso por MCP no está limitado por plan.',
      },
      {
        question: `¿Publica ${clientName} sin que yo lo vea?`,
        answer: `No, salvo que se lo pidas. Crear un borrador y publicarlo son dos pasos distintos: el agente redacta, te muestra la tarjeta y solo publica cuando se lo confirmas.`,
      },
      {
        question: `¿Suena el texto a IA?`,
        answer: `Antwork le pasa al agente los posts recientes de esa cuenta, con lo que rindió cada uno, y el agente escribe igual. En ${platformName} eso incluye la longitud que el formato premia, hasta ${textLimit.toLocaleString('es-ES')} caracteres.`,
      },
    ]
  }
  return [
    // First on purpose. The page exists to answer "can Claude connect to
    // LinkedIn", and it used to answer that nowhere — it opened on API keys.
    {
      question: `Can ${clientName} connect to ${platformName}?`,
      answer: `Yes. Antwork is the connector: you add one URL to ${clientName}, approve ${platformName} once over OAuth, and from then on ${clientName} drafts, schedules and publishes to your account from the chat itself. No API key, no browser extension, no copying between tabs.`,
    },
    // Second because it is the objection rather than the question. Someone
    // searching "<client> <platform> connector" lands on results asserting
    // that no native one exists; answer that literally, in one sentence.
    {
      question: `Is there a native ${clientName} connector for ${platformName}?`,
      answer: native,
    },
    {
      question: 'How is this different from Zapier, n8n or an integration toolkit?',
      answer: `What drives the action. In a workflow builder, ${clientName} is a node inside an automation you maintain. With Antwork, drafting, scheduling and publishing to ${platformName} are tools ${clientName} operates directly in the conversation, and the platform's limits are enforced server-side rather than being whatever the flow happens to carry.`,
    },
    {
      question: `Do I need an API key to connect ${clientName}?`,
      answer:
        'No. Antwork connects over OAuth — you approve a consent screen in the browser and you are done. There is no key to generate or paste into a URL, which is how most social MCP servers handle it.',
    },
    {
      question: 'Do I need a paid account?',
      answer:
        'No. Your first two connected accounts are free forever, with unlimited posts and workspaces, and there is no plan gate on MCP access.',
    },
    {
      question: `Will ${clientName} post without showing me first?`,
      answer:
        'Not unless you ask it to. Drafting and publishing are two separate steps: the agent writes, renders the post card, and only publishes when you confirm.',
    },
    {
      question: 'Does the writing sound like AI?',
      answer: `Antwork hands the agent that account's recent posts, along with how each performed, and the agent writes to match them. On ${platformName} that includes writing to the length the format rewards, up to ${textLimit.toLocaleString('en-US')} characters.`,
    },
  ]
}
