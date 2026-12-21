import React from 'react'
import { Metadata } from 'next'
import Image from 'next/image'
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
import {
  ContextBar,
  GUTTER,
} from '@/components/automate/automate-chrome'
import { cn } from '@/lib/utils'
import { resolveClientAngle } from '@/lib/client-angle-server'
import { Link } from '@/i18n/routing'
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Bot,
  Check,
  Images,
  Layers,
  LayoutGrid,
  Ruler,
  ShieldCheck,
  Smartphone,
  UserCheck,
  X,
} from 'lucide-react'
import { CopyButton } from '@/components/docs/copy-button'
import { isHeroConnectClient } from '@/components/automate/hero-connect'
import { AskCards, type AskCardsLabels } from '@/components/automate/ask-cards'
import { ASK_CARDS } from '@/lib/automate-ask-cards'
import { AntworkLinks, ChatWindow, DraftQuote, ReplyText, ToolChip, UserTurn } from '@/components/automate/chat-proof'
import { ConnectCta } from '@/components/automate/connect-cta'
import { raisedButtonClass } from '@/components/ui/raised-button'
import {
  automationSlug,
  clientFromSlug,
  AUTOMATION_LEAF_PAGES,
  PLATFORM_ANGLE,
  getClientFacts,
  getClientMark,
  getPlatformFacts,
  getPlatformMark,
  freePlanFaq,
  hasAutomationLeafPage,
  hasFreePlanFaq,
  leafAngle,
  type AutomationLocale,
  type LeafAngle,
  UPLOAD_CAP,
} from '@/lib/automation-pages'
import { MAX_VIDEO_PDF_UPLOAD_BYTES } from '@/lib/media/upload-limits'
import { ANTWORK_MCP_URL, CHATGPT_APP_URL, type McpClientId } from '@/lib/mcp-install'
import { PhoneStickyBar, PhoneStickyBarSpacer } from '@/components/automate/phone-sticky-bar'
import { DOT_FIELD_HERO_ID, DotFieldHero, InlineMark } from '@/components/automate/dot-field-hero'
import { DataBlock } from '@/components/automate/data-block'
import { dataBlockFor, dataBlockView } from '@/lib/automate-data-block'
import { CopyCommandCta } from '@/components/automate/copy-command-cta'
import { automateAccent } from '@/lib/automate-accent'
import type { MarkAsset } from '@/components/automate/automate-chrome'
import {
  walkthroughVideoSrc,
  walkthroughVideoStructuredData,
} from '@/components/video/walkthrough-video'
import { LazyPosterVideo } from '@/components/video/lazy-poster-video'
import type { Platform } from '@/lib/platforms/common/text-validations'
import { FaqAccordion } from '@/components/marketing/faq-section'
import { PAID_PLAN_NAMES, PLANS } from '@/lib/billing/entitlements'
import { socialsPath } from '@/components/socials/socials-content'
import { ALL_AT_ONCE_LINK_LABEL, ALL_AT_ONCE_PATH, HERO_NETWORKS } from '@/components/socials/all-at-once-content'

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
 * Eleven pairs, not the old cross product. `AUTOMATION_LEAF_PAGES` carries the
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

  const faq = buildFaq(
    l,
    c.name,
    p.displayName,
    p.textLimit,
    leaf,
    client === 'chatgpt',
    platform,
    hasFreePlanFaq(client, platform, l)
  )
  const guide = clientAngle.video?.chapters && clientAngle.guideSteps ? clientAngle.video : null

  const sampleDraft = t.sampleDraft()
  const clientMark = getClientMark(client)
  const platformMark = getPlatformMark(platform)

  const groups = platformAngle.promptGroups
  const steps = clientAngle.guideSteps ?? clientAngle.steps
  // The cards fit four to a row. A setup longer than that has its URL step
  // absorb the one after it on this page. The source steps stay as they are:
  // the install modal and the hub's video chapters read them too.
  const cardSteps = steps.length > 4 ? mergeAfterUrlStep(steps, t.mergedUrlTitle) : steps
  const related = relatedLeaves(client, platform, l)
  const answerBody = leaf.answer.replace(/^(Yes|Sí)\.\s*/, '')
  // Original-data block in place of the hero chips, on its test pages only (#258).
  const dataBlock = dataBlockFor(slug, platform)

  // The hero is the dot-field one (H4, antwork.pen): one centred button and no
  // setup card, so the setup band below always carries the steps, and the
  // walkthrough video beside them where there is one.
  const videoOnly = false
  const setupInHeroOnly = false
  // Official app listing instead of a pasted server URL.
  const viaAppDirectory = client === 'chatgpt'
  // The one action: Claude and ChatGPT open the app, Claude Code copies its
  // install command.
  const heroAction = (block: boolean) =>
    isHeroConnectClient(client) ? (
      <ConnectCta
        client={client}
        label={t.dotFieldButton(client)}
        copiedLabel={t.urlCopied(c.name)}
        surface="automate_leaf"
        {...(block ? { block: true } : { hero: true })}
      />
    ) : (
      <CopyCommandCta
        client={client}
        command={c.install}
        label={t.copyCommand}
        copiedLabel={t.commandCopied}
        surface="automate_leaf"
      />
    )
  const proof = (
    <ChatProof
      t={t}
      client={client}
      platform={platform}
      platformName={p.displayName}
      prompt={t.heroPrompt(platform, p.displayName)}
      caption={sampleDraft}
    />
  )

  return (
    // Header and footer are not decoration here: this page shipped without
    // either, which left it outside the site's link graph entirely.
    //
    // Layout follows the 2026-10-09 design, "Page - Automate (Claude ×
    // Instagram) v2" in antwork.pen: full-width bands, each answering the next
    // question a searcher has, in the order they have it.
    <div className="bg-paper text-ink min-h-screen">
      <LandingHeader />

      <DotFieldHero
        accent={automateAccent(client, platform)}
        title={<ComboTitle h1={leaf.h1} platformName={p.displayName} clientMark={clientMark} platformMark={platformMark} />}
        lede={leaf.subhead}
        action={heroAction(false)}
        caption={isHeroConnectClient(client) ? t.fine : `$ ${c.install}`}
        chips={t.dotFieldChips}
        facts={dataBlock ? <DataBlock view={dataBlockView(dataBlock, p.displayName, l)} page={`${localePath}/automate/${slug}/${platform}`} /> : undefined}
      />

      <ContextBar
        crumbs={[
          { label: t.eyebrow, href: '/automate' },
          { label: c.name, href: `/automate/${slug}` },
          { label: p.displayName },
        ]}
        note={t.contextNote(client, formatUpdated(leaf.updated, l))}
      />

      <PhoneStickyBar revealAfter={DOT_FIELD_HERO_ID}>{heroAction(true)}</PhoneStickyBar>

      {/* What to say once it is connected, one card per moment: attach and
          ask, the voice, when it goes out, what came back, a failed post.
          Replaced "In the chat" and "Things to ask" (2026-10-23). */}
      <Band2 id="prompts" eyebrow={t.inChatEyebrow(c.name)} title={t.askTitle(c.name, p.displayName)} sub={t.askSub(c.name)} alt>
        {/* Claude Code's pages kept a chat proof beside the old hero; it now
            opens this band. */}
        {isHeroConnectClient(client) ? null : <div className="w-full max-w-[640px]">{proof}</div>}
        <AskCards
          cards={ASK_CARDS[platform][l]}
          clientName={c.name}
          platformName={p.displayName}
          platformMark={platformMark}
          labels={t.askCards}
        />
      </Band2>

      {/* The extractable answer. An AI Overview or a ChatGPT answer lifts a
          passage and reuses it away from the page, so it names every entity it
          depends on. The facts beside it answer the objections that come with
          the query. */}
      <Band2 eyebrow={t.shortAnswer} title={t.shortQuestion(c.name, p.displayName)} alt>
        <div className="flex flex-col lg:flex-row gap-8 lg:gap-10 p-6 md:p-8 bg-paper border-[1.5px] border-ink rounded-[6px] shadow-[0_4px_0_0_theme(colors.lift)]">
          <div className="flex-1 min-w-0 flex flex-col gap-3">
            <p className="font-ibm-plex text-[22px] font-bold text-ink">{t.yesLine(client)}</p>
            <p className="font-sans text-[15.5px] leading-[26px] text-ink-soft">{answerBody}</p>
            {/* The official listing, as a plain link in the extractable answer:
                for "schedule Instagram posts with ChatGPT" the top AI citation
                was a competitor's own ChatGPT directory page, and a crawler
                only finds ours by following a link to it. */}
            {client === 'chatgpt' ? (
              <a
                href={CHATGPT_APP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="font-sans text-[14px] leading-[22px] text-ink underline decoration-flame underline-offset-4 hover:text-flame transition-colors"
              >
                {t.chatgptListing}
              </a>
            ) : null}
            {platformAngle.compareLink ? (
              <Link
                href={platformAngle.compareLink.href}
                className="font-sans text-[14px] leading-[22px] text-ink underline decoration-flame underline-offset-4 hover:text-flame transition-colors"
              >
                {platformAngle.compareLink.label}
              </Link>
            ) : null}
            {platformAngle.toolLink ? (
              <Link
                href={platformAngle.toolLink.href}
                className="font-sans text-[14px] leading-[22px] text-ink underline decoration-flame underline-offset-4 hover:text-flame transition-colors"
              >
                {platformAngle.toolLink.label}
              </Link>
            ) : null}
          </div>
          <ul className="lg:w-[380px] shrink-0 flex flex-col gap-4 lg:pl-8 lg:border-l border-rule">
            {[...(platformAngle.keyFacts ?? []), t.approvalFact].map((fact, i) => {
              const Icon = [UserCheck, Images, ShieldCheck][i] ?? Check
              return (
                <li key={fact.title} className="flex gap-3">
                  <Icon aria-hidden="true" className="w-[18px] h-[18px] shrink-0 mt-[2px] text-flame" strokeWidth={2} />
                  <span className="flex flex-col gap-[3px]">
                    <span className="font-sans text-[14px] font-semibold text-ink">{fact.title}</span>
                    <span className="font-sans text-[13px] leading-[19px] text-ink-soft">{fact.body}</span>
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      </Band2>

      {setupInHeroOnly ? null : (
        <>
      {/* Setup: the "how" intent, as cards you can follow in one glance. The
          step that needs the server URL carries it with a Copy button; the
          last one shows a first prompt. */}
      <Band2
        id="connect"
        eyebrow={t.setupEyebrow}
        title={videoOnly ? t.videoBandTitle(c.name, p.displayName) : t.setupTitle(c.name, p.displayName, cardSteps.length)}
        sub={videoOnly ? undefined : t.setupSub(client, c.name, clientAngle.prerequisite)}
      >
        {/* The hero card carries the steps for Claude and ChatGPT, so here
            the cards would be a second copy; the video stays. */}
        {videoOnly ? null : (
        <ol className={cn('grid grid-cols-1 md:grid-cols-2 gap-4', cardSteps.length >= 4 ? 'xl:grid-cols-4' : 'lg:grid-cols-3')}>
          {cardSteps.map((step, i) => (
            <li
              key={step.title}
              className="flex flex-col gap-3 p-6 bg-paper border border-[#D8D3C9] rounded-[6px]"
            >
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 shrink-0 flex items-center justify-center rounded-full bg-ink font-mono text-[12px] font-bold text-white">
                  {i + 1}
                </span>
                <span className="ml-auto font-mono text-[10.5px] tracking-[0.06em] uppercase text-ink-muted">
                  {t.stepLabel(i + 1, cardSteps.length)}
                </span>
              </div>
              <span className="font-ibm-plex text-[18px] font-bold leading-snug text-ink">{step.title}</span>
              {/* The shared setup copy is written around the walkthrough,
                  which demos LinkedIn; on another platform's page it names
                  that platform instead. */}
              {/* `overflow-wrap:anywhere`: a long unbroken token (a URL) in the
                  copy would otherwise run out of the card. */}
              <span className="font-sans text-[14px] leading-[22px] text-ink-soft [overflow-wrap:anywhere]">
                {platform === 'linkedin' ? step.body : step.body.replace(/\bLinkedIn\b/g, p.displayName)}
              </span>
              {'copyUrl' in step && step.copyUrl ? (
                <span className="mt-auto flex items-center gap-2 pl-3 pr-2 py-2 bg-band border border-rule rounded-[4px]">
                  <span className="flex-1 min-w-0 break-all font-mono text-[12px] leading-[17px] text-ink">{ANTWORK_MCP_URL}</span>
                  <CopyButton value={ANTWORK_MCP_URL} label={t.copy} copiedLabel={t.copied} />
                </span>
              ) : null}
              {i === cardSteps.length - 1 && groups ? (
                <span className="mt-auto px-3 py-2 bg-band rounded-[4px] font-sans text-[12.5px] italic leading-[19px] text-ink">
                  &ldquo;{groups.create[0]}&rdquo;
                </span>
              ) : null}
            </li>
          ))}
        </ol>
        )}
        {t.mobileTip(client) && !isHeroConnectClient(client) ? (
          <div className="flex items-start gap-3 px-[18px] py-3.5 bg-flame-tint border border-[#F2C9A8] rounded-[6px]">
            <Smartphone aria-hidden="true" className="w-[18px] h-[18px] shrink-0 mt-[2px] text-flame" strokeWidth={2} />
            <p className="font-sans text-[14px] leading-[21px] text-ink">{t.mobileTip(client)}</p>
          </div>
        ) : null}
        {guide ? (
          <div className="flex flex-col md:flex-row md:items-center gap-6 pt-2">
            {/* Several screens below the fold: the poster waits for the scroll
                instead of competing with the first paint (#3332). */}
            <LazyPosterVideo
              controls
              playsInline
              preload="none"
              poster={guide.poster}
              src={walkthroughVideoSrc(guide.file)}
              aria-label={guide.title}
              className={cn('w-full shrink-0 bg-ink border-[1.5px] border-ink rounded-[6px]', videoOnly ? 'md:w-[560px]' : 'md:w-[320px]')}
              style={{ aspectRatio: guide.aspect ?? 16 / 9 }}
            >
              {guide.captions
                ? Object.entries(guide.captions).map(([lang, url]) => (
                    <track key={lang} kind="captions" srcLang={lang} src={url} label={lang.toUpperCase()} default={lang === l} />
                  ))
                : null}
            </LazyPosterVideo>
            <div className="flex flex-col gap-1.5">
              <span className="font-ibm-plex text-[18px] font-bold text-ink">
                {videoOnly ? t.videoLength(Math.round(guide.duration)) : t.videoTitle(Math.round(guide.duration))}
              </span>
              <span className="font-sans text-[14px] leading-[21px] text-ink-soft">{guide.note}</span>
            </div>
          </div>
        ) : null}
      </Band2>
        </>
      )}


      {/* What the platform accepts: a pre-flight check, read from
          platform-rules.json through the same accessors the publisher uses. */}
      <Band2 id="accepts" eyebrow={t.acceptsEyebrow} title={t.acceptsTitle(p.displayName)} sub={t.acceptsSub(c.name)}>
        <dl className="flex flex-col border-[1.5px] border-ink rounded-[6px] overflow-hidden">
          {acceptsRows(p, t, isEs, platformAngle).map((row, i) => (
            <div
              key={row.label}
              className={cn(
                'grid grid-cols-1 md:grid-cols-[160px_minmax(0,340px)_minmax(0,1fr)] gap-1 md:gap-6 px-6 py-4 items-center',
                i % 2 ? 'bg-band' : 'bg-paper',
                i ? 'border-t border-rule' : ''
              )}
            >
              <dt className="font-mono text-[12px] font-semibold tracking-[0.05em] text-[#8C857D]">{row.label}</dt>
              <dd className="font-sans text-[15px] font-semibold text-ink">{row.value}</dd>
              <dd className="font-sans text-[14px] leading-[21px] text-ink-soft">{row.note}</dd>
            </div>
          ))}
        </dl>
      </Band2>

      {/* The options. ChatGPT answers these queries by recommending an
          automation tool or a custom build, so the page compares the three
          honestly, including when an automation tool is the better fit. */}
      <Band2 id="options" eyebrow={t.optionsEyebrow} title={t.optionsTitle(c.name, p.displayName)} sub={t.optionsSub} alt>
        {/* Phones get one card per option; the table needs a tablet's width. */}
        <div className="md:hidden flex flex-col gap-3">
          {t.optionsCols.map((col, ci) => (
            <div
              key={col}
              className={cn(
                'flex flex-col rounded-[6px] overflow-hidden border-[1.5px]',
                ci === 0 ? 'border-ink bg-flame-tint' : 'border-[#D8D3C9] bg-paper'
              )}
            >
              <span className={cn('px-4 py-3 font-sans text-[14px] font-bold', ci === 0 ? 'bg-flame text-ink' : 'bg-ink text-white')}>
                {col}
              </span>
              <dl className="flex flex-col">
                {t.optionsRows(c.name, platform, viaAppDirectory).map((row) => (
                  <div key={row[0]} className="flex flex-col gap-0.5 px-4 py-2.5 border-t border-rule first:border-t-0">
                    <dt className="font-mono text-[10.5px] font-semibold tracking-[0.04em] text-[#8C857D]">{row[0]}</dt>
                    <dd className={cn('flex items-center gap-2 font-sans text-[14px] leading-[20px] text-ink', ci === 0 && 'font-semibold')}>
                      {ci === 0 ? <Check aria-hidden="true" className="w-3.5 h-3.5 shrink-0 text-ok" strokeWidth={2.5} /> : null}
                      {row[ci + 1]}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full min-w-[700px] border-separate border-spacing-0 border-[1.5px] border-ink rounded-[6px] overflow-hidden bg-paper text-left">
            <thead>
              <tr>
                <th className="w-[220px] bg-ink px-[18px] py-3.5" />
                {t.optionsCols.map((col, i) => (
                  <th
                    key={col}
                    scope="col"
                    className={cn('px-[18px] py-3.5 font-sans text-[13.5px] font-bold', i === 0 ? 'bg-flame text-ink' : 'bg-ink text-white')}
                  >
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {t.optionsRows(c.name, platform, viaAppDirectory).map((row) => (
                <tr key={row[0]}>
                  <th scope="row" className="px-[18px] py-[13px] bg-band border-t border-rule font-mono text-[11.5px] font-semibold tracking-[0.03em] text-[#8C857D] align-middle">
                    {row[0]}
                  </th>
                  {row.slice(1).map((cell, i) => (
                    <td
                      key={i}
                      className={cn(
                        'px-[18px] py-[13px] border-t border-rule font-sans text-[14px] leading-[20px] align-middle',
                        i === 0 ? 'bg-flame-tint font-semibold text-ink' : 'text-ink'
                      )}
                    >
                      {i === 0 ? (
                        <span className="flex items-center gap-2">
                          <Check aria-hidden="true" className="w-3.5 h-3.5 shrink-0 text-ok" strokeWidth={2.5} />
                          {cell}
                        </span>
                      ) : (
                        cell
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="font-sans text-[14px] leading-[22px] text-ink-soft">{t.optionsNote(c.name)}</p>
      </Band2>

      {/* Can / cannot. The boundary is not hedging: being summarised as a
          prospecting or DM tool wins a citation the product then fails. */}
      <Band2 id="does" eyebrow={t.doesEyebrow} title={t.doesTitle(c.name, p.displayName)}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[
            { title: t.canTitle, items: t.canItems(platform), ok: true },
            { title: t.cantTitle, items: platformAngle.cannot ?? [leaf.boundary], ok: false },
          ].map((col) => (
            <div
              key={col.title}
              className={cn('flex flex-col gap-3.5 p-6 border border-[#D8D3C9] rounded-[6px]', col.ok ? 'bg-paper' : 'bg-band')}
            >
              <span className="font-ibm-plex text-[18px] font-bold text-ink">{col.title}</span>
              <ul className="flex flex-col gap-2.5">
                {col.items.map((item) => (
                  <li key={item} className="flex gap-2.5 font-sans text-[14.5px] leading-[21px] text-ink">
                    {col.ok ? (
                      <Check aria-hidden="true" className="w-4 h-4 shrink-0 mt-[3px] text-ok" strokeWidth={2.5} />
                    ) : (
                      <X aria-hidden="true" className="w-4 h-4 shrink-0 mt-[3px] text-danger" strokeWidth={2.5} />
                    )}
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Band2>

      {/* FAQ, as an accordion: the first answer open, the rest a tap away. */}
      <Band2 id="questions" eyebrow={t.faqEyebrow} title={t.faqTitle(c.name, p.displayName)} alt>
        <FaqAccordion items={faq.map(({ question, answer, node }) => ({ question, answer: node ?? answer }))} />
      </Band2>

      {/* Keep going: the sibling pairs, and the same platform from the other
          assistant. */}
      <Band2 eyebrow={t.keepGoing} title={t.relatedTitle(c.name)}>
        {/* Each with the two logos it joins (antwork.pen, "Automate leaf · Keep
            going — A"), then the wider links as chips. */}
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {related.map((r) => (
            <li key={r.href}>
              <Link
                href={r.href}
                className="group flex h-full flex-col gap-3.5 p-[18px] bg-white border border-[#D8D3C9] rounded-[10px] hover:border-ink transition-colors"
              >
                <span className="flex items-center">
                  <span className="flex">
                    {r.marks.map((m, i) => (
                      <span
                        key={i}
                        className={cn(
                          'flex h-10 w-10 items-center justify-center rounded-[10px] border border-[#D8D3C9] bg-white',
                          i > 0 && '-ml-1.5 ring-2 ring-paper'
                        )}
                      >
                        {m ? (
                          <Image
                            src={m.src}
                            alt=""
                            aria-hidden
                            width={22}
                            height={22}
                            unoptimized
                            className={cn('h-[22px] w-[22px] object-contain', m.invert && 'brightness-0')}
                          />
                        ) : null}
                      </span>
                    ))}
                  </span>
                  <ArrowUpRight aria-hidden="true" className="ml-auto h-4 w-4 text-flame" strokeWidth={2} />
                </span>
                <span className="flex flex-col gap-[3px]">
                  <span className="font-ibm-plex text-[16px] font-bold leading-tight text-ink">{r.title}</span>
                  <span className="font-sans text-[13px] text-ink-soft">{r.sub}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <ul className="flex flex-wrap gap-2.5">
          {[
            { href: '/automate', label: t.linkIndex, Icon: Bot },
            { href: `/automate/${slug}`, label: t.linkHub(c.name), Icon: LayoutGrid },
            { href: '/docs/mcp', label: t.linkClientDocs, Icon: BookOpen },
            { href: socialsPath(platform), label: t.linkPlatform(p.displayName), Icon: Ruler },
            // The one-clip-to-every-network how-to, from the four networks it
            // names; English only, like the page.
            ...(!isEs && (HERO_NETWORKS as readonly string[]).includes(platform)
              ? [{ href: ALL_AT_ONCE_PATH, label: ALL_AT_ONCE_LINK_LABEL, Icon: Layers }]
              : []),
          ].map(({ href, label, Icon }) => (
            <li key={href}>
              <Link
                href={href as never}
                className="inline-flex items-center gap-1.5 rounded-full border border-rule bg-band px-3 py-1.5 font-sans text-[13px] font-medium text-ink hover:border-ink transition-colors"
              >
                <Icon aria-hidden="true" className="h-[13px] w-[13px] text-ink-soft" strokeWidth={2} />
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </Band2>


      <LandingFooter
        cta={{
          title: t.ctaTitle(p.displayName, c.name),
          description: t.ctaBody(client),
          // The page's own action, signed in or not: the connector's OAuth
          // step is where an account gets made, so /login is never the way in.
          action: isHeroConnectClient(client) ? (
            <ConnectCta
              client={client}
              label={t.ctaButton(c.name, p.displayName)}
              copiedLabel={t.urlCopied(c.name)}
              surface="automate_leaf_footer"
              size="lg"
            />
          ) : (
            <a href="#connect" className={raisedButtonClass('primary', 'lg', 'self-start md:self-end')}>
              {t.ctaButton(c.name, p.displayName)}
              <ArrowRight aria-hidden="true" className="w-4 h-4" strokeWidth={2.5} />
            </a>
          ),
        }}
      />

      {/* Room for the phone's sticky Connect bar, so it never covers the footer. */}
      <PhoneStickyBarSpacer />

      <StructuredData
        data={[
          /* Built from the same steps the page renders, so it cannot drift. */
          {
            '@context': 'https://schema.org',
            '@type': 'HowTo',
            name: title,
            description: leaf.answer,
            step: steps.map((step, i) => ({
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

type Labels = (typeof LABELS)['en'] | (typeof LABELS)['es']

/**
 * One band of the page: full width, its own background, a mono eyebrow over a
 * display title and an optional line under it. The design alternates paper and
 * band so each question reads as its own block.
 */
/**
 * The combo page's h1 in the dot-field hero: the leaf's own words ("Post to
 * LinkedIn from Claude"), split before "from"/"desde" into two lines, each
 * name led by its mark.
 */
function ComboTitle({
  h1,
  platformName,
  clientMark,
  platformMark,
}: {
  h1: readonly string[]
  platformName: string
  clientMark: MarkAsset | null
  platformMark: MarkAsset | null
}) {
  const [pre = '', name = '', post = ''] = h1
  const split = pre.match(/^(.*?)\s+(from|desde)$/)
  const first = split ? split[1] : pre
  const joiner = split ? split[2] : ''
  // Lookarounds, not word boundaries: "X (Twitter)" ends in a bracket.
  const at = first.search(new RegExp(`(?<!\\w)${platformName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w)`))
  const line = 'inline-flex flex-wrap items-center justify-center gap-x-[0.22em]'
  return (
    <>
      <span className={line}>
        {at > 0 ? (
          <>
            {first.slice(0, at).trim()}
            <span className="inline-flex items-center gap-[0.18em]">
              <InlineMark mark={platformMark} />
              {first.slice(at)}
            </span>
          </>
        ) : (
          first
        )}
      </span>
      <span className={line}>
        {joiner}
        <span className="inline-flex items-center gap-[0.18em]">
          <InlineMark mark={clientMark} />
          {name}
        </span>
        {post ? ` ${post}` : null}
      </span>
    </>
  )
}

function Band2({
  id,
  eyebrow,
  title,
  sub,
  alt,
  children,
}: {
  id?: string
  eyebrow: string
  title: string
  sub?: string | null
  alt?: boolean
  children: React.ReactNode
}) {
  return (
    <section id={id} className={cn('border-t border-rule scroll-mt-20', alt ? 'bg-band' : 'bg-paper')}>
      <div className={cn(GUTTER, 'flex flex-col gap-7 py-14 md:py-[72px]')}>
        <div className="flex flex-col gap-2.5">
          <span className="font-mono text-[11px] font-semibold tracking-[0.14em] uppercase text-[#8C857D]">{eyebrow}</span>
          <h2 className="font-ibm-plex text-[28px] md:text-[34px] font-bold leading-[1.15] tracking-[-0.01em] text-ink">
            {title}
          </h2>
          {sub ? <p className="max-w-[760px] font-sans text-[16px] leading-[25px] text-ink-soft">{sub}</p> : null}
        </div>
        {children}
      </div>
    </section>
  )
}

/**
 * The account on the sample draft. Made up on purpose, and a real-looking one
 * rather than "@yourbrand": a placeholder reads as a template, a named
 * neighbourhood restaurant reads as a post. LinkedIn and Facebook show a Page
 * name, the others a handle.
 */
const PROOF_HANDLE = (platform: string, platformName: string) =>
  platform === 'linkedin' || platform === 'facebook'
    ? `Fennel Street Kitchen · ${platformName} Page`
    : platform === 'x'
      ? '@fennelstreet'
      : '@fennelstreetkitchen'

/**
 * What Antwork can read back from a platform, which decides what the page may
 * promise about voice and metrics.
 *
 * - `linkedin`: LinkedIn closes post history to apps for personal profiles
 *   (r_member_social), so a profile's voice comes from the posts published
 *   through Antwork; a Company Page is read from LinkedIn. Metrics work.
 * - `none`: nothing to read back. No platform is here: TikTok reads back
 *   through `video.list` and `user.info.stats`.
 */
function readBack(platform: string): 'full' | 'linkedin' | 'none' {
  if (platform === 'linkedin') return 'linkedin'
  return 'full'
}

/** Platforms whose post cannot go out without media, and which kind. */
function requiredMedia(platform: string): 'photos' | 'video' | null {
  if (platform === 'instagram') return 'photos'
  if (platform === 'tiktok' || platform === 'youtube') return 'video'
  return null
}

/**
 * The proof: the conversation the reader will have, drawn as the chat really
 * shows it (their ask, the tool call that reads their account, the draft as
 * text and the links into Antwork). Content comes from the pair, so ChatGPT
 * pages show chatgpt.com and a TikTok page asks for the video in Antwork.
 */
function ChatProof({
  t,
  client,
  platform,
  platformName,
  prompt,
  caption,
}: {
  t: Labels
  client: string
  platform: string
  platformName: string
  prompt: string
  caption: string
}) {
  const reads = platform === 'instagram' || platform === 'facebook' || platform === 'x' || platform === 'youtube'
  const media = requiredMedia(platform)
  return (
    <ChatWindow host={client === 'chatgpt' ? 'chatgpt.com' : client === 'claude-code' ? 'Claude Code' : 'claude.ai'}>
      <UserTurn>{prompt}</UserTurn>
      <ToolChip>{reads ? t.toolRead(platformName) : t.toolCheck(platformName)}</ToolChip>
      <ReplyText>{reads ? t.replyVoice : t.replyPlain}</ReplyText>
      <DraftQuote label={t.draftLabel(PROOF_HANDLE(platform, platformName))}>{caption}</DraftQuote>
      <ReplyText>{media ? t.mediaNote(platformName, media) : t.savedNote}</ReplyText>
      <AntworkLinks links={media ? [t.mediaLink(media), t.cardOpen] : [t.cardOpen]} />
    </ChatWindow>
  )
}

/**
 * The rows of "What <platform> accepts": the account requirement first, then
 * every media type, items per post and the text limit, all derived from
 * platform-rules.json. Nothing here is typed by hand.
 */
function acceptsRows(
  p: ReturnType<typeof getPlatformFacts>,
  t: Labels,
  isEs: boolean,
  angle: (typeof PLATFORM_ANGLE)[string]['en']
): { label: string; value: string; note: string }[] {
  const n = (v: number) => v.toLocaleString(isEs ? 'es-ES' : 'en-US')
  const account = angle.keyFacts?.[0]
  return [
    ...(account ? [{ label: t.accountLabel, value: account.title, note: angle.prerequisite ?? account.body }] : []),
    ...p.media.map((m) => {
      // A video or PDF larger than Antwork's upload limit never reaches the
      // platform, so the row states the limit a user actually hits.
      const capped = (m.type === 'video' || m.type === 'document') && m.maxBytes > MAX_VIDEO_PDF_UPLOAD_BYTES
      return {
        label: t.mediaLabel[m.type],
        value: t.mediaValue(m.extensions, capped ? UPLOAD_CAP : m.maxSize),
        note: [m.ceiling, t.perPost(m.maxItems), capped ? t.capNote(m.maxSize) : ''].filter(Boolean).join(' · '),
      }
    }),
    ...(p.maxTotalItems > 1
      ? [{ label: t.itemsLabel, value: t.itemsValue(p.maxTotalItems), note: p.canMixImageAndVideo ? t.canMix : t.cannotMix }]
      : []),
    { label: t.textLabel, value: t.textValue(n(p.textLimit)), note: p.weightedCounting ? t.weightedNote : t.plainNote },
  ]
}

type SetupStep = { title: string; body: string; copyUrl?: boolean }

/**
 * Fold the step after the URL step into it: one card that says paste, then
 * authorize. Leaves the list alone when there is no URL step to fold into.
 */
function mergeAfterUrlStep(steps: SetupStep[], title: string): SetupStep[] {
  const i = steps.findIndex((s) => s.copyUrl)
  if (i < 0 || i === steps.length - 1) return steps
  const merged = { title, body: `${steps[i].body} ${steps[i + 1].body}`, copyUrl: true }
  return [...steps.slice(0, i), merged, ...steps.slice(i + 2)]
}

/** The sibling leaves: this client on other platforms, then this platform from the other client. */
function relatedLeaves(client: string, platform: string, l: AutomationLocale) {
  const name = (id: string) => getClientFacts(id as McpClientId).name
  const pname = (pl: string) => getPlatformFacts(pl as Platform, l).displayName
  const sameClient = AUTOMATION_LEAF_PAGES.filter((x) => x.client === client && x.platform !== platform).map((x) => ({
    href: `/automate/${automationSlug(x.client)}/${x.platform}`,
    title: `${name(x.client)} × ${pname(x.platform)}`,
    sub: PLATFORM_ANGLE[x.platform][l].keyFacts?.[0]?.title ?? '',
    marks: [getClientMark(x.client), getPlatformMark(x.platform)],
  }))
  const samePlatform = AUTOMATION_LEAF_PAGES.filter((x) => x.platform === platform && x.client !== client).map((x) => ({
    href: `/automate/${automationSlug(x.client)}/${x.platform}`,
    title: `${name(x.client)} × ${pname(x.platform)}`,
    sub: LABELS[l].sameFrom(name(x.client)),
    marks: [getClientMark(x.client), getPlatformMark(x.platform)],
  }))
  return [...sameClient.slice(0, 3), ...samePlatform].slice(0, 4)
}

/* -------------------------------------------------------------------------- */
/* Locale-static chrome                                                        */
/* -------------------------------------------------------------------------- */

const LABELS = {
  en: {
    contextNote: (client: string, date: string) =>
      client === 'claude-desktop'
        ? `Updated ${date} · works in claude.ai, desktop and mobile`
        : `Updated ${date}`,
    fine: `Free for ${PLANS.free.accounts} social accounts. No card, no API key.`,
    yesLine: (client: string) => (client === 'chatgpt' ? 'Yes, through an app.' : 'Yes, through a connector.'),
    chatgptListing: 'Antwork in the ChatGPT app directory',
    setupEyebrow: 'Set it up',
    setupSub: (client: string, c: string, prerequisite?: string) =>
      [
        client === 'claude-desktop'
          ? 'About two minutes, on a computer or in the Claude app on your phone.'
          : `A few minutes, in ${c} on the web or the desktop app.`,
        prerequisite,
      ]
        .filter(Boolean)
        .join(' '),
    stepLabel: (i: number, n: number) => `Step ${i} of ${n}`,
    mergedUrlTitle: 'Paste the URL and authorize',
    videoTitle: (s: number) => `Prefer to watch? The whole setup in ${s} seconds.`,
    acceptsEyebrow: 'Before you post',
    acceptsSub: (c: string) =>
      `${c} checks these before it drafts, so a post does not fail at publish time. They come from the same rules Antwork's publisher enforces.`,
    accountLabel: 'Account',
    optionsEyebrow: 'Your options',
    optionsSub: 'Each works. They differ in where the work happens and how much you set up.',
    doesEyebrow: 'What it does',
    faqEyebrow: 'Questions',
    relatedTitle: (c: string) => `${c} with your other accounts`,
    sameFrom: (c: string) => `Same thing, from ${c}`,
    toolRead: (p: string) => `Read your last 15 ${p} posts`,
    toolCheck: (p: string) => `Checked your connected ${p} account`,
    replyVoice: "Here's a draft in the tone of your recent posts. It goes out only once you confirm.",
    replyPlain: "Here's a draft. Nothing goes out until you confirm.",
    draftLabel: (h: string) => `Draft · ${h}`,
    savedNote: 'Saved as a draft in Antwork.',
    mediaNote: (p: string, m: 'photos' | 'video') =>
      m === 'video'
        ? `Saved as a draft. ${p} needs the video before it can go out, so add it in Antwork.`
        : `Saved as a draft. ${p} needs the photos before it can go out, so add them in Antwork.`,
    mediaLink: (m: 'photos' | 'video') => (m === 'video' ? 'Add the video in Antwork' : 'Add the photos in Antwork'),
    cardOpen: 'Open in Antwork',
    // The ask in the hero chat, written to produce the draft shown under it.
    heroPrompt: (platform: string, p: string) =>
      platform === 'tiktok'
        ? 'Write a TikTok caption for a video of our new autumn menu, in our usual voice.'
        : platform === 'youtube'
          ? 'Write the title and description for a video of our autumn menu, in our usual voice.'
          : platform === 'instagram'
          ? 'Write a caption for an Instagram carousel of our autumn menu, in our usual voice.'
          : `Write a ${p} post announcing our autumn menu, in our usual voice.`,
    heroEyebrow: (c: string, p: string) => `${p} connector for ${c}`,
    watchSetup: 'Watch the setup',
    inChatEyebrow: (c: string) => `In ${c}`,
    askTitle: (c: string, p: string) => `Run your ${p} from ${c}`,
    askSub: (c: string) => `Ask ${c} things like these. It shows you the post before anything is scheduled or published.`,
    askCards: {
      kicker: {
        attach: 'Attach and ask',
        voice: 'It sounds like you',
        when: 'You pick the time',
        privacy: 'You pick who sees it',
        learn: 'Ask how it did',
        rhythm: 'Keep a rhythm',
        fix: 'Fix',
        viral: "Find what's going viral",
      },
      scheduled: 'Scheduled',
      fresh: 'New',
      shared: 'What they share',
      usual: 'usual',
      fix: {
        ask: 'My post failed to publish. Find out why and retry it.',
        caption: 'A failed post comes back with the reason. Retrying it is one message.',
        failed: (p: string) => `Failed · ${p} timed out`,
        retried: 'Retried and published',
      },
    } satisfies AskCardsLabels,
    videoBandTitle: (c: string, p: string) => `Watch ${c} connect to ${p}`,
    videoLength: (sec: number) => `The whole setup, in ${sec} seconds`,
    seeSetup: 'See the setup',
    shortQuestion: (c: string, p: string) => `Can ${c} post to ${p}?`,
    approvalFact: {
      title: 'You decide what goes out',
      body: 'Drafting and publishing are separate steps. A post goes out when you ask, or on a schedule you set up.',
    },
    setupTitle: (c: string, p: string, n: number) => `Connect ${c} to ${p} in ${n} steps`,
    mobileTip: (client: string): string | null =>
      client === 'claude-desktop'
        ? 'On your phone? Add it in the Claude app: Settings, Connectors, Add custom connector. Once added, it is in claude.ai and the desktop app too.'
        : null,
    copy: 'Copy',
    copied: 'Copied',
    urlCopied: (c: string) => `URL copied, paste it in ${c}`,
    acceptsTitle: (p: string) => `What ${p} accepts`,
    mediaLabel: { image: 'Images', video: 'Video', gif: 'GIFs', document: 'Documents' } as Record<string, string>,
    mediaValue: (ext: string, size: string) => `${ext}, up to ${size}`,
    capNote: (size: string) => `Antwork's upload limit; the platform takes up to ${size}`,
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
    optionsRows: (c: string, platform: string, viaAppDirectory = false) => [
      ['Where you ask', `In the ${c} chat`, 'In a workflow you build', 'In your own code'],
      ['Setup', viaAppDirectory ? `Connect it from ${c}'s app directory, sign in` : 'Paste one URL, sign in', 'Design a scenario per task', 'Developer app, API access, hosting'],
      [
        'Writes in your voice',
        readBack(platform) === 'none'
          ? 'From examples you paste in'
          : readBack(platform) === 'linkedin'
            ? 'From the posts you made through it'
            : 'Reads your recent posts',
        'Only what you wire in',
        'Only what you build',
      ],
      ['Schedules and publishes', `Yes, from ${c}`, "On the workflow's trigger", 'If you build it'],
      ['Shows the post first', 'Every time', 'Depends on the workflow', 'Depends on your build'],
      ['Code needed', 'None', 'None', 'Yes'],
    ],
    optionsNote: (c: string) =>
      `An automation tool is the better fit when a post should be triggered by something outside ${c}, like a new row in a spreadsheet. If you want to ask ${c} and see the post, the connector is the shortest path.`,
    doesTitle: (c: string, p: string) => `What ${c} can and cannot do on ${p}`,
    canTitle: 'Can',
    cantTitle: 'Cannot',
    canItems: (platform: string): string[] => [
      'Draft posts in the chat and show them to you before anything goes out',
      ...(readBack(platform) === 'full' ? ['Write in the voice of your recent posts on that account'] : []),
      'Publish now or schedule, and move or cancel what is scheduled',
      readBack(platform) === 'none'
        ? 'Tell you whether each post went out, and why one failed'
        : 'Read how your own posts performed',
      'Draft the same idea for each of your other connected accounts',
    ],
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
    // Illustrative, and deliberately about a real thing that happened rather
    // than lorem: the draft is the product, so a hollow one undersells it.
    // The proof in the hero, so it reads like a post a business would publish,
    // written to fit every platform's limit.
    sampleDraft: () =>
      `Our autumn menu is in. Three new dishes, one returning favourite, and the pumpkin soup we have been testing since August.\n\nTables for Friday are open now.`,
    keepGoing: 'Keep going',
    ctaTitle: (p: string, c: string) => `Your next ${p} post, from ${c}.`,
    ctaBody: (client: string) =>
      client === 'chatgpt'
        ? `Free for ${PLANS.free.accounts} social accounts. Set up in a few minutes.`
        : `Free for ${PLANS.free.accounts} social accounts. Set up in about two minutes.`,
    ctaButton: (c: string, p: string) => `Connect ${c} to ${p}`,
    // The dot-field hero's one button, and its chips.
    dotFieldButton: (client: string) => (client === 'chatgpt' ? 'Open Antwork in ChatGPT' : 'Open Claude with Antwork'),
    dotFieldChips: ['Drafts in your voice', 'Schedule or publish', 'You decide what goes out'],
    copyCommand: 'Copy the install command',
    commandCopied: 'Command copied',
    /* The "native" block. This exists because of what the SERP for "<client>
       <platform> connector" actually contains: the top results are general
       integration toolkits and workflow builders, and one of them ranks with a
       snippet asserting that no native connector exists at all. That is the
       question the reader arrives with, and answering it plainly is worth more
       than another feature list. Deliberately says what each APPROACH leaves
       you holding rather than making claims about any named competitor's
       product, which we cannot keep accurate. */
    updated: (d: string) => `Checked against the product on ${d}`,
    faqTitle: (c: string, p: string) => `${c} and ${p}, answered`,
    linkIndex: 'All agents',
    linkHub: (c: string) => `All platforms for ${c}`,
    linkClientDocs: 'MCP server reference',
    linkPlatform: (p: string) => `${p} limits and media rules`,
    linkSkills: 'Open-source agent skills',
  },
  es: {
    contextNote: (client: string, date: string) =>
      client === 'claude-desktop'
        ? `Actualizado el ${date} · funciona en claude.ai, escritorio y móvil`
        : `Actualizado el ${date}`,
    fine: `Gratis para ${PLANS.free.accounts} cuentas sociales. Sin tarjeta y sin clave de API.`,
    yesLine: (client: string) => (client === 'chatgpt' ? 'Sí, mediante una app.' : 'Sí, mediante un conector.'),
    chatgptListing: 'Antwork en el directorio de apps de ChatGPT',
    setupEyebrow: 'Configúralo',
    setupSub: (client: string, c: string, prerequisite?: string) =>
      [
        client === 'claude-desktop'
          ? 'Unos dos minutos, en el ordenador o en la app de Claude del móvil.'
          : `Unos minutos, en ${c} en la web o en la app de escritorio.`,
        prerequisite,
      ]
        .filter(Boolean)
        .join(' '),
    stepLabel: (i: number, n: number) => `Paso ${i} de ${n}`,
    mergedUrlTitle: 'Pega la URL y autoriza',
    videoTitle: (s: number) => `¿Prefieres verlo? Toda la configuración en ${s} segundos.`,
    acceptsEyebrow: 'Antes de publicar',
    acceptsSub: (c: string) =>
      `${c} comprueba esto antes de redactar, para que una publicación no falle al publicarse. Son las mismas reglas que aplica el publicador de Antwork.`,
    accountLabel: 'Cuenta',
    optionsEyebrow: 'Tus opciones',
    optionsSub: 'Todas funcionan. Cambia dónde ocurre el trabajo y cuánto tienes que configurar.',
    doesEyebrow: 'Qué hace',
    faqEyebrow: 'Preguntas',
    relatedTitle: (c: string) => `${c} con tus otras cuentas`,
    sameFrom: (c: string) => `Lo mismo, desde ${c}`,
    toolRead: (p: string) => `Leídas tus últimas 15 publicaciones de ${p}`,
    toolCheck: (p: string) => `Comprobada tu cuenta conectada de ${p}`,
    replyVoice: 'Aquí tienes un borrador con el tono de tus publicaciones recientes. Solo sale cuando lo confirmes.',
    replyPlain: 'Aquí tienes un borrador. No sale nada hasta que lo confirmes.',
    draftLabel: (h: string) => `Borrador · ${h}`,
    savedNote: 'Guardado como borrador en Antwork.',
    mediaNote: (p: string, m: 'photos' | 'video') =>
      m === 'video'
        ? `Guardado como borrador. ${p} necesita el vídeo para publicarse, así que añádelo en Antwork.`
        : `Guardado como borrador. ${p} necesita las fotos para publicarse, así que añádelas en Antwork.`,
    mediaLink: (m: 'photos' | 'video') => (m === 'video' ? 'Añadir el vídeo en Antwork' : 'Añadir las fotos en Antwork'),
    cardOpen: 'Abrir en Antwork',
    heroPrompt: (platform: string, p: string) =>
      platform === 'tiktok'
        ? 'Escribe el texto de un vídeo de TikTok sobre nuestra nueva carta de otoño, con nuestra voz de siempre.'
        : platform === 'youtube'
          ? 'Escribe el título y la descripción de un vídeo de nuestra carta de otoño, con nuestra voz de siempre.'
          : platform === 'instagram'
          ? 'Escribe el texto de un carrusel de Instagram sobre nuestra carta de otoño, con nuestra voz de siempre.'
          : `Escribe una publicación de ${p} anunciando nuestra carta de otoño, con nuestra voz de siempre.`,
    heroEyebrow: (c: string, p: string) => `Conector de ${p} para ${c}`,
    watchSetup: 'Ver la configuración',
    inChatEyebrow: (c: string) => `En ${c}`,
    askTitle: (c: string, p: string) => `Gestiona tu ${p} desde ${c}`,
    askSub: (c: string) => `Pídele a ${c} cosas como estas. Te enseña la publicación antes de programar o publicar nada.`,
    askCards: {
      kicker: {
        attach: 'Adjunta y pide',
        voice: 'Suena a ti',
        when: 'Tú eliges cuándo',
        privacy: 'Tú eliges quién lo ve',
        learn: 'Pregunta cómo fue',
        rhythm: 'Mantén el ritmo',
        fix: 'Arréglalo',
        viral: 'Descubre qué se hace viral',
      },
      scheduled: 'Programada',
      fresh: 'Nuevo',
      shared: 'Lo que comparten',
      usual: 'lo normal',
      fix: {
        ask: 'Mi publicación no se ha publicado. Averigua por qué y reinténtalo.',
        caption: 'Una publicación fallida vuelve con el motivo. Reintentarla es un mensaje.',
        failed: (p: string) => `Fallida · ${p} no respondió`,
        retried: 'Reintentada y publicada',
      },
    } satisfies AskCardsLabels,
    videoBandTitle: (c: string, p: string) => `Mira cómo se conecta ${c} con ${p}`,
    videoLength: (sec: number) => `Toda la configuración, en ${sec} segundos`,
    seeSetup: 'Ver los pasos',
    shortQuestion: (c: string, p: string) => `¿Puede ${c} publicar en ${p}?`,
    approvalFact: {
      title: 'Tú decides qué sale',
      body: 'Redactar y publicar son pasos separados. Una publicación sale cuando tú lo pides, o según lo que dejes programado.',
    },
    setupTitle: (c: string, p: string, n: number) => `Conecta ${c} con ${p} en ${n} pasos`,
    mobileTip: (client: string): string | null =>
      client === 'claude-desktop'
        ? '¿Desde el móvil? Añádelo en la app de Claude: Ajustes, Conectores, Añadir conector personalizado. Una vez añadido, también está en claude.ai y en la app de escritorio.'
        : null,
    copy: 'Copiar',
    copied: 'Copiado',
    urlCopied: (c: string) => `URL copiada, pégala en ${c}`,
    acceptsTitle: (p: string) => `Qué acepta ${p}`,
    mediaLabel: { image: 'Imágenes', video: 'Vídeo', gif: 'GIFs', document: 'Documentos' } as Record<string, string>,
    mediaValue: (ext: string, size: string) => `${ext}, hasta ${size}`,
    capNote: (size: string) => `Límite de subida de Antwork; la plataforma admite hasta ${size}`,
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
    optionsRows: (c: string, platform: string, viaAppDirectory = false) => [
      ['Dónde lo pides', `En el chat de ${c}`, 'En un flujo que construyes', 'En tu propio código'],
      ['Configuración', viaAppDirectory ? `Conectarlo desde el directorio de apps de ${c} e iniciar sesión` : 'Pegar una URL e iniciar sesión', 'Diseñar un escenario por tarea', 'App de desarrollador, acceso a la API, hosting'],
      [
        'Escribe con tu voz',
        readBack(platform) === 'none'
          ? 'A partir de ejemplos que pegas'
          : readBack(platform) === 'linkedin'
            ? 'A partir de lo que publicaste con él'
            : 'Lee tus publicaciones recientes',
        'Solo lo que conectes',
        'Solo lo que construyas',
      ],
      ['Programa y publica', `Sí, desde ${c}`, 'Cuando se dispara el flujo', 'Si lo construyes'],
      ['Te enseña la publicación antes', 'Siempre', 'Depende del flujo', 'Depende de lo que construyas'],
      ['Código necesario', 'Ninguno', 'Ninguno', 'Sí'],
    ],
    optionsNote: (c: string) =>
      `Una herramienta de automatización encaja mejor cuando la publicación debe dispararse por algo fuera de ${c}, como una fila nueva en una hoja de cálculo. Si quieres pedírselo a ${c} y ver la publicación, el conector es el camino más corto.`,
    doesTitle: (c: string, p: string) => `Qué puede y qué no puede hacer ${c} en ${p}`,
    canTitle: 'Puede',
    cantTitle: 'No puede',
    canItems: (platform: string): string[] => [
      'Redactar publicaciones en el chat y enseñártelas antes de que salga nada',
      ...(readBack(platform) === 'full' ? ['Escribir con la voz de tus publicaciones recientes en esa cuenta'] : []),
      'Publicar ya o programar, y mover o cancelar lo programado',
      readBack(platform) === 'none'
        ? 'Decirte si cada publicación salió, y por qué falló alguna'
        : 'Leer cómo rindieron tus propias publicaciones',
      'Redactar la misma idea para cada una de tus otras cuentas conectadas',
    ],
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
    sampleDraft: () =>
      `Ya está aquí la carta de otoño. Tres platos nuevos, un clásico que vuelve y la crema de calabaza que llevamos probando desde agosto.\n\nYa puedes reservar mesa para el viernes.`,
    keepGoing: 'Sigue',
    ctaTitle: (p: string, c: string) => `Tu próxima publicación de ${p}, desde ${c}.`,
    ctaBody: (client: string) =>
      client === 'chatgpt'
        ? `Gratis para ${PLANS.free.accounts} cuentas sociales. Se configura en unos minutos.`
        : `Gratis para ${PLANS.free.accounts} cuentas sociales. Se configura en unos dos minutos.`,
    ctaButton: (c: string, p: string) => `Conecta ${c} con ${p}`,
    dotFieldButton: (client: string) => (client === 'chatgpt' ? 'Abre Antwork en ChatGPT' : 'Abre Claude con Antwork'),
    dotFieldChips: ['Borradores con tu voz', 'Programa o publica', 'Tú decides qué sale'],
    copyCommand: 'Copia el comando de instalación',
    commandCopied: 'Comando copiado',
    updated: (d: string) => `Comprobado con el producto el ${d}`,
    faqTitle: (c: string, p: string) => `${c} y ${p}, respondido`,
    linkIndex: 'Todos los agentes',
    linkHub: (c: string) => `Todas las plataformas de ${c}`,
    linkClientDocs: 'Referencia del servidor MCP',
    linkPlatform: (p: string) => `Límites y reglas de medios de ${p}`,
    linkSkills: 'Skills de agente de código abierto',
  },
} as const

/**
 * `answer` is the plain text, for the FAQPage JSON-LD; `node`, when present, is
 * what the accordion shows instead, the same words with a link in them.
 */
type FaqItem = { question: string; answer: string; node?: React.ReactNode }

/** "Is it free?" with its last words linked to /pricing. */
function freeFaqItem(l: AutomationLocale, clientName: string): FaqItem {
  const free = freePlanFaq(l, clientName)
  return {
    question: free.question,
    answer: free.answer,
    node: (
      <>
        {free.lead}
        <Link
          href="/pricing"
          className="text-ink underline decoration-flame underline-offset-4 hover:text-flame transition-colors"
        >
          {free.linkText}
        </Link>
        {free.tail}
      </>
    ),
  }
}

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
 *
 * With `freeFaq`, "Is it free?" comes straight after the openers, because it is
 * the follow-up people ask most, and it takes the place of the shared "Do I
 * need a paid account?", which answered the same thing in fewer words. The
 * leaves in `FREE_FAQ_HELD_OUT` keep the old list as it was.
 */
function buildFaq(
  l: AutomationLocale,
  clientName: string,
  platformName: string,
  textLimit: number,
  leaf: LeafAngle,
  viaAppDirectory = false,
  platform = '',
  freeFaq = false
): FaqItem[] {
  const base = baseFaq(l, clientName, platformName, textLimit, leaf.native, viaAppDirectory, platform)
  if (!freeFaq) return [...base.slice(0, 2), ...leaf.faq, ...base.slice(2)]
  const rest = base.slice(2).filter((item) => item.question !== PAID_ACCOUNT_QUESTION[l])
  return [...base.slice(0, 2), freeFaqItem(l, clientName), ...leaf.faq, ...rest]
}

/** The shared plan question that "Is it free?" replaces. */
const PAID_ACCOUNT_QUESTION: Record<AutomationLocale, string> = {
  en: 'Do I need a paid account?',
  es: '¿Necesito una cuenta de pago?',
}

function baseFaq(
  l: AutomationLocale,
  clientName: string,
  platformName: string,
  textLimit: number,
  native: string,
  viaAppDirectory = false,
  platform = ''
): FaqItem[] {
  const history = readBack(platform)
  if (l === 'es') {
    return [
      // Primera a propósito. La página existe para responder "¿puede Claude
      // conectarse a LinkedIn?", y antes no respondía esa pregunta en
      // ninguna parte: empezaba por las claves de API.
      {
        question: `¿Puede ${clientName} conectarse a ${platformName}?`,
        answer: `Sí. Antwork es el conector: ${viaAppDirectory ? `conectas la app oficial de Antwork desde el directorio de apps de ${clientName}` : `añades una URL a ${clientName}`}, apruebas ${platformName} una vez por OAuth y a partir de ahí ${clientName} redacta, programa y publica en tu cuenta desde el propio chat. No hay clave de API, ni extensión de navegador, ni copiar y pegar entre pestañas.`,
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
        question: PAID_ACCOUNT_QUESTION.es,
        answer:
          `No. El plan Free incluye ${PLANS.free.accounts} cuentas conectadas y ${PLANS.free.postsPerMonth} publicaciones al mes en un espacio de trabajo, y la conexión por MCP funciona en todos los planes; solo las herramientas de analítica y de comentarios necesitan ${PAID_PLAN_NAMES.builder} o su prueba. Toda cuenta nueva empieza con una prueba de ${PLANS.trialDays} días de ${PAID_PLAN_NAMES.builder}, sin tarjeta.`,
      },
      {
        question: `¿Publica ${clientName} sin que yo lo vea?`,
        answer: `No, salvo que se lo pidas. Crear un borrador y publicarlo son dos pasos distintos: el agente redacta, te enseña el borrador y solo publica cuando se lo confirmas.`,
      },
      {
        question: `¿Suena el texto a IA?`,
        answer:
          history === 'none'
            ? `Escribe como los ejemplos que le das. ${platformName} aún no deja que Antwork lea tus publicaciones anteriores, así que pega uno o dos textos tuyos que te gusten y el agente sigue su tono y su extensión, hasta ${textLimit.toLocaleString('es-ES')} caracteres.`
            : history === 'linkedin'
              ? `Antwork le pasa al agente las publicaciones recientes de esa cuenta y el agente escribe igual: las de una Página de empresa, leídas de LinkedIn, o las que publicaste con Antwork en un perfil personal, porque LinkedIn no deja a las apps leer su historial. En ${platformName} eso incluye la longitud que el formato premia, hasta ${textLimit.toLocaleString('es-ES')} caracteres.`
              : `Antwork le pasa al agente los posts recientes de esa cuenta, con lo que rindió cada uno, y el agente escribe igual. En ${platformName} eso incluye la longitud que el formato premia, hasta ${textLimit.toLocaleString('es-ES')} caracteres.`,
      },
    ]
  }
  return [
    // First on purpose. The page exists to answer "can Claude connect to
    // LinkedIn", and it used to answer that nowhere — it opened on API keys.
    {
      question: `Can ${clientName} connect to ${platformName}?`,
      answer: `Yes. Antwork is the connector: ${viaAppDirectory ? `you connect Antwork's official app from ${clientName}'s app directory` : `you add one URL to ${clientName}`}, approve ${platformName} once over OAuth, and from then on ${clientName} drafts, schedules and publishes to your account from the chat itself. No API key, no browser extension, no copying between tabs.`,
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
      question: PAID_ACCOUNT_QUESTION.en,
      answer:
        `No. The Free plan covers ${PLANS.free.accounts} connected accounts and ${PLANS.free.postsPerMonth} posts a month in one workspace, and connecting over MCP works on every plan; only the analytics and comment tools need ${PAID_PLAN_NAMES.builder} or its trial. Every new account starts with a ${PLANS.trialDays}-day trial of ${PAID_PLAN_NAMES.builder}, no card needed.`,
    },
    {
      question: `Will ${clientName} post without showing me first?`,
      answer:
        'Not unless you ask it to. Drafting and publishing are two separate steps: the agent writes, shows you the draft, and only publishes when you confirm.',
    },
    {
      question: 'Does the writing sound like AI?',
      answer:
        history === 'none'
          ? `It writes like the examples you give it. ${platformName} does not let Antwork read your past posts yet, so paste a caption or two of yours that you like and the agent follows their tone and length, up to ${textLimit.toLocaleString('en-US')} characters.`
          : history === 'linkedin'
            ? `Antwork hands the agent that account's recent posts and the agent writes to match them: a Company Page's, read from LinkedIn, or for a personal profile the posts you published through Antwork, because LinkedIn does not let apps read a profile's history. On ${platformName} that includes writing to the length the format rewards, up to ${textLimit.toLocaleString('en-US')} characters.`
            : `Antwork hands the agent that account's recent posts, along with how each performed, and the agent writes to match them. On ${platformName} that includes writing to the length the format rewards, up to ${textLimit.toLocaleString('en-US')} characters.`,
    },
  ]
}
