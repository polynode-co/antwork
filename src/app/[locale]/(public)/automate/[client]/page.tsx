import React from 'react'
import Image from 'next/image'
import { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { setRequestLocale } from 'next-intl/server'
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Download,
  Files,
  LayoutGrid,
  ShieldCheck,
} from 'lucide-react'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import { generatePageMetadata, breadcrumbStructuredData, faqStructuredData, siteConfig } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { ContextBar, GUTTER, InstallBlock, Mark } from '@/components/automate/automate-chrome'
import { CopyButton } from '@/components/docs/copy-button'
import { isHeroConnectClient } from '@/components/automate/hero-connect'
import { CopyCommandCta } from '@/components/automate/copy-command-cta'
import { HERO_BUTTON_EXTRA } from '@/components/automate/hero-button'
import { PromptShowcase } from '@/components/automate/prompt-showcase'
import { ConnectCta } from '@/components/automate/connect-cta'
import { DownloadCta } from '@/components/automate/download-cta'
import { PhoneStickyBar, PhoneStickyBarSpacer } from '@/components/automate/phone-sticky-bar'
import { DOT_FIELD_HERO_ID, DotFieldHero, InlineMark } from '@/components/automate/dot-field-hero'
import { automateAccent } from '@/lib/automate-accent'
import { phoneBarFor } from '@/lib/automate-setup'
import { raisedButtonClass } from '@/components/ui/raised-button'
import {
  automationSlug,
  clientFromSlug,
  PLATFORM_ANGLE,
  automationClients,
  automationPlatformsForClient,
  getClientFacts,
  getClientMark,
  getPlatformMark,
  freePlanFaq,
  hasAutomationClient,
  hasAutomationLeafPage,
  type AutomationLocale,
} from '@/lib/automation-pages'
import { ANTWORK_MCP_URL, CHATGPT_APP_URL, MCP_CLIENTS, type McpClientId } from '@/lib/mcp-install'
import { resolveClientAngle } from '@/lib/client-angle-server'
import { CLAUDE_PLUGIN_LISTING_URL, officialListingUrl } from '@/lib/official-listings'
import { walkthroughVideoSrc, walkthroughVideoStructuredData } from '@/components/video/walkthrough-video'
import { LazyPosterVideo } from '@/components/video/lazy-poster-video'
import { FaqAccordion } from '@/components/marketing/faq-section'
import { PLANS } from '@/lib/billing/entitlements'
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated';
import { LISTINGS } from '@/lib/distribution/listings'
import { perplexityPluginEnabled } from '@/lib/perplexity-plugin'

export const revalidate = 3600

// Every client is known at build time, so an unknown segment is a real 404.
export const dynamicParams = false

/**
 * `/automate/<client>` — the hub for one AI app.
 *
 * Built from the 2026-10-09 design ("Page - Automate hub (Claude) v2" and its
 * Claude Code variant in antwork.pen). The leaf pages answer "post to
 * <platform> from <app>"; this page answers the job one level up, "post to
 * social media from <app>": one connector, every platform. The data behind
 * that (DataForSEO + ChatGPT answers, same day): "post to social media with
 * AI" 161/mo and "chatgpt social media" 184/mo in AI search, "claude social
 * media" 90/mo on Google; ChatGPT answers those with pages that run what it
 * is → steps → prompts → an honest caveat, which is the order here.
 *
 * Two jobs it also keeps: the leaf breadcrumbs point here, and the site-wide
 * footer links here, so discovery runs footer → hub → leaf.
 *
 * Chat apps (Claude, ChatGPT) get a chat as the proof and the "In the chat"
 * band; terminal and IDE apps get a terminal. Antwork draws nothing inside any
 * of them since #1843: the result is text everywhere, with links into the web
 * app.
 *
 * Claude's hub (`leadsWithGuides`) differs in three places: the hero names the
 * step that follows the button, its network guides come straight after the
 * hero, each linked by the job it covers, and the FAQ opens with "Is it free?".
 */

const LOCALES: AutomationLocale[] = ['en', 'es']

export async function generateStaticParams() {
  return LOCALES.flatMap((locale) => automationClients().map((client) => ({ locale, client: automationSlug(client) })))
}

type PageParams = { locale: string; client: string }

export async function generateMetadata({ params }: { params: Promise<PageParams> }): Promise<Metadata> {
  const { locale, client: segment } = await params
  // The URL carries the slug (`claude`); everything below keys on the client id.
  const client = clientFromSlug(segment) ?? ''
  const slug = automationSlug(client)
  setRequestLocale(locale)
  if (!hasAutomationClient(client)) return {}

  const l: AutomationLocale = locale === 'es' ? 'es' : 'en'
  const c = getClientFacts(client as McpClientId)
  const t = LABELS[l]

  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'

  const angle = await resolveClientAngle(client, l)

  return generatePageMetadata({
    locale,
    title: angle.metaTitle ?? t.metaTitle(c.name, isChatApp(client)),
    description: t.metaDescription(c.name, client),
    type: 'docs',
    path: `/automate/${slug}`,
    noIndex: isDev,
  })
}

