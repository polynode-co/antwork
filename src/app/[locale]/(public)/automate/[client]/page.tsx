import React from 'react'
import Image from 'next/image'
import { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { setRequestLocale } from 'next-intl/server'
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CalendarRange,
  ChartNoAxesColumn,
  Check,
  Files,
  LayoutGrid,
  Minus,
  Plus,
  Send,
  ShieldCheck,
  Smartphone,
} from 'lucide-react'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import { generatePageMetadata, breadcrumbStructuredData, faqStructuredData, siteConfig } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { AutomateHero, ContextBar, GUTTER, InstallBlock, Mark } from '@/components/automate/automate-chrome'
import { CopyButton } from '@/components/docs/copy-button'
import { TerminalProof, isTerminalClient } from '@/components/automate/terminal-proofs'
import { HeroConnect, isHeroConnectClient } from '@/components/automate/hero-connect'
import { InChatBand } from '@/components/automate/in-chat-points'
import { ConnectClaudeCta } from '@/components/automate/connect-claude-cta'
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations'
import {
  automationSlug,
  clientFromSlug,
  PLATFORM_ANGLE,
  automationClients,
  automationPlatformsForClient,
  getClientFacts,
  getClientMark,
  getPlatformMark,
  hasAutomationClient,
  hasAutomationLeafPage,
  type AutomationLocale,
} from '@/lib/automation-pages'
import { ANTWORK_MCP_URL, type McpClientId } from '@/lib/mcp-install'
import { resolveClientAngle } from '@/lib/client-angle-server'
import { walkthroughVideoSrc, walkthroughVideoStructuredData } from '@/components/video/walkthrough-video'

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
 * Apps that render Antwork's panels (Claude, ChatGPT) get a chat as the proof
 * and the "In the chat" band; terminal and IDE apps get a terminal and no
 * panels band, because there the result is text.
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

  return generatePageMetadata({
    locale,
    title: t.metaTitle(c.name, rendersPanelsFor(client)),
    description: t.metaDescription(c.name),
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
  const panels = clientAngle.rendersPanels
  const title = t.h1(c.name)

  // Counted from the rules file rather than typed, like every number here.
  const platformCount = Object.keys(PLATFORM_TEXT_LIMITS).length
  const platforms = automationPlatformsForClient(client).map((p) => ({
    ...p,
    mark: getPlatformMark(p.platform),
    card: PLATFORM_ANGLE[p.platform][l].card,
    guide: hasAutomationLeafPage(client, p.platform),
  }))
  // Platforms that have a guide first, so the routing job leads.
  const platformCards = [...platforms].sort((a, b) => Number(b.guide) - Number(a.guide))
  const platformList = t.list(platforms.map((p) => p.displayName))

  const guide = clientAngle.video?.chapters && clientAngle.guideSteps ? clientAngle.video : null
  const rawSteps = clientAngle.guideSteps ?? clientAngle.steps
  const steps = rawSteps.length > 4 ? mergeAfterUrlStep(rawSteps, t.mergedUrlTitle) : rawSteps
  const videoOnly = isHeroConnectClient(client) && !!clientAngle.video

  const faq = [
    { question: t.faqLead(c.name), answer: t.faqLeadAnswer(c.name, platformList) },
    ...(clientAngle.faq ?? []),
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

  return (
    <div className="bg-paper text-ink min-h-screen">
      <LandingHeader />

      <ContextBar
        crumbs={[{ label: t.eyebrow, href: '/automate' }, { label: c.name }]}
        note={t.contextNote(client)}
      />

      <AutomateHero
        eyebrow={t.heroEyebrow(c.name, panels)}
        title={title}
        lede={t.subhead(client, c.name, platformList)}
        fine={t.fine}
        mark={<Mark mark={clientMark} label={c.name} size="lg" />}
        cta={{
          // A one-click client's install IS the primary action, so the button
          // opens the app rather than jumping to the steps.
          href: c.installKind === 'deeplink' && c.deeplinkUrl ? c.deeplinkUrl : '#connect',
          label: c.installKind === 'deeplink' ? t.installButton(c.name) : t.connect(c.name),
          secondary: { href: '#platforms', label: t.pickPlatform },
          // Claude keeps its one-click action beside the card: the same
          // dialog-plus-copied-URL handoff as the card's step 1, for the reader
          // who does not need the steps. ChatGPT has no such link.
          hidePrimary: client === 'chatgpt',
          action:
            client === 'claude-desktop' ? (
              <ConnectClaudeCta label={t.connect(c.name)} copiedLabel={t.urlCopied} surface="automate_hub" />
            ) : undefined,
        }}
        install={c.installKind === 'command' ? <InstallBlock facts={c} labels={t} /> : undefined}
        // Claude and ChatGPT: the setup card beside the headline, and the chat
        // proof in the band below. The terminal apps keep their command on the
        // left and their terminal on the right.
        aside={
          isHeroConnectClient(client) ? (
            <HeroConnect client={client} locale={l} surface="automate_hub" />
          ) : isTerminalClient(client) ? (
            <TerminalProof
              client={client}
              script={{ ask: t.terminalAsk, drafted: t.terminalDrafted, lines: t.terminalLines, confirm: t.terminalConfirm }}
            />
          ) : panels ? (
            <CampaignProof t={t} client={client} appName={c.name} />
          ) : (
            <IdeTerminal t={t} appName={c.name} />
          )
        }
      />

      {isHeroConnectClient(client) ? (
        <Band eyebrow={t.inChatEyebrow} title={t.inChatTitle(c.name)}>
          <InChatBand
            proof={<CampaignProof t={t} client={client} appName={c.name} />}
            tryLabel={t.tryLabel}
            points={t.inChatPoints(c.name)}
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
              {t.answer(client, c.name, c.installKind, platformList, panels)}
            </p>
          </div>
          <ul className="lg:w-[380px] shrink-0 flex flex-col gap-4 lg:pl-8 lg:border-l border-rule">
            {t.facts(platformCount).map((fact, i) => {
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

      {/* Routing is the hub's real job: each card goes to the pair's guide
          where one exists, otherwise to the platform's rules page. */}
      <Band id="platforms" eyebrow={t.platformsEyebrow} title={t.platformsTitle(c.name)} sub={t.platformsSub}>
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {platformCards.map((p) => (
            <li key={p.platform}>
              <Link
                href={p.href as never}
                className="group flex flex-col gap-3 h-full p-5 bg-paper border border-[#D8D3C9] rounded-[6px] hover:border-ink transition-colors"
              >
                <span className="flex items-center gap-2.5">
                  <Mark mark={p.mark} label={p.displayName} size="md" />
                  <span className="font-ibm-plex text-[18px] font-bold text-ink">{p.displayName}</span>
                </span>
                <span className="flex flex-col gap-[3px]">
                  <span className="font-sans text-[13.5px] font-semibold text-ink">{p.card.who}</span>
                  <span className="font-sans text-[13px] text-ink-soft">{p.card.posts}</span>
                </span>
                <span
                  className={cn(
                    'mt-auto inline-flex items-center gap-1.5 font-sans text-[13px] font-semibold',
                    p.guide ? 'text-flame' : 'text-ink-soft group-hover:text-ink'
                  )}
                >
                  {p.guide ? t.setupGuide : t.limitsAndRules}
                  <ArrowRight aria-hidden="true" className="w-[13px] h-[13px]" strokeWidth={2.5} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Band>

      {/* Setup, as cards. The URL step carries the server URL with Copy. */}
      <Band
        id="connect"
        eyebrow={t.setupEyebrow}
        title={videoOnly ? t.videoBandTitle(c.name) : t.setupTitle(c.name, steps.length)}
        sub={videoOnly ? undefined : t.setupSub(client, c.name, clientAngle.prerequisite)}
        alt
      >
        {!guide ? <InstallBlock facts={c} labels={t} /> : null}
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
              <span className="font-sans text-[14px] leading-[22px] text-ink-soft">
                {step.body.replace(/\byour LinkedIn\b/g, t.yourAccounts).replace(/\btu LinkedIn\b/g, t.yourAccounts)}
              </span>
              {'copyUrl' in step && step.copyUrl ? (
                <span className="mt-auto flex items-center gap-2 pl-3 pr-2 py-2 bg-band border border-rule rounded-[4px]">
                  <span className="flex-1 min-w-0 break-all font-mono text-[12px] leading-[17px] text-ink">{ANTWORK_MCP_URL}</span>
                  <CopyButton value={ANTWORK_MCP_URL} label={t.copy} copiedLabel={t.copied} iconOnly />
                </span>
              ) : null}
            </li>
          ))}
        </ol>
        )}
        {t.mobileTip(client) && !videoOnly ? (
          <div className="flex items-start gap-3 px-[18px] py-3.5 bg-flame-tint border border-[#F2C9A8] rounded-[6px]">
            <Smartphone aria-hidden="true" className="w-[18px] h-[18px] shrink-0 mt-[2px] text-flame" strokeWidth={2} />
            <p className="font-sans text-[14px] leading-[21px] text-ink">{t.mobileTip(client)}</p>
          </div>
        ) : null}
        {clientAngle.video ? (
          <div className="flex flex-col md:flex-row md:items-center gap-6 pt-2">
            <video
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
            </video>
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

      {/* Cross-account prompts: the thing a single-platform guide cannot show. */}
      <Band id="prompts" eyebrow={t.promptsEyebrow} title={t.promptsTitle} sub={t.promptsSub(c.name)}>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(['plan', 'publish', 'learn'] as const).map((g) => {
            const Icon = { plan: CalendarRange, publish: Send, learn: ChartNoAxesColumn }[g]
            return (
              <div key={g} className="flex flex-col gap-2.5">
                <span className="flex items-center gap-2 font-mono text-[11px] font-semibold tracking-[0.12em] uppercase text-ink">
                  <Icon aria-hidden="true" className="w-4 h-4 text-flame" strokeWidth={2} />
                  {t.groupLabel[g]}
                </span>
                {t.prompts[g].map((prompt) => (
                  <div key={prompt} className="flex items-start gap-2.5 px-3.5 py-3 bg-paper border border-[#D8D3C9] rounded-[6px]">
                    <span className="flex-1 font-sans text-[14px] leading-[21px] text-ink">&ldquo;{prompt}&rdquo;</span>
                    <CopyButton value={prompt} label={t.copy} copiedLabel={t.copied} iconOnly />
                  </div>
                ))}
              </div>
            )
          })}
        </div>
      </Band>

      {/* Only where the app draws Antwork's panels; elsewhere it would describe
          something the reader never sees. */}
      {panels ? (
        <Band eyebrow={t.panelsEyebrow} title={t.panelsTitle} sub={t.panelsSub(c.name)} alt>
          <ul className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <PanelCard title={t.panelPost} body={t.panelPostBody}>
              <span className="flex items-center gap-1.5">
                <Image src={PROOF.avatar} alt="" width={16} height={16} className="w-4 h-4 rounded-full" />
                <span className="font-sans text-[10.5px] font-semibold text-ink">{PROOF_BRAND}</span>
              </span>
              <span className="relative block w-full h-[62px] overflow-hidden rounded-[3px]">
                <Image src={PROOF.single} alt="" fill sizes="300px" className="object-cover" />
              </span>
              <span className="flex justify-end gap-1.5">
                <span className="px-2 py-1 bg-paper border border-ink rounded-[3px] font-sans text-[9.5px] font-semibold text-ink">{t.schedule}</span>
                <span className="px-2 py-1 bg-flame border border-ink rounded-[3px] font-sans text-[9.5px] font-semibold text-white">{t.publish}</span>
              </span>
            </PanelCard>
            <PanelCard title={t.panelCalendar} body={t.panelCalendarBody}>
              <span className="font-mono text-[9px] tracking-[0.1em] text-ink-muted">{t.month}</span>
              {[0, 1, 2].map((w) => (
                <span key={w} className="grid grid-cols-7 gap-1">
                  {Array.from({ length: 7 }).map((_, d) => (
                    <span key={d} className="flex flex-col p-[3px] h-[30px] bg-band rounded-[3px]">
                      {(w * 7 + d) % 4 === 1 ? (
                        <span className="block h-[5px] rounded-[2px]" style={{ background: ['#E1306C', '#0A66C2', '#111111'][(w + d) % 3] }} />
                      ) : null}
                    </span>
                  ))}
                </span>
              ))}
            </PanelCard>
            <PanelCard title={t.panelMedia} body={t.panelMediaBody}>
              <span className="grid grid-cols-3 gap-1.5">
                {[...PROOF.carousel, PROOF.single, PROOF.vertical, PROOF.avatar].map((src) => (
                  <span key={src} className="relative block h-[58px] overflow-hidden rounded-[3px]">
                    <Image src={src} alt="" fill sizes="90px" className="object-cover" />
                  </span>
                ))}
              </span>
            </PanelCard>
          </ul>
        </Band>
      ) : null}

      {/* The options, compared on approach rather than on named products. */}
      <Band id="options" eyebrow={t.optionsEyebrow} title={t.optionsTitle(c.name)} sub={t.optionsSub} alt={!panels}>
        <div className="md:hidden flex flex-col gap-3">
          {t.optionsCols.map((col, ci) => (
            <div
              key={col}
              className={cn(
                'flex flex-col rounded-[6px] overflow-hidden border-[1.5px]',
                ci === 0 ? 'border-ink bg-flame-tint' : 'border-[#D8D3C9] bg-paper'
              )}
            >
              <span className={cn('px-4 py-3 font-sans text-[14px] font-bold text-white', ci === 0 ? 'bg-flame' : 'bg-ink')}>{col}</span>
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
                    className={cn('px-[18px] py-3.5 font-sans text-[13.5px] font-bold text-white', i === 0 ? 'bg-flame' : 'bg-ink')}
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

      {/* For the technical reader: what the server is, and the three failures
          that account for most support questions. Inherited from the
          `/docs/mcp/<client>` pages this route replaced. */}
      <Band eyebrow={t.techEyebrow} title={t.techTitle} alt={panels}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex flex-col p-6 bg-paper border border-[#D8D3C9] rounded-[6px]">
            <span className="font-ibm-plex text-[17px] font-bold text-ink mb-1">{t.serverTitle}</span>
            <dl className="flex flex-col">
              {t.serverRows.map(([k, v]) => (
                <div key={k} className="grid grid-cols-[110px_minmax(0,1fr)] gap-4 py-3 border-b border-rule last:border-b-0">
                  <dt className="font-mono text-[11.5px] font-semibold text-[#8C857D]">{k}</dt>
                  <dd className={cn('text-[13.5px] text-ink break-all', k === 'URL' ? 'font-mono' : 'font-sans')}>{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="flex flex-col gap-3.5 p-6 bg-paper border border-[#D8D3C9] rounded-[6px]">
            <span className="font-ibm-plex text-[17px] font-bold text-ink">{t.troubleTitle}</span>
            {t.trouble(c.name).map(([q, a]) => (
              <span key={q} className="flex flex-col gap-[3px]">
                <span className="font-sans text-[14px] font-semibold text-ink">{q}</span>
                <span className="font-sans text-[13.5px] leading-[20px] text-ink-soft">{a}</span>
              </span>
            ))}
          </div>
        </div>
      </Band>

      <Band id="questions" eyebrow={t.faqEyebrow} title={t.faqTitle(c.name)} alt={!panels}>
        <div className="flex flex-col border-[1.5px] border-ink rounded-[6px] overflow-hidden bg-paper">
          {faq.map((item, i) => (
            <details key={item.question} open={i === 0} className={cn('group px-6 py-[18px]', i ? 'border-t border-rule' : '')}>
              <summary className="flex items-center gap-3 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                <span className="flex-1 font-sans text-[16px] font-semibold text-ink">{item.question}</span>
                <Plus aria-hidden="true" className="w-[18px] h-[18px] shrink-0 text-ink group-open:hidden" strokeWidth={2} />
                <Minus aria-hidden="true" className="w-[18px] h-[18px] shrink-0 text-ink hidden group-open:block" strokeWidth={2} />
              </summary>
              <p className="pt-2.5 font-sans text-[15px] leading-[24px] text-ink-soft">{item.answer}</p>
            </details>
          ))}
        </div>
      </Band>

      {/* Other apps, each with its own mark and how it installs. */}
      <Band eyebrow={t.otherEyebrow} title={t.otherTitle} alt={panels}>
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
            { href: '/docs/mcp', label: t.linkClientDocs },
            { href: '/docs/skills', label: t.linkSkills },
          ].map((lnk) => (
            <Link key={lnk.href} href={lnk.href} className="underline decoration-rule underline-offset-4 hover:text-ink">
              {lnk.label}
            </Link>
          ))}
        </p>
      </Band>

      <section className="bg-ink">
        <div className={cn(GUTTER, 'flex flex-col items-center gap-[18px] py-16 md:py-[72px] text-center')}>
          <h2 className="font-ibm-plex text-[28px] md:text-[38px] font-bold leading-tight tracking-[-0.01em] text-white">
            {t.ctaTitle(c.name)}
          </h2>
          <p className="font-sans text-[16px] text-[#CFC8BD]">{t.ctaBody(client)}</p>
          <a
            href="#connect"
            className="inline-flex items-center gap-2 px-6 py-3.5 bg-flame border-[1.5px] border-white rounded-[4px] font-sans text-[15px] font-semibold text-white hover:opacity-90 transition-opacity"
          >
            {t.connect(c.name)}
            <ArrowRight aria-hidden="true" className="w-4 h-4" strokeWidth={2.5} />
          </a>
        </div>
      </section>

      <LandingFooter />

      <StructuredData
        data={[
          {
            '@context': 'https://schema.org',
            '@type': 'HowTo',
            name: t.setupTitle(c.name, steps.length),
            step: rawSteps.map((step, i) => ({ '@type': 'HowToStep', position: i + 1, name: step.title, text: step.body })),
          },
          faqStructuredData(faq),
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

/** The photos and brand the leaf pages use, so the cluster tells one story. */
const PROOF = {
  carousel: ['/automate/proof/ig-1.jpg', '/automate/proof/ig-2.jpg', '/automate/proof/ig-3.jpg'],
  single: '/automate/proof/single.jpg',
  vertical: '/automate/proof/vertical.jpg',
  avatar: '/automate/proof/avatar.jpg',
} as const
const PROOF_BRAND = 'Fennel Street Kitchen'

/** Whether the app renders Antwork's iframes, for metadata (no async there). */
function rendersPanelsFor(client: string): boolean {
  return client === 'claude-desktop' || client === 'chatgpt'
}

type SetupStep = { title: string; body: string; copyUrl?: boolean }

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
          <h2 className="font-ibm-plex text-[28px] md:text-[34px] font-bold leading-[1.15] tracking-[-0.01em] text-ink">{title}</h2>
          {sub ? <p className="max-w-[760px] font-sans text-[16px] leading-[25px] text-ink-soft">{sub}</p> : null}
        </div>
        {children}
      </div>
    </section>
  )
}

function PanelCard({ title, body, children }: { title: string; body: string; children: React.ReactNode }) {
  return (
    <li className="flex flex-col gap-3.5 p-5 bg-paper border border-[#D8D3C9] rounded-[6px]">
      <span className="flex flex-col gap-1.5 h-[150px] p-3 overflow-hidden bg-white border border-rule rounded-[6px]" aria-hidden="true">
        {children}
      </span>
      <span className="font-ibm-plex text-[17px] font-bold text-ink">{title}</span>
      <span className="font-sans text-[13.5px] leading-[20px] text-ink-soft">{body}</span>
    </li>
  )
}

/**
 * The proof for apps that render panels: one ask producing a post per
 * platform, each written for its account. What a single-platform page can't
 * show.
 */
function CampaignProof({ t, client, appName }: { t: Labels; client: string; appName: string }) {
  const cards = [
    { platform: 'Instagram', color: '#E1306C', glyph: '◎', photos: PROOF.carousel, text: t.campaign.instagram },
    { platform: 'LinkedIn', color: '#0A66C2', glyph: 'in', photos: [PROOF.single], text: t.campaign.linkedin },
    { platform: 'X', color: '#111111', glyph: '𝕏', photos: [] as readonly string[], text: t.campaign.x },
  ]
  return (
    <div className="flex flex-col bg-white border-[1.5px] border-ink rounded-[10px] shadow-[0_6px_0_0_theme(colors.lift)] overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-2.5 bg-[#F4F1EA] border-b border-rule">
        {['#E8695C', '#E9B949', '#6FB76A'].map((c) => (
          <span key={c} className="w-[9px] h-[9px] rounded-full" style={{ background: c }} aria-hidden="true" />
        ))}
        <span className="ml-1 font-mono text-[11px] text-ink-muted">{client === 'chatgpt' ? 'chatgpt.com' : client === 'claude-desktop' ? 'claude.ai' : appName}</span>
      </div>
      <div className="flex flex-col gap-3 p-5">
        <p className="self-end max-w-[85%] px-3.5 py-3 bg-[#F0EEE6] rounded-[12px] font-sans text-[13.5px] leading-[20px] text-ink">
          {t.campaignAsk}
        </p>
        <span className="self-start inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-band border border-rule rounded-[6px] font-mono text-[11px] text-ink-soft">
          <BookOpen aria-hidden="true" className="w-3 h-3 text-ink-muted" strokeWidth={2} />
          {t.campaignTool}
        </span>
        <p className="font-sans text-[13.5px] leading-[20px] text-ink">{t.campaignReply}</p>
        {cards.map((card) => (
          <div key={card.platform} className="flex items-center gap-2.5 p-2.5 border border-[#D8D3C9] rounded-[8px]">
            <span
              aria-hidden="true"
              className="w-[26px] h-[26px] shrink-0 flex items-center justify-center rounded-[6px] font-ibm-plex text-[12px] font-bold text-white"
              style={{ background: card.color }}
            >
              {card.glyph}
            </span>
            {card.photos.length ? (
              <span className="hidden min-[420px]:flex shrink-0 gap-[3px]">
                {card.photos.map((src) => (
                  <span key={src} className={cn('relative block h-[40px] overflow-hidden rounded-[3px]', card.photos.length > 1 ? 'w-[34px]' : 'w-[72px]')}>
                    <Image src={src} alt="" fill priority sizes="84px" className="object-cover" />
                  </span>
                ))}
              </span>
            ) : null}
            <span className="flex-1 min-w-0 flex flex-col gap-0.5">
              <span className="font-sans text-[12px] font-semibold text-ink truncate">{PROOF_BRAND}</span>
              <span className="font-sans text-[12px] leading-[16px] text-ink-soft">{card.text}</span>
            </span>
            <span className="shrink-0 whitespace-nowrap font-mono text-[10px] text-ink-muted">{t.cardWhen}</span>
          </div>
        ))}
        <span className="flex justify-end gap-2">
          <span className="px-3 py-1.5 bg-paper border border-ink rounded-[4px] font-sans text-[12px] font-semibold text-ink">{t.reviewEach}</span>
          <span className="px-3 py-1.5 bg-flame border border-ink rounded-[4px] font-sans text-[12px] font-semibold text-white">{t.scheduleAll}</span>
        </span>
      </div>
    </div>
  )
}

/** The proof for IDE apps (Cursor, VS Code): the same campaign, as the text it is there. */
function IdeTerminal({ t, appName }: { t: Labels; appName: string }) {
  return (
    <div className="flex flex-col bg-[#1A1917] border-[1.5px] border-ink rounded-[10px] shadow-[0_6px_0_0_theme(colors.lift)] overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-2.5 bg-[#262420]">
        {['#E8695C', '#E9B949', '#6FB76A'].map((c) => (
          <span key={c} className="w-[9px] h-[9px] rounded-full" style={{ background: c }} aria-hidden="true" />
        ))}
        <span className="ml-1 font-mono text-[11px] text-[#8E877C]">{appName}</span>
      </div>
      <div className="flex flex-col gap-2.5 p-5 font-mono text-[12.5px] leading-[19px]">
        <p className="text-[#F2EDE4]">&gt; {t.terminalAsk}</p>
        <p className="text-[#E9B949]">● antwork · get_post_context</p>
        <p className="text-[#E9B949]">● antwork · create_campaign</p>
        <p className="font-semibold text-[#F2EDE4]">{t.terminalDrafted}</p>
        {t.terminalLines.map(([p, line]) => (
          <p key={p} className="flex gap-3 pl-3 text-[#CFC8BD]">
            <span className="w-[76px] shrink-0 text-[#8E877C]">{p}</span>
            <span className="min-w-0 break-words">{line}</span>
          </p>
        ))}
        <p className="font-semibold text-[#FF8A4C]">{t.terminalConfirm}</p>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Locale-static chrome                                                        */
/* -------------------------------------------------------------------------- */

type InstallKind = 'command' | 'paste' | 'deeplink'

// This cluster keeps its chrome strings local rather than in the message
// catalogues, because every one of them is built around a client or platform
// name that only this route knows.
const LABELS = {
  en: {
    eyebrow: 'Automate',
    metaTitle: (c: string, panels: boolean) =>
      panels ? `${c} Social Media Connector: Post to Every Platform From ${c} | Antwork` : `Social Media MCP Server for ${c} | Antwork`,
    metaDescription: (c: string) =>
      `Yes, ${c} can post to social media. Connect Instagram, LinkedIn, X, Facebook, TikTok, Threads, YouTube and Pinterest once, then draft, schedule and publish from ${c}. No API key; free for 2 accounts.`,
    h1: (c: string) => `Post to social media from ${c}`,
    heroEyebrow: (c: string, panels: boolean) => (panels ? `Social media connector for ${c}` : `Social media MCP server for ${c}`),
    contextNote: (client: string) =>
      client === 'claude-desktop' ? 'Updated 9 October 2026 · works in claude.ai, desktop and mobile' : 'Updated 9 October 2026',
    subhead: (client: string, c: string, list: string) =>
      client === 'claude-desktop' || client === 'chatgpt'
        ? `Connect ${list} once, then ask ${c} to draft, schedule and publish to all of them from one chat. Each post is written for its platform, and nothing goes out until you approve it.`
        : `Add Antwork to ${c}, then draft, schedule and publish to ${list} without leaving it: launch posts from a changelog, the same idea written for each account.`,
    fine: 'Free for 2 social accounts. No card, no API key.',
    connect: (c: string) => `Connect ${c}`,
    pickPlatform: 'Pick your platform',
    shortAnswer: 'The short answer',
    shortQuestion: (c: string) => `Can ${c} manage your social media?`,
    yesLine: (client: string) =>
      client === 'chatgpt' ? 'Yes, through an app.' : client === 'claude-desktop' ? 'Yes, through a connector.' : 'Yes, through an MCP server.',
    answer: (client: string, c: string, kind: InstallKind, list: string, panels: boolean) =>
      `${c} does not post to social media on its own. Antwork is a Model Context Protocol (MCP) ${
        client === 'chatgpt' ? 'app' : client === 'claude-desktop' ? 'connector' : 'server'
      } you add ${
        client === 'claude-desktop'
          ? "in Claude's connector settings"
          : client === 'chatgpt'
            ? "in ChatGPT's Developer mode"
            : kind === 'command'
              ? 'with one command'
              : kind === 'deeplink'
                ? 'with one click'
                : 'by pasting a config snippet'
      }. You connect each account once on that platform's own login screen, and from then on ${c} drafts, schedules and publishes to ${list} from ${
        panels ? 'the conversation' : 'where you already work'
      }, through each platform's official API.`,
    facts: (n: number) => [
      { title: `${n} platforms, one connector`, body: 'Every account you connect is there in the same chat.' },
      { title: 'One idea, a post per account', body: "Each version is written for its platform and that account's voice." },
      { title: 'You approve every post', body: 'Drafting and publishing are separate steps. Nothing goes out until you say so.' },
    ],
    platformsEyebrow: 'Pick your platform',
    platformsTitle: (c: string) => `What ${c} can post to`,
    platformsSub: 'Each platform has its own rules. The guides cover the setup, what that platform accepts, and what to ask.',
    setupGuide: 'Setup guide',
    limitsAndRules: 'Limits and rules',
    setupEyebrow: 'Set it up',
    setupTitle: (c: string, n: number) => `Connect ${c} in ${n} steps`,
    setupSub: (client: string, c: string, prerequisite?: string) =>
      [
        client === 'claude-desktop'
          ? 'About two minutes, on a computer or in claude.ai in your phone browser.'
          : client === 'chatgpt'
            ? `A few minutes, in ${c} on the web or the desktop app.`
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
    urlCopied: 'URL copied, paste it in Claude',
    mobileTip: (client: string): string | null =>
      client === 'claude-desktop'
        ? 'On your phone? Add the connector once in claude.ai in your browser, not in the Claude app. After that it is there in the Claude app too.'
        : null,
    videoTitle: (s: number) => `Prefer to watch? The whole setup in ${s} seconds.`,
    promptsEyebrow: 'What you can ask',
    promptsTitle: 'Run every account from one chat',
    promptsSub: (c: string) => `Copy one into ${c} to try it. ${c} shows you each post before anything is scheduled or published.`,
    groupLabel: { plan: 'Plan', publish: 'Publish', learn: 'Learn' },
    prompts: {
      plan: [
        "Plan next week's posts for Instagram, LinkedIn and X, and show me the calendar.",
        'Turn this blog post into a post for each of my accounts.',
        'Give me three post ideas for this month, based on what has worked.',
      ],
      publish: [
        'Post this announcement to all my accounts, each in its own style.',
        'Schedule the LinkedIn and X versions for Tuesday at 9am.',
        "What is scheduled this week? Move Friday's posts to Monday.",
      ],
      learn: [
        'Which account did best last month, and why?',
        'Compare my Instagram and LinkedIn engagement this quarter.',
        'What should I post more of on each account?',
      ],
    },
    panelsEyebrow: 'In the chat',
    panelsTitle: 'You see it before it goes out',
    panelsSub: (c: string) => `${c} shows Antwork's panels right in the conversation, so you review, edit and schedule without opening another app.`,
    panelPost: 'The post card',
    panelPostBody: 'The draft, editable in place, with Publish and Schedule on it.',
    panelCalendar: 'The calendar',
    panelCalendarBody: 'Everything scheduled, across every connected account, by day.',
    panelMedia: 'Your media library',
    panelMediaBody: 'Photos and videos you have uploaded, ready to attach to any post.',
    schedule: 'Schedule',
    publish: 'Publish',
    month: 'OCTOBER',
    optionsEyebrow: 'Your options',
    optionsTitle: (c: string) => `Three ways to run social media from ${c}`,
    optionsSub: 'Each works. They differ in where the work happens and how much you set up.',
    optionsCols: ['Antwork', 'An automation tool', 'Build your own'],
    optionsRows: (c: string) => [
      ['Where you ask', `In ${c}`, 'In a workflow you build', 'In your own code'],
      ['Accounts', 'Eight platforms, one connection', 'One integration per platform', 'One API per platform'],
      ['Writes per account', 'Each account in its own voice', 'Only what you wire in', 'Only what you build'],
      ['Shows the post first', 'Every time', 'Depends on the workflow', 'Depends on your build'],
      ['Code needed', 'None', 'None', 'Yes'],
    ],
    techEyebrow: 'For the technical',
    techTitle: 'How the connection works',
    serverTitle: 'The server',
    serverRows: [
      ['URL', ANTWORK_MCP_URL],
      ['Transport', 'Streamable HTTP'],
      ['Auth', 'OAuth 2.1, dynamic client registration and PKCE'],
      ['API key', 'None'],
    ] as const,
    troubleTitle: 'If something does not work',
    trouble: (c: string): [string, string][] => [
      ["Antwork's tools do not appear", `Restart ${c} after adding it. Most apps only read their MCP setup when they start.`],
      ['The consent screen keeps coming back', 'The session expired or the grant was revoked. Approve it once more; grants refresh on their own while you use them.'],
      ['The tools answer but find no accounts', 'No social account is connected yet. Ask for the connection links, or connect one in the Antwork web app.'],
    ],
    faqEyebrow: 'Questions',
    faqTitle: (c: string) => `${c} and social media, answered`,
    faqLead: (c: string) => `Can ${c} post to social media?`,
    faqLeadAnswer: (c: string, list: string) =>
      `Yes, through Antwork. ${c} publishes to ${list} from the same place, each account connected once over that platform's own login. Drafting and publishing are separate steps, so nothing goes out until you say so.`,
    otherEyebrow: 'Other AI apps',
    otherTitle: 'Use a different assistant?',
    installHow: (id: string, kind: InstallKind) =>
      id === 'claude-desktop'
        ? 'One connector URL'
        : id === 'chatgpt'
          ? 'One app in Developer mode'
          : kind === 'command'
            ? 'One command'
            : kind === 'deeplink'
              ? 'One click'
              : 'A config snippet',
    linkIndex: 'All AI apps',
    linkSocials: 'All platforms',
    linkClientDocs: 'MCP server reference',
    linkSkills: 'Open-source agent skills',
    ctaTitle: (c: string) => `All your social media, from ${c}.`,
    ctaBody: (client: string) =>
      client === 'claude-desktop'
        ? 'Free for 2 social accounts. Set up in about two minutes.'
        : 'Free for 2 social accounts. Set up in a few minutes.',
    campaignAsk: 'Announce our autumn menu on Instagram, LinkedIn and X, each in its own style, and schedule them for Thursday at 6pm.',
    campaignTool: 'Read recent posts on 3 accounts',
    campaignReply: "Three drafts, one per account, each in that account's voice. They go out Thursday once you confirm.",
    campaign: {
      instagram: 'Autumn is on the menu. Swipe for three new dishes →',
      linkedin: 'After three months of testing, our autumn menu is in. What changed, and why.',
      x: 'Pumpkin soup is back. So are tables for Friday.',
    },
    cardWhen: 'THU 18:00',
    reviewEach: 'Review each',
    scheduleAll: 'Schedule all 3',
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
    deeplinkNote: 'the server name and URL travel inside the link',
  },
  es: {
    eyebrow: 'Automatiza',
    metaTitle: (c: string, panels: boolean) =>
      panels ? `Conector de redes sociales para ${c}: publica en todas desde ${c} | Antwork` : `Servidor MCP de redes sociales para ${c} | Antwork`,
    metaDescription: (c: string) =>
      `Sí, ${c} puede publicar en redes sociales. Conecta Instagram, LinkedIn, X, Facebook, TikTok, Threads, YouTube y Pinterest una vez, y redacta, programa y publica desde ${c}. Sin clave de API; gratis para 2 cuentas.`,
    h1: (c: string) => `Publica en redes sociales desde ${c}`,
    heroEyebrow: (c: string, panels: boolean) => (panels ? `Conector de redes sociales para ${c}` : `Servidor MCP de redes sociales para ${c}`),
    contextNote: (client: string) =>
      client === 'claude-desktop' ? 'Actualizado el 9 de octubre de 2026 · funciona en claude.ai, escritorio y móvil' : 'Actualizado el 9 de octubre de 2026',
    subhead: (client: string, c: string, list: string) =>
      client === 'claude-desktop' || client === 'chatgpt'
        ? `Conecta ${list} una vez y pídele a ${c} que redacte, programe y publique en todas desde un solo chat. Cada publicación se escribe para su plataforma, y nada sale hasta que la apruebas.`
        : `Añade Antwork a ${c} y redacta, programa y publica en ${list} sin salir de él: lanzamientos a partir de un changelog, la misma idea escrita para cada cuenta.`,
    fine: 'Gratis para 2 cuentas sociales. Sin tarjeta y sin clave de API.',
    connect: (c: string) => `Conecta ${c}`,
    pickPlatform: 'Elige tu plataforma',
    shortAnswer: 'La respuesta corta',
    shortQuestion: (c: string) => `¿Puede ${c} gestionar tus redes sociales?`,
    yesLine: (client: string) =>
      client === 'chatgpt' ? 'Sí, mediante una app.' : client === 'claude-desktop' ? 'Sí, mediante un conector.' : 'Sí, mediante un servidor MCP.',
    answer: (client: string, c: string, kind: InstallKind, list: string, panels: boolean) =>
      `${c} no publica en redes sociales por sí solo. Antwork es ${
        client === 'chatgpt' ? 'una app' : client === 'claude-desktop' ? 'un conector' : 'un servidor'
      } sobre Model Context Protocol (MCP) que añades ${
        client === 'claude-desktop'
          ? 'en los ajustes de conectores de Claude'
          : client === 'chatgpt'
            ? 'en el Modo Desarrollador de ChatGPT'
            : kind === 'command'
              ? 'con un comando'
              : kind === 'deeplink'
                ? 'con un clic'
                : 'pegando un fragmento de configuración'
      }. Conectas cada cuenta una vez en la propia pantalla de inicio de sesión de su plataforma, y a partir de ahí ${c} redacta, programa y publica en ${list} desde ${
        panels ? 'la conversación' : 'donde ya trabajas'
      }, a través de la API oficial de cada plataforma.`,
    facts: (n: number) => [
      { title: `${n} plataformas, un conector`, body: 'Todas las cuentas que conectas están en el mismo chat.' },
      { title: 'Una idea, una publicación por cuenta', body: 'Cada versión se escribe para su plataforma y con la voz de esa cuenta.' },
      { title: 'Apruebas cada publicación', body: 'Redactar y publicar son pasos separados. Nada sale hasta que lo dices.' },
    ],
    platformsEyebrow: 'Elige tu plataforma',
    platformsTitle: (c: string) => `En qué puede publicar ${c}`,
    platformsSub: 'Cada plataforma tiene sus reglas. Las guías cubren la configuración, qué acepta esa plataforma y qué pedir.',
    setupGuide: 'Guía de configuración',
    limitsAndRules: 'Límites y reglas',
    setupEyebrow: 'Configúralo',
    setupTitle: (c: string, n: number) => `Conecta ${c} en ${n} pasos`,
    setupSub: (client: string, c: string, prerequisite?: string) =>
      [
        client === 'claude-desktop'
          ? 'Unos dos minutos, en el ordenador o en claude.ai desde el navegador del móvil.'
          : client === 'chatgpt'
            ? `Unos minutos, en ${c} en la web o en la app de escritorio.`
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
    urlCopied: 'URL copiada, pégala en Claude',
    mobileTip: (client: string): string | null =>
      client === 'claude-desktop'
        ? '¿Desde el móvil? Añade el conector una vez en claude.ai desde el navegador, no en la app de Claude. Después también está en la app de Claude.'
        : null,
    videoTitle: (s: number) => `¿Prefieres verlo? Toda la configuración en ${s} segundos.`,
    promptsEyebrow: 'Qué puedes pedir',
    promptsTitle: 'Gestiona todas tus cuentas desde un chat',
    promptsSub: (c: string) => `Copia uno en ${c} para probarlo. ${c} te enseña cada publicación antes de programar o publicar nada.`,
    groupLabel: { plan: 'Planificar', publish: 'Publicar', learn: 'Aprender' },
    prompts: {
      plan: [
        'Planifica las publicaciones de la semana que viene para Instagram, LinkedIn y X, y enséñame el calendario.',
        'Convierte este artículo del blog en una publicación para cada una de mis cuentas.',
        'Dame tres ideas de publicación para este mes, según lo que ha funcionado.',
      ],
      publish: [
        'Publica este anuncio en todas mis cuentas, cada una con su estilo.',
        'Programa las versiones de LinkedIn y X para el martes a las 9.',
        '¿Qué hay programado esta semana? Pasa las del viernes al lunes.',
      ],
      learn: [
        '¿Qué cuenta funcionó mejor el mes pasado, y por qué?',
        'Compara la interacción de mi Instagram y mi LinkedIn este trimestre.',
        '¿De qué debería publicar más en cada cuenta?',
      ],
    },
    panelsEyebrow: 'En el chat',
    panelsTitle: 'Lo ves antes de que salga',
    panelsSub: (c: string) => `${c} muestra los paneles de Antwork dentro de la conversación, así que revisas, editas y programas sin abrir otra app.`,
    panelPost: 'La tarjeta de publicación',
    panelPostBody: 'El borrador, editable ahí mismo, con los botones Publicar y Programar.',
    panelCalendar: 'El calendario',
    panelCalendarBody: 'Todo lo programado, en todas las cuentas conectadas, por día.',
    panelMedia: 'Tu biblioteca de medios',
    panelMediaBody: 'Fotos y vídeos que has subido, listos para adjuntar a cualquier publicación.',
    schedule: 'Programar',
    publish: 'Publicar',
    month: 'OCTUBRE',
    optionsEyebrow: 'Tus opciones',
    optionsTitle: (c: string) => `Tres formas de gestionar tus redes desde ${c}`,
    optionsSub: 'Todas funcionan. Cambia dónde ocurre el trabajo y cuánto tienes que configurar.',
    optionsCols: ['Antwork', 'Una herramienta de automatización', 'Hacerlo tú'],
    optionsRows: (c: string) => [
      ['Dónde lo pides', `En ${c}`, 'En un flujo que construyes', 'En tu propio código'],
      ['Cuentas', 'Ocho plataformas, una conexión', 'Una integración por plataforma', 'Una API por plataforma'],
      ['Escribe por cuenta', 'Cada cuenta con su voz', 'Solo lo que conectes', 'Solo lo que construyas'],
      ['Te enseña la publicación antes', 'Siempre', 'Depende del flujo', 'Depende de lo que construyas'],
      ['Código necesario', 'Ninguno', 'Ninguno', 'Sí'],
    ],
    techEyebrow: 'Para perfiles técnicos',
    techTitle: 'Cómo funciona la conexión',
    serverTitle: 'El servidor',
    serverRows: [
      ['URL', ANTWORK_MCP_URL],
      ['Transporte', 'Streamable HTTP'],
      ['Autenticación', 'OAuth 2.1, registro dinámico de cliente y PKCE'],
      ['Clave de API', 'Ninguna'],
    ] as const,
    troubleTitle: 'Si algo no funciona',
    trouble: (c: string): [string, string][] => [
      ['No aparecen las herramientas de Antwork', `Reinicia ${c} después de añadirlo. La mayoría de apps solo leen su configuración MCP al arrancar.`],
      ['La pantalla de consentimiento vuelve una y otra vez', 'La sesión caducó o se revocó el permiso. Apruébalo una vez más; los permisos se renuevan solos mientras lo usas.'],
      ['Las herramientas responden pero no encuentran cuentas', 'Todavía no hay ninguna cuenta social conectada. Pide los enlaces de conexión o conecta una en la aplicación web de Antwork.'],
    ],
    faqEyebrow: 'Preguntas',
    faqTitle: (c: string) => `${c} y las redes sociales, respondido`,
    faqLead: (c: string) => `¿Puede ${c} publicar en redes sociales?`,
    faqLeadAnswer: (c: string, list: string) =>
      `Sí, con Antwork. ${c} publica en ${list} desde el mismo sitio, con cada cuenta conectada una vez por el inicio de sesión de su plataforma. Redactar y publicar son pasos separados, así que nada sale hasta que lo dices.`,
    otherEyebrow: 'Otras apps de IA',
    otherTitle: '¿Usas otro asistente?',
    installHow: (id: string, kind: InstallKind) =>
      id === 'claude-desktop'
        ? 'Una URL de conector'
        : id === 'chatgpt'
          ? 'Una app en Modo Desarrollador'
          : kind === 'command'
            ? 'Un comando'
            : kind === 'deeplink'
              ? 'Un clic'
              : 'Un fragmento de configuración',
    linkIndex: 'Todas las apps de IA',
    linkSocials: 'Todas las plataformas',
    linkClientDocs: 'Referencia del servidor MCP',
    linkSkills: 'Skills de agente de código abierto',
    ctaTitle: (c: string) => `Todas tus redes sociales, desde ${c}.`,
    ctaBody: (client: string) =>
      client === 'claude-desktop'
        ? 'Gratis para 2 cuentas sociales. Se configura en unos dos minutos.'
        : 'Gratis para 2 cuentas sociales. Se configura en unos minutos.',
    campaignAsk: 'Anuncia nuestra carta de otoño en Instagram, LinkedIn y X, cada una con su estilo, y prográmalas para el jueves a las 18:00.',
    campaignTool: 'Leídas las publicaciones recientes de 3 cuentas',
    campaignReply: 'Tres borradores, uno por cuenta, cada uno con la voz de esa cuenta. Salen el jueves cuando lo confirmes.',
    campaign: {
      instagram: 'El otoño ya está en la carta. Desliza para ver tres platos nuevos →',
      linkedin: 'Tras tres meses de pruebas, ya está aquí nuestra carta de otoño. Qué ha cambiado, y por qué.',
      x: 'Vuelve la crema de calabaza. Y las mesas para el viernes.',
    },
    cardWhen: 'JUE 18:00',
    reviewEach: 'Revisar cada una',
    scheduleAll: 'Programar las 3',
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
    deeplinkNote: 'el nombre del servidor y la URL van dentro del enlace',
  },
} as const

