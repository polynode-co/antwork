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
import { Check, Info } from 'lucide-react'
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
  const sectionIds = sectionIdsFor(clientAngle.rendersPanels)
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

      {/* Hero. Asymmetric on purpose: the headline carries the query this page
          exists to answer, and the install line sits beside it rather than
          below, because "one command" is the whole pitch. */}
      <AutomateHero
        eyebrow={t.eyebrow}
        title={
          <>
            {leaf.h1[0]} <span className="text-flame">{leaf.h1[1]}</span>
            {leaf.h1[2] ? ` ${leaf.h1[2]}` : null}
          </>
        }
        lede={leaf.subhead}
        /* The intersection, drawn. This page exists because two things meet
           on it, and until now the only thing saying so was a mono line of
           slugs. */
        mark={
          <div className="flex items-center gap-3">
            <Mark mark={clientMark} label={c.name} size="lg" />
            <span className="font-mono text-[17px] text-flame leading-none" aria-hidden="true">
              ×
            </span>
            <Mark mark={platformMark} label={p.displayName} size="lg" />
          </div>
        }
        /* One action, and it names both sides. Two buttons here asked the
           reader to choose between signing up and scrolling, which is not a
           choice they arrived wanting to make — and "Connect your AI" restated
           the category when the H1 directly above had already named the pair. */
        cta={{ href: '/login', label: t.ctaButton(c.name, p.displayName) }}
        aside={
          <div className="flex flex-col gap-4">
            <InstallBlock facts={c} labels={t} />
            <p className="font-sans text-[14px] leading-[23px] text-ink-soft">{clientAngle.lede}</p>
            {/* The gates, client side then platform side, where there are
                any. Cheaper to read here than to discover after following four
                setup steps. */}
            {[clientAngle.prerequisite, platformAngle.prerequisite]
              .filter(Boolean)
              .map((prerequisite) => (
                <div
                  key={prerequisite}
                  className="flex items-start gap-[11px] px-4 py-3.5 bg-flame-tint border-l-[3px] border-flame rounded-[4px]"
                >
                  <Info
                    aria-hidden="true"
                    className="w-[15px] h-[15px] shrink-0 mt-[3px] text-flame"
                    strokeWidth={2}
                  />
                  <p className="font-sans text-[13.5px] leading-[22px] text-ink-soft">
                    {prerequisite}
                  </p>
                </div>
              ))}
          </div>
        }
      />

      {/* The extractable answer, and the first prose after the H1 on purpose.
          An AI Overview lifts a passage and reuses it away from the page; a
          passage that needs the surrounding sections to make sense cannot be
          lifted, so this one repeats every entity it depends on by name and
          carries no pronoun pointing outside itself. The boundary line under
          it is not hedging — the sources currently cited for this query are
          outreach and analytics products, and being summarised as one of those
          would win a citation this product then fails. */}
      <section className={cn(GUTTER, 'pt-9 md:pt-11')}>
        <div className="max-w-[760px] flex flex-col gap-3.5 p-6 md:p-7 bg-band border border-rule border-l-[3px] border-l-flame rounded-[4px]">
          <span className="font-mono text-[10px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
            {t.shortAnswer}
          </span>
          <p className="font-sans text-[16.5px] leading-[28px] text-ink">{leaf.answer}</p>
          <p className="font-sans text-[14px] leading-[24px] text-ink-soft mt-1 pt-3.5 border-t border-rule">
            {leaf.boundary}
          </p>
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
            {sectionIds.map((id, i) => (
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

        <div className="flex flex-col gap-12 md:gap-14">
          {/* Setup. A client with a recorded walkthrough gets the steps and
              the video as one guide, the same one its hub carries: the list
              follows playback and the player stays pinned. */}
          <section id="connect" className="flex flex-col gap-5 scroll-mt-24">
            <SectionHead title={t.quickStart} />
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
              <ol className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                {clientAngle.steps.map((step, i) => (
                  <li
                    key={step.title}
                    className="flex flex-col gap-2 p-5 bg-band border border-rule rounded-[4px]"
                  >
                    <span className="font-mono text-[11px] font-semibold tracking-[0.11em] text-flame">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <span className="font-sans text-[15px] font-semibold text-ink">{step.title}</span>
                    <span className="font-sans text-[14px] leading-[23px] text-ink-soft">
                      {step.body}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>

          {/* Is it native? Placed second on purpose: it is the objection the
              reader carries in from the results page, and everything below it
              is wasted on someone still deciding whether this category of
              thing exists. */}
          <section id="native" className="flex flex-col gap-5 scroll-mt-24">
            <SectionHead title={t.nativeTitle(c.name, p.displayName)} />
            <p className="font-sans text-[15px] leading-[26px] text-ink-soft max-w-[680px]">
              {leaf.native} {t.nativeTail}
            </p>
            <ul className="flex flex-col">
              {t.nativeRows(c.name, p.displayName).map((row) => (
                <li
                  key={row.approach}
                  className={cn(
                    'grid grid-cols-1 md:grid-cols-[240px_minmax(0,1fr)] gap-2 md:gap-10 py-4 border-b border-rule last:border-b-0',
                    'ours' in row && row.ours ? 'bg-flame-tint -mx-4 px-4 rounded-[4px]' : ''
                  )}
                >
                  <span className="flex items-center gap-2.5 font-sans text-[15px] font-semibold text-ink">
                    {'ours' in row && row.ours ? (
                      <Check
                        aria-hidden="true"
                        className="w-[15px] h-[15px] shrink-0 text-flame"
                        strokeWidth={2.5}
                      />
                    ) : null}
                    {row.approach}
                  </span>
                  <span className="font-sans text-[14.5px] leading-[24px] text-ink-soft">
                    {row.shape}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {/* Prompts */}
          <section id="prompts" className="flex flex-col gap-5 scroll-mt-24">
            <SectionHead title={t.promptsTitle(p.displayName)} />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {platformAngle.prompts.map((prompt) => (
                <p
                  key={prompt}
                  className="px-4 py-3.5 bg-paper border border-rule border-l-2 border-l-flame rounded-[4px] font-sans text-[14.5px] leading-[24px] text-ink"
                >
                  &ldquo;{prompt}&rdquo;
                </p>
              ))}
            </div>
          </section>

          {/* The differentiator. Shown rather than described: this is the one
              claim no competitor can make, and five bullets did not carry it.
              Rendered only where the client actually draws the iframes — in a
              terminal or an IDE chat pane it would be describing something the
              reader will never see. */}
          {clientAngle.rendersPanels ? (
            <section id="panels" className="flex flex-col gap-5 scroll-mt-24">
              <SectionHead title={t.panelsTitle} />
              <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_400px] gap-8 lg:gap-10 items-start">
                <div className="flex flex-col gap-4">
                  <p className="font-sans text-[15px] leading-[26px] text-ink-soft">
                    {t.panelsBody(c.name)}
                  </p>
                  <ul className="flex flex-col">
                    {t.panels.map((panel, i) => (
                      <li
                        key={panel}
                        className="flex gap-3.5 py-3 border-b border-rule last:border-b-0"
                      >
                        <span className="shrink-0 font-mono text-[10px] font-semibold text-flame pt-[5px] tabular-nums">
                          {String(i + 1).padStart(2, '0')}
                        </span>
                        <span className="font-sans text-[14.5px] leading-[23px] text-ink-soft">
                          {panel}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* A still of the post-card iframe. Not a screenshot: a real
                    render, so it stays honest when the panel changes. */}
                <div className="flex flex-col gap-2.5">
                  <span className="font-mono text-[9px] font-semibold tracking-[0.12em] uppercase text-[#8C857D]">
                    {t.renderedInChat}
                  </span>
                  <div className="bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_3px_0_0_theme(colors.lift)] overflow-hidden">
                    <div className="flex items-center gap-2.5 px-4 py-3 bg-band border-b border-[#D8D3C9]">
                      <span className="font-sans text-[13px] font-semibold text-ink">
                        {t.draftLabel(p.displayName)}
                      </span>
                      <span className="ml-auto font-mono text-[10.5px] text-ink-muted tabular-nums">
                        {sampleDraft.length.toLocaleString(isEs ? 'es-ES' : 'en-US')} /{' '}
                        {p.textLimit.toLocaleString(isEs ? 'es-ES' : 'en-US')}
                      </span>
                    </div>
                    <p className="px-4 py-4 font-sans text-[13.5px] leading-[23px] text-ink whitespace-pre-line">
                      {sampleDraft}
                    </p>
                    <div className="flex items-center gap-2.5 px-4 py-3 border-t border-rule">
                      <span
                        className={raisedClass(
                          'primary',
                          'px-3.5 py-[7px] rounded-[4px] font-sans text-[12.5px] font-semibold'
                        )}
                      >
                        {t.publishBtn}
                      </span>
                      <span
                        className={raisedClass(
                          'neutral',
                          'px-3.5 py-[7px] rounded-[4px] font-sans text-[12.5px] font-semibold'
                        )}
                      >
                        {t.scheduleBtn}
                      </span>
                      <span className="ml-auto font-mono text-[10.5px] text-ink-muted">
                        {t.editInPlace}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          ) : null}

          {/* Platform-only facts */}
          <section id="only" className="flex flex-col gap-5 scroll-mt-24">
            <SectionHead title={t.onlyTitle(p.displayName)} meta={t.onlyHere} />
            {/* The platform's one-line lede, which used to sit under the H1. */}
            <p className="max-w-[640px] font-sans text-[15px] leading-[24px] text-ink-soft">{platformAngle.lede}</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {platformAngle.only.map((item) => (
                <div
                  key={item.title}
                  className="flex flex-col gap-2 p-5 bg-band border border-rule rounded-[4px]"
                >
                  <h3 className="font-sans text-[15.5px] font-semibold text-ink">{item.title}</h3>
                  <p className="font-sans text-[14px] leading-[23px] text-ink-soft">{item.body}</p>
                </div>
              ))}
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
                  <dd className="font-sans text-[14.5px] leading-[24px] text-ink-soft">
                    {item.answer}
                  </dd>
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

type SectionId = 'connect' | 'native' | 'prompts' | 'panels' | 'only' | 'questions'

/**
 * The rail must list what the page actually renders. The panels section is
 * conditional, so a static list would number the rail wrong on every client
 * that does not render Antwork's iframes.
 */
function sectionIdsFor(rendersPanels: boolean): SectionId[] {
  return rendersPanels
    ? ['connect', 'native', 'prompts', 'panels', 'only', 'questions']
    : ['connect', 'native', 'prompts', 'only', 'questions']
}






/* -------------------------------------------------------------------------- */
/* Locale-static chrome                                                        */
/* -------------------------------------------------------------------------- */

const LABELS = {
  en: {
    eyebrow: 'Automate',
    oneCommand: 'One command',
    onePaste: 'One value to paste',
    oneClick: 'One click',
    installButton: (c: string) => `Add to ${c}`,
    deeplinkNote: 'the server name and URL travel inside the link',
    shortAnswer: 'The short answer',
    railTitle: 'On this page',
    rail: {
      connect: 'Connect',
      native: 'Is it native?',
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
    keepGoing: 'Keep going',
    ctaTitle: (c: string) => `Never leave ${c} to post again.`,
    ctaBody: (p: string) =>
      `One command, one consent screen, and ${p} is something you can just ask for.`,
    ctaButton: (c: string, p: string) => `Connect ${c} to ${p}`,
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
    /* The "native" block. This exists because of what the SERP for "<client>
       <platform> connector" actually contains: the top results are general
       integration toolkits and workflow builders, and one of them ranks with a
       snippet asserting that no native connector exists at all. That is the
       question the reader arrives with, and answering it plainly is worth more
       than another feature list. Deliberately says what each APPROACH leaves
       you holding rather than making claims about any named competitor's
       product, which we cannot keep accurate. */
    nativeTitle: (c: string, p: string) => `Is there a native ${c} connector for ${p}?`,
    nativeTail:
      'These are the approaches you are actually choosing between, and they differ in what each one leaves you holding.',
    updated: (d: string) => `Checked against the product on ${d}`,
    nativeRows: (c: string, p: string) => [
      {
        approach: 'An analytics connector',
        shape: `Pulls ${p} numbers into the chat so you can ask about followers, impressions or ad spend in plain language. It reads. Publishing is not part of what it does.`,
      },
      {
        approach: 'A prospecting or outreach server',
        shape: `Profile lookup, enrichment and drafted messages, aimed at finding people rather than posting. These generally ask you to paste a vendor API key into the connector, so the vendor sits between ${c} and ${p} holding a key and whatever it gathered about the people you searched for.`,
      },
      {
        approach: 'A general integration toolkit',
        shape: `One MCP endpoint that fronts hundreds of apps. ${p} is one entry in a catalogue, and the tools you get are the generic ones that catalogue exposes.`,
      },
      {
        approach: 'A workflow builder',
        shape: `You build and maintain a flow, then trigger it. ${c} is a node inside the automation rather than the thing driving it, and every change means editing the flow.`,
      },
      {
        approach: 'A browser extension',
        shape: `Drives ${p} inside your own logged-in tab. Nothing to authorize, and nothing authorized either: it is your session being automated, which is the arrangement ${p}'s User Agreement is most explicit about.`,
      },
      {
        approach: 'Antwork, a publishing connector',
        shape: `Drafting, scheduling and publishing to ${p} are first-class tools, running against ${p}'s official API on scopes you granted, with the platform's real limits enforced server-side. ${c} drives them from the conversation. No vendor API key.`,
        ours: true,
      },
    ],
    faqTitle: 'Questions',
    linkIndex: 'All agents',
    linkHub: (c: string) => `All platforms for ${c}`,
    linkClientDocs: 'MCP server reference',
    linkPlatform: (p: string) => `${p} limits and media rules`,
    linkSkills: 'Open-source agent skills',
  },
  es: {
    eyebrow: 'Automatiza',
    oneCommand: 'Un comando',
    onePaste: 'Un valor que pegar',
    oneClick: 'Un clic',
    installButton: (c: string) => `Añadir a ${c}`,
    deeplinkNote: 'el nombre del servidor y la URL van dentro del enlace',
    shortAnswer: 'La respuesta corta',
    railTitle: 'En esta página',
    rail: {
      connect: 'Conectar',
      native: '¿Es nativo?',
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
    keepGoing: 'Sigue',
    ctaTitle: (c: string) => `No vuelvas a salir de ${c} para publicar.`,
    ctaBody: (p: string) =>
      `Un comando, una pantalla de consentimiento, y ${p} pasa a ser algo que simplemente pides.`,
    ctaButton: (c: string, p: string) => `Conecta ${c} con ${p}`,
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
    nativeTitle: (c: string, p: string) => `¿Existe un conector nativo de ${c} para ${p}?`,
    nativeTail:
      'Estas son las opciones entre las que de verdad eliges, y se diferencian en lo que cada una te deja en las manos.',
    updated: (d: string) => `Comprobado con el producto el ${d}`,
    nativeRows: (c: string, p: string) => [
      {
        approach: 'Un conector de analítica',
        shape: `Trae los números de ${p} al chat para que preguntes por seguidores, impresiones o inversión en anuncios en lenguaje normal. Lee. Publicar no entra en lo que hace.`,
      },
      {
        approach: 'Un servidor de prospección',
        shape: `Búsqueda de perfiles, enriquecimiento y mensajes redactados, pensado para encontrar gente más que para publicar. Suelen pedirte pegar una clave de API del proveedor en el conector, así que el proveedor queda entre ${c} y ${p} con una clave y con lo que haya recopilado sobre las personas que buscaste.`,
      },
      {
        approach: 'Un kit de integraciones genérico',
        shape: `Un único endpoint MCP que da acceso a cientos de apps. ${p} es una entrada más del catálogo, y las herramientas que obtienes son las genéricas que ese catálogo expone.`,
      },
      {
        approach: 'Un constructor de flujos',
        shape: `Construyes y mantienes un flujo y luego lo disparas. ${c} es un nodo dentro de la automatización en vez de lo que la dirige, y cada cambio pasa por editar el flujo.`,
      },
      {
        approach: 'Una extensión de navegador',
        shape: `Maneja ${p} dentro de tu propia pestaña con la sesión abierta. No hay nada que autorizar, y nada autorizado tampoco: es tu sesión siendo automatizada, que es justo lo que el Acuerdo de Usuario de ${p} trata de forma más explícita.`,
      },
      {
        approach: 'Antwork, un conector de publicación',
        shape: `Redactar, programar y publicar en ${p} son herramientas de primera clase, contra la API oficial de ${p} y con los permisos que concediste, con los límites reales de la plataforma validados en el servidor. ${c} las maneja desde la conversación. Sin clave de API de terceros.`,
        ours: true,
      },
    ],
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