export default async function Page({ params }: { params: Promise<PageParams> }) {
  const { locale, client: segment } = await params
  const client = clientFromSlug(segment) ?? ''
  const slug = automationSlug(client)
  setRequestLocale(locale)

  if (!hasAutomationClient(client)) {
    notFound()
  }

  const isEs = locale === 'es'
  const l: AutomationLocale = isEs ? 'es' : 'en'
  const localePath = isEs ? '/es' : ''

  const c = getClientFacts(client as McpClientId)
  const clientAngle = await resolveClientAngle(client, l)
  const t = LABELS[l]
  const clientMark = getClientMark(client)
  const chatApp = isChatApp(client)
  const title = t.h1(c.name)

  // Counted from the rules file rather than typed, like every number here.
  const platformCount = PUBLIC_PLATFORMS.length
  const platforms = automationPlatformsForClient(client).map((p) => ({
    ...p,
    mark: getPlatformMark(p.platform),
    card: PLATFORM_ANGLE[p.platform][l].card,
    hasGuide: hasAutomationLeafPage(client, p.platform),
  }))
  const guidesFirst = leadsWithGuides(client)
  const platformList = t.list(platforms.map((p) => p.displayName))

  const guide = clientAngle.video?.chapters && clientAngle.guideSteps ? clientAngle.video : null
  const rawSteps = clientAngle.guideSteps ?? clientAngle.steps
  const steps = rawSteps.length > 4 ? mergeAfterUrlStep(rawSteps, t.mergedUrlTitle) : rawSteps
  const catalogUrl = catalogAppUrl(client)
  // Every client but a workflow tool connects from a card in the hero, so the
  // setup band below would only repeat it: it keeps the walkthrough video, if
  // there is one, and otherwise goes.
  const cardInHero = !isWorkflowTool(client)
  // Every hub opens on the dot-field hero (H4, antwork.pen): one centred
  // button and no setup card, so the setup band below always carries the
  // steps, and the walkthrough video beside them where there is one.
  const videoOnly = false
  const setupInHeroOnly = false
  const install = MCP_CLIENTS.find((m) => m.id === client)?.install
  // The page's one action, from how the client installs: a link opens it
  // (Antwork's official listing where the client has one, else its dialog,
  // with the server URL copied to paste there), a command or a URL is copied,
  // and Make opens its own app listing.
  const pluginDownload = clientAngle.pluginDownload
  const heroAction = (block: boolean) => {
    if (pluginDownload) {
      return (
        <DownloadCta client={client} href={pluginDownload.href} label={pluginDownload.label} surface="automate_hub" block={block} />
      )
    }
    if (install?.kind === 'deeplink' || install?.kind === 'deeplink-copy') {
      return (
        <ConnectCta
          client={client}
          label={t.dotFieldButton(client, c.name, install.kind)}
          copiedLabel={t.urlCopied(c.name)}
          surface="automate_hub"
          listing
          {...(block ? { block: true } : { hero: true })}
        />
      )
    }
    if (catalogUrl) {
      return (
        <a
          href={catalogUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={raisedButtonClass('primary', 'lg', block ? 'w-full justify-center' : HERO_BUTTON_EXTRA)}
        >
          {t.dotFieldCatalog(c.name)}
          <ArrowRight aria-hidden="true" className="w-[18px] h-[18px]" strokeWidth={2.5} />
        </a>
      )
    }
    return (
      <CopyCommandCta
        client={client}
        command={c.install}
        label={c.installKind === 'command' ? t.copyCommand : t.copyUrl}
        copiedLabel={c.installKind === 'command' ? t.commandCopied : t.urlCopiedShort}
        surface="automate_hub"
      />
    )
  }
  const heroCaption = pluginDownload
    ? pluginDownload.caption
    : c.installKind === 'command'
      ? `$ ${c.install}`
      : install?.kind === 'paste-url' && !catalogUrl
        ? c.install
        : client === 'claude-desktop'
          ? (
              <>
                <span className="block">{t.claudeNextStep}</span>
                <span className="block">{t.fine}</span>
              </>
            )
          : t.fine
  // The hero's primary, pinned to the bottom of a phone's viewport.
  const phoneBar = phoneBarFor(client, 'hub')

  // The client's own questions. "Can <client> post to social media?" is the
  // short-answer band above, so it is not asked again here; it still leads
  // the FAQ data, where the band's question and answer are the visible text.
  const clientFaq = clientAngle.faq ?? []
  // The same answer the leaves give, first so it is the one shown open.
  const free = guidesFirst ? freePlanFaq(l, c.name) : null
  const faq = free
    ? [
        {
          question: free.question,
          answer: (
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
        },
        ...clientFaq,
      ]
    : clientFaq
  const faqData = [
    { question: t.shortQuestion(c.name), answer: t.answer(client, c.name, c.installKind, platformList, chatApp) },
    ...(free ? [{ question: free.question, answer: free.answer }] : []),
    ...clientFaq,
  ]

  const otherApps = automationClients()
    .filter((id) => id !== client)
    .map((id) => {
      const facts = getClientFacts(id as McpClientId)
      return {
        href: `/automate/${automationSlug(id)}`,
        name: facts.name,
        mark: getClientMark(id),
        how: t.installHow(id, facts.installKind),
      }
    })

  // One row per network, all alike (antwork.pen, "Automate · platforms
  // grid — D"): the logo, the name and which account it posts as.
  const platformGrid = (items: typeof platforms, label: (name: string) => string = (name) => name) => (
    <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      {items.map((p) => (
        <li key={p.platform}>
          <Link
            href={p.href as never}
            className="group flex h-full min-h-[84px] items-center gap-3.5 px-[18px] py-3 bg-white border border-[#D8D3C9] rounded-[8px] hover:border-ink transition-colors"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[11px] bg-band">
              {p.mark ? (
                <Image
                  src={p.mark.src}
                  alt=""
                  aria-hidden
                  width={24}
                  height={24}
                  unoptimized
                  className={cn('h-6 w-6 object-contain', p.mark.invert && 'brightness-0')}
                />
              ) : null}
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
              <span className="font-ibm-plex text-[16px] font-bold leading-tight text-ink">{label(p.displayName)}</span>
              <span className="font-sans text-[13px] leading-[18px] text-ink-soft">{p.card.who}</span>
            </span>
            <ArrowRight
              aria-hidden="true"
              className="h-4 w-4 shrink-0 text-[#8C857D] transition-transform group-hover:translate-x-0.5 group-hover:text-ink"
              strokeWidth={2}
            />
          </Link>
        </li>
      ))}
    </ul>
  )

  // Routing is the hub's real job: each card goes to the pair's guide where
  // one exists, otherwise to the platform's rules page. A hub that leads with
  // its guides names the job in each guide's link and lists the rest apart.
  const platformsBand = (
    <Band id="platforms" eyebrow={t.platformsEyebrow} title={t.platformsTitle(c.name)} sub={t.platformsSub} alt={guidesFirst}>
      {guidesFirst ? (
        <>
          {platformGrid(platforms.filter((p) => p.hasGuide), (name) => t.guideLink(name, c.name))}
          <h3 className="font-ibm-plex text-[20px] font-bold text-ink">{t.morePlatforms(c.name)}</h3>
          {platformGrid(platforms.filter((p) => !p.hasGuide))}
        </>
      ) : (
        platformGrid(platforms)
      )}
    </Band>
  )

  return (
    <div className="bg-paper text-ink min-h-screen">
      <LandingHeader />

      <DotFieldHero
        accent={automateAccent(client)}
        title={
          <span className="inline-flex flex-wrap items-center justify-center gap-x-[0.22em]">
            {clientAngle.heroPrefix ?? t.dotFieldPrefix}
            <span className="inline-flex items-center gap-[0.18em]">
              <InlineMark mark={clientMark} />
              {c.name}
            </span>
          </span>
        }
        lede={isWorkflowTool(client) ? t.dotFieldLedeWorkflow(c.name) : t.dotFieldLede(c.name)}
        action={heroAction(false)}
        caption={heroCaption}
        chips={isWorkflowTool(client) ? t.dotFieldChipsWorkflow(platformCount) : t.dotFieldChips(platformCount)}
      />

      <ContextBar
        crumbs={[{ label: t.eyebrow, href: '/automate' }, { label: c.name }]}
        note={t.contextNote(client)}
      />

      {/* On a phone: the same action once the hero has scrolled away, or the
          setup steps for a client that only installs on a computer. */}
      {phoneBar ? (
        <PhoneStickyBar revealAfter={DOT_FIELD_HERO_ID}>
          {phoneBar.kind === 'connect' ? (
            heroAction(true)
          ) : (
            <a href={phoneBar.href} className={raisedButtonClass('primary', 'md', 'w-full justify-center')}>
              {t.connect(c.name)}
              <ArrowRight aria-hidden="true" className="w-[15px] h-[15px]" strokeWidth={2.5} />
            </a>
          )}
        </PhoneStickyBar>
      ) : null}

      {guidesFirst ? platformsBand : null}

      {/* What it looks like once connected: a request, Antwork's steps and the
          result, in the client's own window. Not for a workflow tool, which
          runs unattended and only drafts. */}
      {/* n8n and Make kept a drawn workflow run beside their old hero; it now
          opens the page under the dot-field hero. */}
      {isWorkflowTool(client) ? (
        <Band id="prompts" eyebrow={t.workflowEyebrow(c.name)} title={t.workflowBandTitle(c.name)}>
          <div className="w-full max-w-[640px]">
            <WorkflowProof t={t} appName={c.name} />
          </div>
        </Band>
      ) : null}

      {cardInHero ? (
        <Band id="prompts" eyebrow={t.promptsEyebrow} title={t.promptsTitle(c.name)} sub={t.promptsSub} centered>
          <PromptShowcase
            variant={promptVariant(client)}
            locale={l}
            clientName={c.name}
            clientLogo={clientMark}
            labels={{ ...t.showcase, ask: t.showcase.ask(c.name) }}
          />
        </Band>
      ) : null}

      {/* The extractable answer: names every platform and the protocol, so it
          survives being lifted into an AI answer away from the page. */}
      <Band eyebrow={t.shortAnswer} title={t.shortQuestion(c.name)} alt>
        <div className="flex flex-col lg:flex-row gap-8 lg:gap-10 p-6 md:p-8 bg-paper border-[1.5px] border-ink rounded-[6px] shadow-[0_4px_0_0_theme(colors.lift)]">
          <div className="flex-1 min-w-0 flex flex-col gap-3">
            <p className="font-ibm-plex text-[22px] font-bold text-ink">{t.yesLine(client)}</p>
            <p className="font-sans text-[15.5px] leading-[26px] text-ink-soft">
              {t.answer(client, c.name, c.installKind, platformList, chatApp)}
            </p>
            {/* The official listing, as a plain link in the extractable answer:
                for "schedule Instagram posts with ChatGPT" the top AI citation
                was a competitor's own ChatGPT directory page, and a crawler
                only finds ours by following a link to it. */}
            {usesChatgptPlugin(client) || client === 'claude-desktop' ? (
              <a
                href={client === 'claude-desktop' ? CLAUDE_PLUGIN_LISTING_URL : CHATGPT_APP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="font-sans text-[14px] leading-[22px] text-ink underline decoration-flame underline-offset-4 hover:text-flame transition-colors"
              >
                {client === 'claude-desktop' ? t.claudeListing : t.chatgptListing}
              </a>
            ) : null}
          </div>
          <ul className="lg:w-[380px] shrink-0 flex flex-col gap-4 lg:pl-8 lg:border-l border-rule">
            {t.facts(platformCount, c.name).map((fact, i) => {
              const Icon = [LayoutGrid, Files, ShieldCheck][i] ?? Check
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
      </Band>

      {guidesFirst ? null : platformsBand}

      {setupInHeroOnly ? null : (
        <>
      {/* Setup, as cards. The URL step carries the server URL with Copy. */}
      <Band
        id="connect"
        eyebrow={t.setupEyebrow}
        title={videoOnly ? t.videoBandTitle(c.name) : t.setupTitle(c.name, steps.length)}
        sub={videoOnly ? undefined : t.setupSub(client, c.name, clientAngle.prerequisite)}
        // The bands alternate: with the platforms moved up, this one flips.
        alt={!guidesFirst}
      >
        {/* A plugin download needs no server URL; its fallback card has one.
            Nor does a client added from its official listing: ChatGPT's block
            is a link to it, and Claude's would be a URL to paste. */}
        {!guide && !pluginDownload && (c.installKind === 'deeplink' || !officialListingUrl(client)) ? (
          <InstallBlock facts={c} labels={t} />
        ) : null}
        {/* The hero card carries Claude's and ChatGPT's steps; here they would
            be a second copy, so only the video stays. */}
        {videoOnly ? null : (
        <ol className={cn('grid grid-cols-1 md:grid-cols-2 gap-4', steps.length >= 4 ? 'xl:grid-cols-4' : 'lg:grid-cols-3')}>
          {steps.map((step, i) => (
            <li key={step.title} className="flex flex-col gap-3 p-6 bg-paper border border-[#D8D3C9] rounded-[6px]">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 shrink-0 flex items-center justify-center rounded-full bg-ink font-mono text-[12px] font-bold text-white">
                  {i + 1}
                </span>
                <span className="ml-auto font-mono text-[10.5px] tracking-[0.06em] uppercase text-ink-muted">
                  {t.stepLabel(i + 1, steps.length)}
                </span>
              </div>
              <span className="font-ibm-plex text-[18px] font-bold leading-snug text-ink">{step.title}</span>
              {/* The shared setup copy is written around the walkthrough,
                  which demos LinkedIn; the hub covers every platform. */}
              {/* `overflow-wrap:anywhere`: a long unbroken token (a URL) in the
                  copy would otherwise run out of the card. */}
              <span className="font-sans text-[14px] leading-[22px] text-ink-soft [overflow-wrap:anywhere]">
                {step.body.replace(/\byour LinkedIn\b/g, t.yourAccounts).replace(/\btu LinkedIn\b/g, t.yourAccounts)}
              </span>
              {'copyUrl' in step && step.copyUrl ? (
                <span className="mt-auto flex items-center gap-2 pl-3 pr-2 py-2 bg-band border border-rule rounded-[4px]">
                  <span className="flex-1 min-w-0 break-all font-mono text-[12px] leading-[17px] text-ink">{ANTWORK_MCP_URL}</span>
                  <CopyButton value={ANTWORK_MCP_URL} label={t.copy} copiedLabel={t.copied} iconOnly />
                </span>
              ) : null}
              {'link' in step && step.link ? (
                <a
                  href={step.link.href}
                  download
                  className={raisedButtonClass('neutral', 'md', 'mt-auto self-start gap-1.5')}
                >
                  {step.link.label}
                  <Download aria-hidden="true" className="w-[14px] h-[14px]" strokeWidth={2.5} />
                </a>
              ) : null}
            </li>
          ))}
        </ol>
        )}
        {/* Other ways in (Perplexity: the GitHub import and the plain
            connector), each with the value it asks for and Copy. */}
        {clientAngle.otherPaths ? (
          <div className="flex flex-col gap-4">
            <h3 className="font-ibm-plex text-[20px] font-bold text-ink">{clientAngle.otherPaths.title}</h3>
            <ul className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {clientAngle.otherPaths.items.map((item) => (
                <li key={item.title} className="flex flex-col gap-3 p-6 bg-paper border border-[#D8D3C9] rounded-[6px]">
                  <span className="font-ibm-plex text-[18px] font-bold leading-snug text-ink">{item.title}</span>
                  <span className="font-sans text-[14px] leading-[22px] text-ink-soft [overflow-wrap:anywhere]">{item.body}</span>
                  {item.copy ? (
                    <span className="mt-auto flex items-center gap-2 pl-3 pr-2 py-2 bg-band border border-rule rounded-[4px]">
                      <span className="flex-1 min-w-0 break-all font-mono text-[12px] leading-[17px] text-ink">{item.copy}</span>
                      <CopyButton value={item.copy} label={t.copy} copiedLabel={t.copied} iconOnly />
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {/* A sibling hub the reader may have meant (Gemini CLI and Antigravity
            CLI, split by how you sign in to Google). */}
        {clientAngle.seeAlso ? (
          <p className="font-sans text-[15px] leading-[24px] text-ink">
            {clientAngle.seeAlso.before}
            <Link
              href={`/automate/${automationSlug(clientAngle.seeAlso.client)}` as never}
              className="font-semibold underline decoration-flame underline-offset-4 hover:text-flame transition-colors"
            >
              {clientAngle.seeAlso.label}
            </Link>
            {clientAngle.seeAlso.after}
          </p>
        ) : null}
        {WORKFLOW_TEMPLATES[client] ? (
          <a
            href={WORKFLOW_TEMPLATES[client]}
            download
            className="self-start inline-flex items-center gap-1.5 font-sans text-[14px] font-semibold text-ink underline decoration-flame underline-offset-4 hover:text-flame transition-colors"
          >
            {t.templateLink(c.name)}
            <ArrowUpRight aria-hidden="true" className="w-[14px] h-[14px]" strokeWidth={2.5} />
          </a>
        ) : null}
        {/* Antwork's own app in the tool's catalog: an ordinary dofollow
            outbound link, beside the MCP Client steps above. */}
        {catalogUrl ? (
          <div className="flex flex-col md:flex-row md:items-center gap-4 px-[18px] py-4 bg-paper border border-[#D8D3C9] rounded-[6px]">
            <p className="flex-1 font-sans text-[14px] leading-[22px] text-ink">{t.catalogNote(c.name)}</p>
            <a
              href={catalogUrl}
              target="_blank"
              rel="noopener"
              className={raisedButtonClass('neutral', 'md', 'self-start md:self-center shrink-0 gap-1.5')}
            >
              {t.catalogButton(c.name)}
              <ArrowUpRight aria-hidden="true" className="w-[14px] h-[14px]" strokeWidth={2.5} />
            </a>
          </div>
        ) : null}
        {clientAngle.video ? (
          <div className="flex flex-col md:flex-row md:items-center gap-6 pt-2">
            {/* Below the fold: the poster waits for the scroll (#3332). */}
            <LazyPosterVideo
              controls
              playsInline
              preload="none"
              poster={clientAngle.video.poster}
              src={walkthroughVideoSrc(clientAngle.video.file)}
              aria-label={clientAngle.video.title}
              className={cn('w-full shrink-0 bg-ink border-[1.5px] border-ink rounded-[6px]', videoOnly ? 'md:w-[560px]' : 'md:w-[320px]')}
              style={{ aspectRatio: clientAngle.video.aspect ?? 16 / 9 }}
            >
              {clientAngle.video.captions
                ? Object.entries(clientAngle.video.captions).map(([lang, url]) => (
                    <track key={lang} kind="captions" srcLang={lang} src={url} label={lang.toUpperCase()} default={lang === l} />
                  ))
                : null}
            </LazyPosterVideo>
            <div className="flex flex-col gap-1.5">
              <span className="font-ibm-plex text-[18px] font-bold text-ink">
                {videoOnly
                  ? t.videoLength(Math.round(clientAngle.video.duration))
                  : t.videoTitle(Math.round(clientAngle.video.duration))}
              </span>
              <span className="font-sans text-[14px] leading-[21px] text-ink-soft">{clientAngle.video.note}</span>
            </div>
          </div>
        ) : null}
      </Band>
        </>
      )}

      {/* A workflow tool runs unattended and only drafts: chat prompts that
          schedule, and a table weighing "an automation tool" against Antwork,
          would both contradict the page. */}
      {isWorkflowTool(client) ? null : (
        <>

      {/* The options, compared on approach rather than on named products. */}
      <Band id="options" eyebrow={t.optionsEyebrow} title={t.optionsTitle(c.name)} sub={t.optionsSub} alt>
        <div className="md:hidden flex flex-col gap-3">
          {t.optionsCols.map((col, ci) => (
            <div
              key={col}
              className={cn(
                'flex flex-col rounded-[6px] overflow-hidden border-[1.5px]',
                ci === 0 ? 'border-ink bg-flame-tint' : 'border-[#D8D3C9] bg-paper'
              )}
            >
              <span className={cn('px-4 py-3 font-sans text-[14px] font-bold', ci === 0 ? 'bg-flame text-ink' : 'bg-ink text-white')}>{col}</span>
              <dl className="flex flex-col">
                {t.optionsRows(c.name).map((row) => (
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
              {t.optionsRows(c.name).map((row) => (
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
      </Band>
        </>
      )}

      {faq.length > 0 ? (
        <Band id="questions" eyebrow={t.faqEyebrow} title={t.faqTitle(c.name)}>
          <FaqAccordion items={faq} />
        </Band>
      ) : null}

      {/* Other apps, each with its own mark and how it installs. */}
      <Band eyebrow={t.otherEyebrow} title={t.otherTitle} alt>
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {otherApps.map((app) => (
            <li key={app.href}>
              <Link
                href={app.href as never}
                className="flex items-center gap-3 h-full px-[18px] py-4 bg-paper border border-[#D8D3C9] rounded-[6px] hover:border-ink transition-colors"
              >
                <Mark mark={app.mark} label={app.name} size="md" />
                <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                  <span className="font-sans text-[15px] font-semibold text-ink">{app.name}</span>
                  <span className="font-sans text-[13px] text-ink-muted">{app.how}</span>
                </span>
                <ArrowUpRight aria-hidden="true" className="w-[15px] h-[15px] shrink-0 text-flame" strokeWidth={2} />
              </Link>
            </li>
          ))}
        </ul>
        <p className="flex flex-wrap gap-x-5 gap-y-1.5 font-sans text-[13.5px] text-ink-soft">
          {[
            { href: '/automate', label: t.linkIndex },
            { href: '/socials', label: t.linkSocials },
            // The assistants that answer in WhatsApp or Telegram link to the
            // pages that compare them.
            ...(client === 'muse' || client === 'openclaw' || client === 'hermes'
              ? [{ href: '/automate/whatsapp', label: t.linkWhatsApp }]
              : []),
            ...(client === 'openclaw' || client === 'hermes'
              ? [{ href: '/automate/telegram', label: t.linkTelegram }]
              : []),
            { href: '/docs/mcp', label: t.linkClientDocs },
            { href: '/docs/skills', label: t.linkSkills },
          ].map((lnk) => (
            <Link key={lnk.href} href={lnk.href} className="underline decoration-rule underline-offset-4 hover:text-ink">
              {lnk.label}
            </Link>
          ))}
        </p>
      </Band>


      <LandingFooter
        cta={{
          title: t.ctaTitle(c.name),
          description: t.ctaBody(client),
          // The page's own action, signed in or not: the connector's OAuth
          // step is where an account gets made, so /login is never the way in.
          action: isHeroConnectClient(client) ? (
            <ConnectCta
              client={client}
              label={t.connect(c.name)}
              copiedLabel={t.urlCopied(c.name)}
              surface="automate_hub_footer"
              listing
              size="lg"
            />
          ) : (
            <a href="#connect" className={raisedButtonClass('primary', 'lg', 'self-start md:self-end')}>
              {t.connect(c.name)}
              <ArrowRight aria-hidden="true" className="w-4 h-4" strokeWidth={2.5} />
            </a>
          ),
        }}
      />

      {/* Room for the phone's sticky bar, so it never covers the footer. */}
      {phoneBar ? <PhoneStickyBarSpacer /> : null}

      <StructuredData
        data={[
          {
            '@context': 'https://schema.org',
            '@type': 'HowTo',
            name: t.setupTitle(c.name, steps.length),
            step: rawSteps.map((step, i) => ({ '@type': 'HowToStep', position: i + 1, name: step.title, text: step.body })),
          },
          faqStructuredData(faqData),
          breadcrumbStructuredData([
            { name: 'Antwork', url: `${siteConfig.url}${localePath}` },
            { name: t.eyebrow, url: `${siteConfig.url}${localePath}/automate` },
            { name: title, url: `${siteConfig.url}${localePath}/automate/${slug}` },
          ]),
          ...(clientAngle.video ? [walkthroughVideoStructuredData(clientAngle.video, siteConfig.url, l)] : []),
        ]}
      />
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Page-local pieces                                                           */
/* -------------------------------------------------------------------------- */

type Labels = (typeof LABELS)['en'] | (typeof LABELS)['es']

/** Claude's hub: network guides straight after the hero, "Is it free?" first in the FAQ. */
function leadsWithGuides(client: string): boolean {
  return client === 'claude-desktop'
}

/** n8n and Make: automation tools that call Antwork from a workflow, unattended. */
function isWorkflowTool(client: string): boolean {
  return client === 'n8n' || client === 'make'
}

/** An importable workflow for a workflow tool's hub, served from /public. */
const WORKFLOW_TEMPLATES: Partial<Record<string, string>> = {
  n8n: '/templates/n8n/rss-to-antwork-drafts.json',
}

/** Antwork's own app page in a workflow tool's catalog, read from the
 *  distribution listing so the URL has one source. Null until it is live. */
function catalogAppUrl(client: string): string | null {
  if (client !== 'make') return null
  const entry = LISTINGS.find((l) => l.id === 'make')
  return entry?.status === 'live' ? entry.profileUrl : null
}

/** Chat apps where Antwork is named a connector rather than an MCP server:
 *  Claude, which adds it from its plugin listing, and the ones that take it
 *  as a custom connector URL. ChatGPT is a chat app too, but goes through
 *  its official app. */
function isConnectorChatApp(client: string): boolean {
  return (
    client === 'claude-desktop' ||
    client === 'grok' ||
    client === 'muse' ||
    client === 'grok-bot' ||
    client === 'claude-duet' ||
    client === 'perplexity' ||
    client === 'le-chat' ||
    client === 'gemini-app'
  )
}

/** Claude, ChatGPT, Grok and the other chat apps: the chat is the proof. */
/** The "What you can ask" window: a chat app's own chat, a terminal for coding tools and agents. */
function promptVariant(client: string): 'chat' | 'terminal' {
  return MCP_CLIENTS.find((m) => m.id === client)?.sourceKind === 'chat' ? 'chat' : 'terminal'
}

/** ChatGPT and OpenAI dots: both reach Antwork through its official ChatGPT app. */
function usesChatgptPlugin(client: string): boolean {
  return client === 'chatgpt' || client === 'openai-dots'
}

function isChatApp(client: string): boolean {
  return usesChatgptPlugin(client) || isConnectorChatApp(client)
}

type SetupStep = { title: string; body: string; copyUrl?: boolean; link?: { href: string; label: string } }

/** Fold the step after the URL step into it, so five steps fit four cards. */
function mergeAfterUrlStep(steps: SetupStep[], title: string): SetupStep[] {
  const i = steps.findIndex((s) => s.copyUrl)
  if (i < 0 || i === steps.length - 1) return steps
  return [...steps.slice(0, i), { title, body: `${steps[i].body} ${steps[i + 1].body}`, copyUrl: true }, ...steps.slice(i + 2)]
}

function Band({
  id,
  eyebrow,
  title,
  sub,
  alt,
  centered,
  children,
}: {
  id?: string
  eyebrow: string
  title: string
  sub?: string | null
  alt?: boolean
  /** Heading and content centred from `md` up. */
  centered?: boolean
  children: React.ReactNode
}) {
  return (
    <section id={id} className={cn('border-t border-rule scroll-mt-20', alt ? 'bg-band' : 'bg-paper')}>
      <div className={cn(GUTTER, 'flex flex-col gap-7 py-14 md:py-[72px]', centered && 'md:items-center')}>
        <div className={cn('flex flex-col gap-2.5', centered && 'md:items-center md:text-center')}>
          <span className="font-mono text-[11px] font-semibold tracking-[0.14em] uppercase text-[#8C857D]">{eyebrow}</span>
          <h2 className="font-ibm-plex text-[28px] md:text-[34px] font-bold leading-[1.15] tracking-[-0.01em] text-ink">{title}</h2>
          {sub ? <p className="max-w-[760px] font-sans text-[16px] leading-[25px] text-ink-soft">{sub}</p> : null}
        </div>
        {children}
      </div>
    </section>
  )
}

/** The proof for n8n and Make: one run of a workflow, ending on a draft. Drawn,
 *  not recorded: we have not run Antwork in either end to end. */
function WorkflowProof({ t, appName }: { t: Labels; appName: string }) {
  return (
    <div className="flex flex-col bg-[#1A1917] border-[1.5px] border-ink rounded-[10px] shadow-[0_6px_0_0_theme(colors.lift)] overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-2.5 bg-[#262420]">
        {['#E8695C', '#E9B949', '#6FB76A'].map((c) => (
          <span key={c} className="w-[9px] h-[9px] rounded-full" style={{ background: c }} aria-hidden="true" />
        ))}
        <span className="ml-1 font-mono text-[11px] text-[#8E877C]">{t.workflowRun(appName)}</span>
      </div>
      <div className="flex flex-col gap-2.5 p-5 font-mono text-[12.5px] leading-[19px]">
        <p className="text-[#F2EDE4]">{t.workflowTrigger}</p>
        <p className="text-[#E9B949]">● antwork · get_post_context</p>
        <p className="text-[#E9B949]">● antwork · create_post</p>
        <p className="font-semibold text-[#F2EDE4]">{t.workflowDrafted}</p>
        <p className="pl-3 text-[#CFC8BD] break-words">{t.workflowDraft}</p>
        <p className="font-semibold text-[#FF8A4C]">{t.workflowNext}</p>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Locale-static chrome                                                        */
/* -------------------------------------------------------------------------- */

type InstallKind = 'command' | 'paste' | 'deeplink'

/**
 * When a hub's copy last changed, as its context bar says. Every hub shares
 * this template and lists `PUBLIC_PLATFORMS`, which last grew on 2026-10-31
 * (Google Business Profile public); the ChatGPT hub was re-checked against
 * the product on 2026-11-04.
 */
const HUB_TEMPLATE_UPDATED = '2026-10-31'
const HUB_UPDATED: Partial<Record<string, string>> = {
  // Network guides moved up, "Is it free?" added.
  'claude-desktop': '2026-12-28',
  chatgpt: '2026-11-04',
  perplexity: '2026-11-28',
}
function hubUpdated(client: string, locale: 'en-GB' | 'es-ES'): string {
  const iso = HUB_UPDATED[client] ?? HUB_TEMPLATE_UPDATED
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${iso}T00:00:00Z`)
  )
}

// This cluster keeps its chrome strings local rather than in the message
// catalogues, because every one of them is built around a client or platform
// name that only this route knows.
const LABELS = {
  en: {
    eyebrow: 'Automate',
    metaTitle: (c: string, chatApp: boolean) =>
      chatApp ? `${c} Social Media Connector: Post to Every Platform From ${c} | Antwork` : `Social Media MCP Server for ${c} | Antwork`,
    metaDescription: (c: string, client: string) =>
      isWorkflowTool(client)
        ? `Draft social posts from ${c} workflows with Antwork's MCP server: Instagram, LinkedIn, X, Facebook, TikTok and ${PUBLIC_PLATFORMS.length - 5} more networks. Workflows save drafts; you publish. Free for ${PLANS.free.accounts} accounts.`
        : `Yes, ${c} can post to social media. Connect Instagram, LinkedIn, X, Facebook, TikTok and ${PUBLIC_PLATFORMS.length - 5} more networks once, then draft, schedule and publish from ${c}. No API key; free for ${PLANS.free.accounts} accounts.`,
    h1: (c: string) => `Post to social media from ${c}`,
    // The dot-field hero (Claude and ChatGPT): "Antwork for [mark] Claude".
    dotFieldPrefix: 'Antwork for',
    dotFieldLede: (c: string) => `Draft, schedule and publish to every network you use, without leaving ${c}.`,
    dotFieldButton: (client: string, c: string, kind: string) =>
      client === 'claude-desktop' || client === 'chatgpt' || (kind === 'deeplink' && client === 'openai-dots')
          ? `Open Antwork in ${c}`
          : `Add Antwork to ${c}`,
    dotFieldChips: (n: number) => [`${n} networks`, 'Drafts in your voice', 'You decide what goes out'],
    dotFieldLedeWorkflow: (c: string) => `Add Antwork to a ${c} workflow and every run saves a draft for each account, in its voice. You publish from Antwork.`,
    dotFieldChipsWorkflow: (n: number) => [`${n} networks`, 'Drafts in each account’s voice', 'You publish from Antwork'],
    dotFieldCatalog: (c: string) => `Open Antwork in ${c}`,
    copyCommand: 'Copy the install command',
    commandCopied: 'Command copied',
    copyUrl: 'Copy the server URL',
    urlCopiedShort: 'URL copied',
    workflowEyebrow: (c: string) => `In ${c}`,
    workflowBandTitle: (c: string) => `What one ${c} run does`,
    heroEyebrow: (c: string, chatApp: boolean) => (chatApp ? `Social media connector for ${c}` : `Social media MCP server for ${c}`),
    contextNote: (client: string) => {
      const updated = `Updated ${hubUpdated(client, 'en-GB')}`
      return client === 'claude-duet'
          ? `${updated} · Duet is a research preview`
          : updated
    },
    subhead: (client: string, c: string, list: string) =>
      isWorkflowTool(client)
        ? `Add Antwork to a ${c} workflow and every run saves a draft for ${list}, written in that account's voice. Workflows create drafts only; publishing stays your step in Antwork.`
        : isChatApp(client)
        ? `Connect ${list} once, then ask ${c} to draft, schedule and publish to all of them from one chat. Each post is written for its platform, and a post goes out when you ask, or on a schedule you set up.`
        : `Add Antwork to ${c}, then draft, schedule and publish to ${list} without leaving it: launch posts from a changelog, the same idea written for each account.`,
    // Under Claude's hero button: what to do on the listing it opens.
    claudeNextStep: 'Then click Add to Claude and sign in.',
    fine: `Free for ${PLANS.free.accounts} social accounts. No card, no API key.`,
    fineWithKey: `Free for ${PLANS.free.accounts} social accounts. No card.`,
    templateLink: (c: string) => `Download the blog-to-social workflow for ${c}, with Slack approval`,
    catalogNote: (c: string) =>
      `Antwork also has its own app in ${c}, listed as verified from the official vendor, with ready-made modules like Create a draft post, Schedule and Publish. In a scenario, add a module and search for Antwork in ${c}, or open it directly.`,
    catalogButton: (c: string) => `Open Antwork in ${c}`,
    workflowRun: (c: string) => `${c} · execution`,
    workflowTrigger: 'RSS Feed Trigger · 1 new item: "Our autumn menu is in"',
    workflowDrafted: 'Draft saved in Antwork (not published):',
    workflowDraft: 'LinkedIn: "After three months of testing, our autumn menu is in. What changed, and why."',
    workflowNext: 'Review and publish it in Antwork.',
    connect: (c: string) => `Connect ${c}`,
    pickPlatform: 'Pick your platform',
    shortAnswer: 'The short answer',
    shortQuestion: (c: string) => `Can ${c} manage your social media?`,
    yesLine: (client: string) =>
      usesChatgptPlugin(client) ? 'Yes, through an app.' : isConnectorChatApp(client) ? 'Yes, through a connector.' : 'Yes, through an MCP server.',
    chatgptListing: 'Antwork in the ChatGPT app directory',
    claudeListing: 'Antwork in Claude’s plugin directory',
    answer: (client: string, c: string, kind: InstallKind, list: string, chatApp: boolean) =>
      `${c} does not post to social media on its own. Antwork is a Model Context Protocol (MCP) ${
        usesChatgptPlugin(client) ? 'app' : isConnectorChatApp(client) ? 'connector' : 'server'
      } you add ${
        client === 'n8n'
          ? 'as an MCP Client Tool on an AI Agent node'
          : client === 'make'
            ? 'as an MCP Client connection with an Antwork API key'
          : client === 'claude-desktop'
          ? "from its listing in Claude's plugin directory"
          : client === 'grok'
            ? 'as a custom connector at grok.com'
            : client === 'muse'
              ? 'as a custom connector in Muse'
            : client === 'grok-bot'
              ? 'from its connector catalog, by asking Grok Bot to connect Antwork'
            : client === 'claude-duet'
              ? 'once at claude.ai as a custom connector, which Duet then uses'
            : client === 'perplexity'
              ? perplexityPluginEnabled()
                ? "as a plugin you upload on Perplexity's Plugins page, or as a custom connector"
                : "as a custom remote connector on Perplexity's Plugins page"
            : client === 'le-chat'
              ? "as a custom MCP connector on Vibe's Connectors page"
            : client === 'gemini-app'
              ? "as a custom app in Gemini's Connected Apps settings"
            : client === 'chatgpt'
            ? "from ChatGPT's app directory"
            : client === 'openai-dots'
              ? "once in ChatGPT, from its app directory, and your dot uses it"
            : kind === 'command'
              ? 'with one command'
              : kind === 'deeplink'
                ? 'with one click'
                : 'by pasting a config snippet'
      }. You connect each account once on that platform's own login screen, and from then on ${
        isWorkflowTool(client)
          ? `each ${c} run saves drafts for ${list}, and you publish them from Antwork through each platform's official API.`
          : `${c} drafts, schedules and publishes to ${list} from ${chatApp ? 'the conversation' : 'where you already work'}, through each platform's official API.`
      }`,
    facts: (n: number, c: string) => [
      { title: `${n} platforms, one connector`, body: `Every account you connect is there in the same ${c} chat.` },
      { title: 'One idea, a post per account', body: "Each version is written for its platform and that account's voice." },
      { title: 'You decide what goes out', body: 'Drafting and publishing are separate steps. A post goes out when you ask, or on a schedule you set up.' },
    ],
    platformsEyebrow: 'Pick your platform',
    platformsTitle: (c: string) => `Where ${c} can post`,
    platformsSub: 'Each platform has its own rules. The guides cover the setup, what that platform accepts, and what to ask.',
    guideLink: (p: string, c: string) => `Post to ${p} from ${c}`,
    morePlatforms: (c: string) => `More networks ${c} can post to`,
    setupEyebrow: 'Set it up',
    setupTitle: (c: string, n: number) => `Connect ${c} in ${n} steps`,
    setupSub: (client: string, c: string, prerequisite?: string) =>
      [
        client === 'claude-desktop'
          ? 'About two minutes.'
          : usesChatgptPlugin(client)
            ? `A few minutes, in ChatGPT on the web or the desktop app.`
            : `A couple of minutes, in ${c}.`,
        prerequisite,
      ]
        .filter(Boolean)
        .join(' '),
    stepLabel: (i: number, n: number) => `Step ${i} of ${n}`,
    mergedUrlTitle: 'Paste the URL and authorize',
    inChatEyebrow: 'In the chat',
    inChatTitle: (c: string) => `What running social media from ${c} looks like`,
    tryLabel: 'Try',
    inChatPoints: (c: string) => [
      {
        title: 'One message, a post per account',
        body: `Name the accounts once. ${c} writes a separate version for each, in that platform's format and that account's voice, never one text pasted everywhere.`,
        example: 'Announce our new opening hours on Instagram, LinkedIn and X.',
      },
      {
        title: 'It reads each account first',
        body: 'For every account it reads the last 15 posts and how they performed, so your LinkedIn draft sounds like your LinkedIn and your X draft like your X.',
        example: 'Rewrite the X one so it sounds more like my last posts there.',
      },
      {
        title: 'Review each, schedule together',
        body: "Check every draft in the chat, change any of them in plain words, then schedule them for one time or several. They land in Antwork's calendar, where you can move or cancel them.",
        example: 'Make the LinkedIn one longer, then schedule all three for Thursday at 6pm.',
      },
      {
        title: 'See what worked, per account',
        body: 'Each post\'s numbers come back from its platform every few hours, so you can compare accounts and ask what to post more of.',
        example: 'Which of the three did best, and why?',
      },
    ],
    videoBandTitle: (c: string) => `Watch ${c} connect to Antwork`,
    videoLength: (sec: number) => `The whole setup, in ${sec} seconds`,
    yourAccounts: 'your accounts',
    copy: 'Copy',
    copied: 'Copied',
    urlCopied: (c: string) => `URL copied, paste it in ${c}`,
    videoTitle: (s: number) => `Prefer to watch? The whole setup in ${s} seconds.`,
    promptsEyebrow: 'What you can ask',
    promptsTitle: (c: string) => `Run every account from ${c}`,
    promptsSub: 'One request, a draft for every account. A post goes out when you ask, or on a schedule you set up.',
    showcase: {
      groups: { plan: 'Plan', publish: 'Publish', learn: 'Learn' },
      newChat: 'New chat',
      ask: (c: string) => `Ask ${c} anything`,
      connected: 'connected',
      of: '{n} of {total}',
    },
    optionsEyebrow: 'Your options',
    optionsTitle: (c: string) => `Three ways to run social media from ${c}`,
    optionsSub: 'Each works. They differ in where the work happens and how much you set up.',
    optionsCols: ['Antwork', 'An automation tool', 'Build your own'],
    optionsRows: (c: string) => [
      ['Where you ask', `In ${c}`, 'In a workflow you build', 'In your own code'],
      ['Accounts', 'Every platform, one connection', 'One integration per platform', 'One API per platform'],
      ['Writes per account', 'Each account in its own voice', 'Only what you wire in', 'Only what you build'],
      ['Shows the post first', 'Every time', 'Depends on the workflow', 'Depends on your build'],
      ['Code needed', 'None', 'None', 'Yes'],
    ],
    faqEyebrow: 'Questions',
    faqTitle: (c: string) => `${c} and social media, answered`,
    otherEyebrow: 'Other AI agents',
    otherTitle: 'Use a different assistant?',
    installHow: (id: string, kind: InstallKind) =>
      isConnectorChatApp(id)
        ? 'One connector URL'
        : id === 'n8n'
          ? 'An MCP Client Tool node'
          : id === 'make'
            ? 'An MCP Client connection'
        : usesChatgptPlugin(id)
          ? 'The official ChatGPT app'
          : kind === 'command'
            ? 'One command'
            : kind === 'deeplink'
              ? 'One click'
              : 'A config snippet',
    linkIndex: 'All AI agents',
    linkSocials: 'All platforms',
    linkWhatsApp: 'Post from WhatsApp',
    linkTelegram: 'Post from Telegram',
    linkClientDocs: 'MCP server reference',
    linkSkills: 'Open-source agent skills',
    ctaTitle: (c: string) => `All your social media, from ${c}.`,
    ctaBody: (client: string) =>
      client === 'claude-desktop'
        ? `Free for ${PLANS.free.accounts} social accounts. Set up in about two minutes.`
        : `Free for ${PLANS.free.accounts} social accounts. Set up in a few minutes.`,
    campaignAsk: 'Announce our autumn menu on Instagram, LinkedIn and X, each in its own style, and schedule them for Thursday at 6pm.',
    campaignTool: 'Read recent posts on 3 accounts',
    campaignReply: "Three drafts, one per account, each in that account's voice. They go out Thursday once you confirm.",
    campaign: {
      instagram: 'Autumn is on the menu. Swipe for three new dishes →',
      linkedin: 'After three months of testing, our autumn menu is in. What changed, and why.',
      x: 'Pumpkin soup is back. So are tables for Friday.',
    },
    cardWhen: 'THU 18:00',
    campaignMedia: 'Instagram needs the photos before it can go out, so add them in Antwork.',
    campaignMediaLink: 'Add the photos to the Instagram post',
    draftLinks: 'Open the 3 drafts in Antwork',
    terminalAsk: 'Write launch posts for the new booking page from CHANGELOG.md, for Instagram, LinkedIn and X. Schedule them for Thursday 6pm.',
    terminalDrafted: 'Drafted 3 posts, one per account:',
    terminalLines: [
      ['Instagram', '"Booking a table just got two taps shorter →"'],
      ['LinkedIn', '"We rebuilt our booking page. Here is what changed."'],
      ['X', '"New booking page is live. Friday tables are open."'],
    ] as const,
    terminalConfirm: 'Schedule all three for Thu 18:00? (y/n)',
    list: (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names.join('')),
    // InstallBlock
    oneCommand: 'One command',
    onePaste: 'One value to paste',
    oneClick: 'One click',
    installButton: (c: string) => `Add to ${c}`,
    runCommandTitle: 'Run this in your terminal',
    runCommandNote: 'It adds Antwork as an MCP server. No API key to paste.',
    opensWithUrl: (c: string) => `Opens ${c} with the server URL copied`,
    deeplinkNote: 'the server name and URL travel inside the link',
  },
  es: {
    eyebrow: 'Automatiza',
    metaTitle: (c: string, chatApp: boolean) =>
      chatApp ? `Conector de redes sociales para ${c}: publica en todas desde ${c} | Antwork` : `Servidor MCP de redes sociales para ${c} | Antwork`,
    metaDescription: (c: string, client: string) =>
      isWorkflowTool(client)
        ? `Redacta publicaciones desde flujos de ${c} con el servidor MCP de Antwork: Instagram, LinkedIn, X, Facebook, TikTok y ${PUBLIC_PLATFORMS.length - 5} redes más. Los flujos guardan borradores; tú publicas. Gratis para ${PLANS.free.accounts} cuentas.`
        : `Sí, ${c} puede publicar en redes sociales. Conecta Instagram, LinkedIn, X, Facebook, TikTok y ${PUBLIC_PLATFORMS.length - 5} redes más una vez, y redacta, programa y publica desde ${c}. Sin clave de API; gratis para ${PLANS.free.accounts} cuentas.`,
    h1: (c: string) => `Publica en redes sociales desde ${c}`,
    dotFieldPrefix: 'Antwork para',
    dotFieldLede: (c: string) => `Redacta, programa y publica en todas tus redes sin salir de ${c}.`,
    dotFieldButton: (client: string, c: string, kind: string) =>
      client === 'claude-desktop' || client === 'chatgpt' || (kind === 'deeplink' && client === 'openai-dots')
          ? `Abre Antwork en ${c}`
          : `Añade Antwork a ${c}`,
    dotFieldChips: (n: number) => [`${n} redes`, 'Borradores con tu voz', 'Tú decides qué sale'],
    dotFieldLedeWorkflow: (c: string) => `Añade Antwork a un flujo de ${c} y cada ejecución guarda un borrador para cada cuenta, con su voz. Publicas desde Antwork.`,
    dotFieldChipsWorkflow: (n: number) => [`${n} redes`, 'Borradores con la voz de cada cuenta', 'Publicas desde Antwork'],
    dotFieldCatalog: (c: string) => `Abre Antwork en ${c}`,
    copyCommand: 'Copia el comando de instalación',
    commandCopied: 'Comando copiado',
    copyUrl: 'Copia la URL del servidor',
    urlCopiedShort: 'URL copiada',
    workflowEyebrow: (c: string) => `En ${c}`,
    workflowBandTitle: (c: string) => `Qué hace una ejecución de ${c}`,
    heroEyebrow: (c: string, chatApp: boolean) => (chatApp ? `Conector de redes sociales para ${c}` : `Servidor MCP de redes sociales para ${c}`),
    contextNote: (client: string) => {
      const updated = `Actualizado el ${hubUpdated(client, 'es-ES')}`
      return client === 'claude-duet'
          ? `${updated} · Duet es una versión preliminar`
          : updated
    },
    subhead: (client: string, c: string, list: string) =>
      isWorkflowTool(client)
        ? `Añade Antwork a un flujo de ${c} y cada ejecución guarda un borrador para ${list}, escrito con el tono de esa cuenta. Los flujos solo crean borradores; publicar sigue siendo un paso tuyo en Antwork.`
        : isChatApp(client)
        ? `Conecta ${list} una vez y pídele a ${c} que redacte, programe y publique en todas desde un solo chat. Cada publicación se escribe para su plataforma, y una publicación sale cuando tú lo pides, o según lo que dejes programado.`
        : `Añade Antwork a ${c} y redacta, programa y publica en ${list} sin salir de él: lanzamientos a partir de un changelog, la misma idea escrita para cada cuenta.`,
    claudeNextStep: 'Después pulsa Add to Claude e inicia sesión.',
    fine: `Gratis para ${PLANS.free.accounts} cuentas sociales. Sin tarjeta y sin clave de API.`,
    fineWithKey: `Gratis para ${PLANS.free.accounts} cuentas sociales. Sin tarjeta.`,
    templateLink: (c: string) => `Descarga el flujo de blog a redes para ${c}, con aprobación en Slack`,
    catalogNote: (c: string) =>
      `Antwork también tiene su propia app en ${c}, verificada como app del proveedor oficial, con módulos listos como Create a draft post, Schedule y Publish. En un escenario, añade un módulo y busca Antwork en ${c}, o ábrela directamente.`,
    catalogButton: (c: string) => `Abrir Antwork en ${c}`,
    workflowRun: (c: string) => `${c} · ejecución`,
    workflowTrigger: 'RSS Feed Trigger · 1 elemento nuevo: "Ya está aquí nuestra carta de otoño"',
    workflowDrafted: 'Borrador guardado en Antwork (sin publicar):',
    workflowDraft: 'LinkedIn: "Tras tres meses de pruebas, ya está aquí nuestra carta de otoño. Qué ha cambiado y por qué."',
    workflowNext: 'Revísalo y publícalo en Antwork.',
    connect: (c: string) => `Conecta ${c}`,
    pickPlatform: 'Elige tu plataforma',
    shortAnswer: 'La respuesta corta',
    shortQuestion: (c: string) => `¿Puede ${c} gestionar tus redes sociales?`,
    yesLine: (client: string) =>
      usesChatgptPlugin(client) ? 'Sí, mediante una app.' : isConnectorChatApp(client) ? 'Sí, mediante un conector.' : 'Sí, mediante un servidor MCP.',
    chatgptListing: 'Antwork en el directorio de apps de ChatGPT',
    claudeListing: 'Antwork en el directorio de plugins de Claude',
    answer: (client: string, c: string, kind: InstallKind, list: string, chatApp: boolean) =>
      `${c} no publica en redes sociales por sí solo. Antwork es ${
        usesChatgptPlugin(client) ? 'una app' : isConnectorChatApp(client) ? 'un conector' : 'un servidor'
      } sobre Model Context Protocol (MCP) que añades ${
        client === 'n8n'
          ? 'como MCP Client Tool en un nodo AI Agent'
          : client === 'make'
            ? 'como conexión de MCP Client con una clave de API de Antwork'
          : client === 'claude-desktop'
          ? 'desde su ficha en el directorio de plugins de Claude'
          : client === 'grok'
            ? 'como conector personalizado en grok.com'
            : client === 'muse'
              ? 'como conector personalizado en Muse'
            : client === 'grok-bot'
              ? 'desde su catálogo de conectores, pidiéndole a Grok Bot que conecte Antwork'
            : client === 'claude-duet'
              ? 'una vez en claude.ai como conector personalizado, que Duet usa después'
            : client === 'perplexity'
              ? perplexityPluginEnabled()
                ? 'como un plugin que subes en la página de Plugins de Perplexity, o como conector personalizado'
                : 'como conector remoto personalizado en la página de Plugins de Perplexity'
            : client === 'le-chat'
              ? 'como conector MCP personalizado en la página Connectors de Vibe'
            : client === 'gemini-app'
              ? 'como app personalizada en los ajustes de Connected Apps de Gemini'
            : client === 'chatgpt'
            ? 'desde el directorio de apps de ChatGPT'
            : client === 'openai-dots'
              ? 'una vez en ChatGPT, desde su directorio de apps, y tu dot la usa'
            : kind === 'command'
              ? 'con un comando'
              : kind === 'deeplink'
                ? 'con un clic'
                : 'pegando un fragmento de configuración'
      }. Conectas cada cuenta una vez en la propia pantalla de inicio de sesión de su plataforma, y a partir de ahí ${
        isWorkflowTool(client)
          ? `cada ejecución de ${c} guarda borradores para ${list}, y tú los publicas desde Antwork a través de la API oficial de cada plataforma.`
          : `${c} redacta, programa y publica en ${list} desde ${chatApp ? 'la conversación' : 'donde ya trabajas'}, a través de la API oficial de cada plataforma.`
      }`,
    facts: (n: number, c: string) => [
      { title: `${n} plataformas, un conector`, body: `Todas las cuentas que conectas están en el mismo chat de ${c}.` },
      { title: 'Una idea, una publicación por cuenta', body: 'Cada versión se escribe para su plataforma y con la voz de esa cuenta.' },
      { title: 'Tú decides qué sale', body: 'Redactar y publicar son pasos separados. Una publicación sale cuando tú lo pides, o según lo que dejes programado.' },
    ],
    platformsEyebrow: 'Elige tu plataforma',
    platformsTitle: (c: string) => `Dónde puede publicar ${c}`,
    platformsSub: 'Cada plataforma tiene sus reglas. Las guías cubren la configuración, qué acepta esa plataforma y qué pedir.',
    guideLink: (p: string, c: string) => `Publica en ${p} desde ${c}`,
    morePlatforms: (c: string) => `Más redes donde puede publicar ${c}`,
    setupEyebrow: 'Configúralo',
    setupTitle: (c: string, n: number) => `Conecta ${c} en ${n} pasos`,
    setupSub: (client: string, c: string, prerequisite?: string) =>
      [
        client === 'claude-desktop'
          ? 'Unos dos minutos.'
          : usesChatgptPlugin(client)
            ? `Unos minutos, en ChatGPT en la web o en la app de escritorio.`
            : `Un par de minutos, en ${c}.`,
        prerequisite,
      ]
        .filter(Boolean)
        .join(' '),
    stepLabel: (i: number, n: number) => `Paso ${i} de ${n}`,
    mergedUrlTitle: 'Pega la URL y autoriza',
    inChatEyebrow: 'En el chat',
    inChatTitle: (c: string) => `Así se gestionan tus redes desde ${c}`,
    tryLabel: 'Prueba',
    inChatPoints: (c: string) => [
      {
        title: 'Un mensaje, una publicación por cuenta',
        body: `Nombra las cuentas una vez. ${c} escribe una versión distinta para cada una, con el formato de esa plataforma y la voz de esa cuenta, nunca el mismo texto pegado en todas.`,
        example: 'Anuncia nuestro nuevo horario en Instagram, LinkedIn y X.',
      },
      {
        title: 'Primero lee cada cuenta',
        body: 'De cada cuenta lee las últimas 15 publicaciones y cómo funcionaron, así que tu borrador de LinkedIn suena a tu LinkedIn y el de X a tu X.',
        example: 'Reescribe la de X para que suene más a mis últimas publicaciones allí.',
      },
      {
        title: 'Revisa cada una, prográmalas juntas',
        body: 'Revisa cada borrador en el chat, cambia lo que quieras con tus palabras y prográmalos a una misma hora o a varias. Quedan en el calendario de Antwork, donde puedes moverlos o cancelarlos.',
        example: 'Alarga la de LinkedIn y luego programa las tres para el jueves a las 18:00.',
      },
      {
        title: 'Mira qué funcionó en cada cuenta',
        body: 'Los números de cada publicación llegan desde su plataforma cada pocas horas, así que puedes comparar cuentas y preguntar de qué publicar más.',
        example: '¿Cuál de las tres funcionó mejor, y por qué?',
      },
    ],
    videoBandTitle: (c: string) => `Mira cómo se conecta ${c} con Antwork`,
    videoLength: (sec: number) => `Toda la configuración, en ${sec} segundos`,
    yourAccounts: 'tus cuentas',
    copy: 'Copiar',
    copied: 'Copiado',
    urlCopied: (c: string) => `URL copiada, pégala en ${c}`,
    videoTitle: (s: number) => `¿Prefieres verlo? Toda la configuración en ${s} segundos.`,
    promptsEyebrow: 'Qué puedes pedir',
    promptsTitle: (c: string) => `Gestiona todas tus cuentas desde ${c}`,
    promptsSub: 'Una petición, un borrador para cada cuenta. Una publicación sale cuando tú lo pides, o según lo que dejes programado.',
    showcase: {
      groups: { plan: 'Planificar', publish: 'Publicar', learn: 'Aprender' },
      newChat: 'Nuevo chat',
      ask: (c: string) => `Pregunta lo que quieras a ${c}`,
      connected: 'conectado',
      of: '{n} de {total}',
    },
    optionsEyebrow: 'Tus opciones',
    optionsTitle: (c: string) => `Tres formas de gestionar tus redes desde ${c}`,
    optionsSub: 'Todas funcionan. Cambia dónde ocurre el trabajo y cuánto tienes que configurar.',
    optionsCols: ['Antwork', 'Una herramienta de automatización', 'Hacerlo tú'],
    optionsRows: (c: string) => [
      ['Dónde lo pides', `En ${c}`, 'En un flujo que construyes', 'En tu propio código'],
      ['Cuentas', 'Todas las plataformas, una conexión', 'Una integración por plataforma', 'Una API por plataforma'],
      ['Escribe por cuenta', 'Cada cuenta con su voz', 'Solo lo que conectes', 'Solo lo que construyas'],
      ['Te enseña la publicación antes', 'Siempre', 'Depende del flujo', 'Depende de lo que construyas'],
      ['Código necesario', 'Ninguno', 'Ninguno', 'Sí'],
    ],
    faqEyebrow: 'Preguntas',
    faqTitle: (c: string) => `${c} y las redes sociales, respondido`,
    otherEyebrow: 'Otros agentes de IA',
    otherTitle: '¿Usas otro asistente?',
    installHow: (id: string, kind: InstallKind) =>
      isConnectorChatApp(id)
        ? 'Una URL de conector'
        : id === 'n8n'
          ? 'Un nodo MCP Client Tool'
          : id === 'make'
            ? 'Una conexión de MCP Client'
        : usesChatgptPlugin(id)
          ? 'La app oficial de ChatGPT'
          : kind === 'command'
            ? 'Un comando'
            : kind === 'deeplink'
              ? 'Un clic'
              : 'Un fragmento de configuración',
    linkIndex: 'Todos los agentes de IA',
    linkSocials: 'Todas las plataformas',
    linkWhatsApp: 'Publica desde WhatsApp',
    linkTelegram: 'Publica desde Telegram',
    linkClientDocs: 'Referencia del servidor MCP',
    linkSkills: 'Skills de agente de código abierto',
    ctaTitle: (c: string) => `Todas tus redes sociales, desde ${c}.`,
    ctaBody: (client: string) =>
      client === 'claude-desktop'
        ? `Gratis para ${PLANS.free.accounts} cuentas sociales. Se configura en unos dos minutos.`
        : `Gratis para ${PLANS.free.accounts} cuentas sociales. Se configura en unos minutos.`,
    campaignAsk: 'Anuncia nuestra carta de otoño en Instagram, LinkedIn y X, cada una con su estilo, y prográmalas para el jueves a las 18:00.',
    campaignTool: 'Leídas las publicaciones recientes de 3 cuentas',
    campaignReply: 'Tres borradores, uno por cuenta, cada uno con la voz de esa cuenta. Salen el jueves cuando lo confirmes.',
    campaign: {
      instagram: 'El otoño ya está en la carta. Desliza para ver tres platos nuevos →',
      linkedin: 'Tras tres meses de pruebas, ya está aquí nuestra carta de otoño. Qué ha cambiado, y por qué.',
      x: 'Vuelve la crema de calabaza. Y las mesas para el viernes.',
    },
    cardWhen: 'JUE 18:00',
    campaignMedia: 'Instagram necesita las fotos para publicarse, así que añádelas en Antwork.',
    campaignMediaLink: 'Añadir las fotos a la publicación de Instagram',
    draftLinks: 'Abrir los 3 borradores en Antwork',
    terminalAsk: 'Escribe publicaciones de lanzamiento de la nueva página de reservas a partir de CHANGELOG.md, para Instagram, LinkedIn y X. Prográmalas para el jueves a las 18:00.',
    terminalDrafted: '3 borradores, uno por cuenta:',
    terminalLines: [
      ['Instagram', '"Reservar mesa ahora son dos toques menos →"'],
      ['LinkedIn', '"Hemos rehecho la página de reservas. Esto es lo que cambia."'],
      ['X', '"Nueva página de reservas. Ya hay mesas para el viernes."'],
    ] as const,
    terminalConfirm: '¿Programo las tres para el jue 18:00? (s/n)',
    list: (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}` : names.join('')),
    oneCommand: 'Un comando',
    onePaste: 'Un valor que pegar',
    oneClick: 'Un clic',
    installButton: (c: string) => `Añadir a ${c}`,
    runCommandTitle: 'Ejecuta esto en tu terminal',
    runCommandNote: 'Añade Antwork como servidor MCP. Sin clave de API que pegar.',
    opensWithUrl: (c: string) => `Abre ${c} con la URL del servidor copiada`,
    deeplinkNote: 'el nombre del servidor y la URL van dentro del enlace',
  },
} as const

