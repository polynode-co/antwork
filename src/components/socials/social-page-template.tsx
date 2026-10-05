'use client'

import React from 'react'
import Image from 'next/image'
import { Link } from '@/i18n/routing'
import { useRouter } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useTranslations, useLocale } from 'next-intl'
import { ArrowLeft, ArrowRight, Info } from 'lucide-react'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { raisedClass, raisedCardClass } from '@/components/ui/raised-button'
import { SectionHead, Stat, OnwardLink } from '@/components/socials/cluster-blocks'
import type { PlatformFacts } from '@/lib/automation-pages'
import type { ToolLink, PlatformTool } from '@/lib/cross-links'

interface UseCaseProps {
  tag: string
  prompt: string
  outcome: string
}

interface OtherPlatform {
  name: string
  href: string
  logo: string
  invert?: boolean
  unoptimized?: boolean
}

/**
 * One agent that can drive this platform. `href` is the pair's own page where
 * one exists and the client hub otherwise — see `automationClientsForPlatform`.
 */
interface AutomationLink {
  client: string
  name: string
  href: string
}

interface SocialPageProps {
  platformName: string
  platformLogo: string
  platformLogoInvert?: boolean
  platformLogoUnoptimized?: boolean
  eyebrow: string
  title: string
  subtitle: string
  useCases: UseCaseProps[]
  otherPlatforms: OtherPlatform[]
  /**
   * Resolved by the route (a server component) rather than here, so
   * `automation-pages.ts` and the rules file it reads stay out of this
   * client bundle.
   */
  automations?: AutomationLink[]
  /** A longer guide for choosing how to automate this platform, linked under the buttons. */
  guide?: { href: string; label: string }
  /**
   * Everything the server actually enforces for this platform, read from
   * `platform-rules.json`.
   *
   * This replaces a hand-typed `specs` array that had drifted badly: the page
   * claimed LinkedIn took 20 media items (it takes 9) and 10 minutes of video
   * (30), Facebook 240 minutes (20), Threads 10 items (20), and Pinterest a
   * 100/500 character limit that matched nothing at all. Derived values cannot
   * drift.
   */
  facts: PlatformFacts
  /** The free tools whose data covers this platform — see `toolsForPlatform`. */
  tools?: ToolLink[]
}

const TOOL_LABEL_KEY: Record<PlatformTool, string> = {
  'best-time-to-post': 'toolBestTime',
  'character-counter': 'toolCharacterCounter',
  'image-size-guide': 'toolImageSizeGuide',
  'engagement-calculator': 'toolEngagementCalculator',
}

export function SocialPageTemplate({
  platformName,
  platformLogo,
  platformLogoInvert,
  platformLogoUnoptimized,
  title,
  subtitle,
  useCases,
  otherPlatforms,
  automations = [],
  guide,
  facts,
  tools = [],
}: SocialPageProps) {
  const router = useRouter()
  const { user } = useAuth()
  const locale = useLocale()
  const t = useTranslations('publicSocials.template')

  const handleCTA = () => {
    router.push(user ? '/home' : '/login')
  }

  const num = (n: number) => n.toLocaleString(locale === 'es' ? 'es-ES' : 'en-US')
  const mediaLabel: Record<string, string> = {
    image: t('mediaImage'),
    gif: t('mediaGif'),
    video: t('mediaVideo'),
    document: t('mediaDocument'),
  }

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />

      {/* Hero. Same shape as the /automate cluster: the claim on the left, the
          hard numbers on the right, so the page leads with something true. */}
      <section className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 pt-14 md:pt-20">
        <div className="flex flex-col gap-6">
          <div className="flex items-baseline gap-4">
            <Link
              href="/socials"
              className="inline-flex items-center gap-1.5 font-mono text-[12px] font-bold tracking-[0.28em] text-[#FF6D1F] uppercase hover:text-[#1A1A1A] transition-colors"
            >
              <ArrowLeft className="w-3 h-3" />
              {t('allPlatforms')}
            </Link>
            <span className="grow h-px bg-[#EAE7E0]" />
            <span className="font-mono text-[12px] tracking-[0.1em] text-[#A8A29B] hidden sm:inline">
              {facts.displayName}
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
            <div className="lg:col-span-7 flex flex-col gap-6">
              <span className="inline-flex items-center justify-center w-[52px] h-[52px] bg-white border-[1.5px] border-[#1A1A1A]">
                <Image
                  src={platformLogo}
                  alt=""
                  aria-hidden
                  width={26}
                  height={26}
                  className={`object-contain w-[26px] h-[26px] ${
                    platformLogoInvert ? 'brightness-0' : ''
                  }`}
                  unoptimized={platformLogoUnoptimized}
                />
              </span>
              <h1 className="text-[42px] md:text-[62px] lg:text-[74px] font-extrabold tracking-[-0.035em] leading-[0.98]">
                {title}
              </h1>
              <p className="font-sans text-[17px] md:text-[20px] leading-[1.55] text-[#333333] max-w-[52ch]">
                {subtitle}
              </p>
              <div className="flex flex-wrap items-center gap-3.5">
                <button
                  onClick={handleCTA}
                  className={raisedClass(
                    'primary',
                    'gap-2.5 px-6 py-3.5 font-sans text-[15px] font-semibold'
                  )}
                >
                  {t('ctaStart')}
                  <ArrowRight aria-hidden="true" className="w-4 h-4" strokeWidth={2.5} />
                </button>
                <Link
                  href="/pricing"
                  className={raisedClass(
                    'neutral',
                    'gap-2.5 px-6 py-3.5 font-sans text-[15px] font-medium'
                  )}
                >
                  {t('ctaPricing')}
                  <ArrowRight
                    aria-hidden="true"
                    className="w-3.5 h-3.5 text-[#FF6D1F]"
                    strokeWidth={2.5}
                  />
                </Link>
              </div>
            </div>

            <div className="lg:col-span-5 grid grid-cols-2 border-[1.5px] border-[#1A1A1A] bg-white">
              <Stat label={t('statChars')} value={num(facts.textLimit)} className="border-r border-[#EAE7E0]" />
              <Stat label={t('statMedia')} value={String(facts.maxTotalItems)} />
              <Stat
                label={t('statCounting')}
                value={facts.weightedCounting ? t('countingWeighted') : t('countingCodePoints')}
                className="col-span-2 border-t border-[#EAE7E0]"
              />
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 pt-20 md:pt-24">
        <div className="flex flex-col gap-20 md:gap-24">
          {/* Use cases — the heart of the page */}
          <section className="flex flex-col gap-7">
            <SectionHead title={t('useCasesHeadline', { platform: platformName })} />
            <p className="font-sans text-[15.5px] leading-[1.75] text-[#555555] max-w-[60ch]">
              {t('useCasesIntro')}
            </p>
            <div className="flex flex-col gap-5">
              {useCases.map((uc, i) => (
                <article
                  key={i}
                  className={raisedCardClass(
                    'grid grid-cols-1 md:grid-cols-[200px_minmax(0,1fr)] gap-6 md:gap-10 p-6 md:p-8 bg-[#FDFCF9]'
                  )}
                >
                  <div className="flex flex-col gap-2">
                    <span className="font-mono text-[26px] font-bold text-[#FF6D1F] leading-none">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <span className="font-sans text-[15.5px] font-semibold">{uc.tag}</span>
                  </div>
                  <div className="flex flex-col gap-4">
                    <p className="text-[18px] md:text-[20px] leading-[1.45]">{uc.prompt}</p>
                    <div className="flex items-start gap-2.5">
                      <span className="mt-2 w-4 h-0.5 bg-[#FF6D1F] shrink-0" />
                      <p className="font-sans text-[14.5px] text-[#555555] leading-[1.65]">
                        {uc.outcome}
                      </p>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>

          {/* The enforced limits. This is the canonical home for them — the
              /automate leaves used to carry the same table 64 times over and
              now link here instead. */}
          <section className="flex flex-col gap-7">
            <SectionHead title={t('limitsHeadline', { platform: platformName })} />
            <p className="font-sans text-[15.5px] leading-[1.75] text-[#555555]">
              {t('limitsIntro', { limit: num(facts.textLimit) })}
              {facts.weightedCounting ? ` ${t('weighted')}` : ''}
              {facts.derivedTitleLimit
                ? ` ${t('derivedTitle', { n: facts.derivedTitleLimit })}`
                : ''}
            </p>

            {/* Desktop: one ruled table. Phone: a card per media type — five
                columns cannot survive 390px and a scroller hides the ceiling. */}
            <div className="hidden md:block font-mono text-[13px]">
              <div className="grid grid-cols-[130px_minmax(0,1.4fr)_110px_110px_minmax(0,1.6fr)] py-3 border-b-[1.5px] border-[#1A1A1A] font-sans text-[10px] font-bold tracking-[0.2em] text-[#A8A29B] uppercase">
                <span>{t('colType')}</span>
                <span>{t('colFormats')}</span>
                <span>{t('colMaxSize')}</span>
                <span>{t('colPerPost')}</span>
                <span>{t('colCeiling')}</span>
              </div>
              {facts.media.map((row) => (
                <div
                  key={row.type}
                  className="grid grid-cols-[130px_minmax(0,1.4fr)_110px_110px_minmax(0,1.6fr)] py-4 border-b border-[#EAE7E0] items-center"
                >
                  <span className="font-sans text-[15px] font-semibold">{mediaLabel[row.type]}</span>
                  <span className="text-[#555555]">{row.extensions}</span>
                  <span>{row.maxSize}</span>
                  <span>{row.maxItems}</span>
                  <span className="text-[#555555]">{row.ceiling || '—'}</span>
                </div>
              ))}
            </div>

            <div className="md:hidden flex flex-col gap-3">
              {facts.media.map((row) => (
                <div
                  key={row.type}
                  className="border border-[#EAE7E0] bg-white px-4 py-4 flex flex-col gap-2.5"
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-sans text-[16px] font-bold">{mediaLabel[row.type]}</span>
                    <span className="font-mono text-[12px] text-[#555555]">{row.extensions}</span>
                  </div>
                  <dl className="flex flex-col gap-1.5 font-mono text-[12px]">
                    <div className="flex justify-between border-t border-[#EAE7E0] pt-1.5">
                      <dt className="text-[#A8A29B] uppercase">{t('colMaxSize')}</dt>
                      <dd>{row.maxSize}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#A8A29B] uppercase">{t('colPerPost')}</dt>
                      <dd>{row.maxItems}</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-[#A8A29B] uppercase">{t('colCeiling')}</dt>
                      <dd className="text-right">{row.ceiling || '—'}</dd>
                    </div>
                  </dl>
                </div>
              ))}
            </div>

            <ul className="flex flex-col gap-2 font-sans text-[14.5px] leading-[1.7] text-[#666666]">
              <li>— {t('maxTotal', { n: facts.maxTotalItems })}</li>
              <li>— {facts.canMixImageAndVideo ? t('mixImageVideoYes') : t('mixImageVideoNo')}</li>
              {facts.media.some((m) => m.type === 'document') ? (
                <li>— {facts.canMixDocumentWithMedia ? t('mixDocYes') : t('mixDocNo')}</li>
              ) : null}
            </ul>

            <div className="flex gap-3 items-start bg-[#FAF7F1] border-l-[3px] border-[#FF6D1F] px-5 py-4">
              <Info
                aria-hidden="true"
                className="w-4 h-4 text-[#FF6D1F] shrink-0 mt-0.5"
                strokeWidth={2}
              />
              <p className="font-sans text-[13.5px] leading-[1.6] text-[#555555]">
                {t('limitsSource')}
              </p>
            </div>
          </section>

          {/* The free tools that cover this platform. Each one links back
              here, so the two clusters reach each other in both directions. */}
          {tools.length > 0 && (
            <section className="flex flex-col gap-7">
              <SectionHead title={t('toolsHeadline', { platform: platformName })} />
              <p className="font-sans text-[15.5px] leading-[1.75] text-[#555555] max-w-[60ch]">
                {t('toolsSubtitle')}
              </p>
              <div className="flex flex-wrap gap-3.5">
                {tools.map((tool) => (
                  <OnwardLink
                    key={tool.href}
                    href={tool.href}
                    label={t(TOOL_LABEL_KEY[tool.tool], { platform: platformName })}
                  />
                ))}
              </div>
            </section>
          )}

          {/* Drive it from an agent. Renders nothing when no agent drives this
              platform — an empty heading would be worse than no section. */}
          {automations.length > 0 && (
            <section className="flex flex-col gap-7">
              <SectionHead title={t('automateHeadline', { platform: platformName })} />
              <p className="font-sans text-[15.5px] leading-[1.75] text-[#555555] max-w-[60ch]">
                {t('automateSubtitle')}
              </p>
              <div className="flex flex-wrap gap-3.5">
                {automations.map((a) => (
                  <Link
                    key={a.href}
                    href={a.href as never}
                    className={raisedClass(
                      'neutral',
                      'gap-2.5 px-5 py-3.5 font-sans text-[14.5px] font-medium'
                    )}
                  >
                    {t('automateLinkLabel', { platform: platformName, client: a.name })}
                    <ArrowRight
                      aria-hidden="true"
                      className="w-3.5 h-3.5 text-[#FF6D1F]"
                      strokeWidth={2.5}
                    />
                  </Link>
                ))}
              </div>
              {guide && (
                <Link
                  href={guide.href as never}
                  className="font-sans text-[14.5px] text-[#1A1A1A] underline decoration-[#FF6D1F] underline-offset-4 hover:text-[#FF6D1F] transition-colors self-start"
                >
                  {guide.label}
                </Link>
              )}
            </section>
          )}

          {/* Other platforms */}
          <section className="flex flex-col gap-7">
            <SectionHead title={t('otherHeadline')} />
            <p className="font-sans text-[15.5px] leading-[1.75] text-[#555555] max-w-[60ch]">
              {t('otherSubtitle')}
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
              {otherPlatforms.map((p) => (
                <Link
                  key={p.name}
                  href={p.href as never}
                  className={raisedCardClass(
                    'group flex flex-col items-center justify-center gap-2 py-5 px-3 bg-[#FDFCF9]'
                  )}
                >
                  <Image
                    src={p.logo}
                    alt=""
                    aria-hidden
                    width={24}
                    height={24}
                    className={`object-contain ${p.invert ? 'brightness-0' : ''}`}
                    unoptimized={p.unoptimized}
                  />
                  <span className="font-sans text-[12px] font-medium group-hover:text-[#FF6D1F] transition-colors">
                    {p.name}
                  </span>
                </Link>
              ))}
            </div>
          </section>

          {/* Onward. These pages sat inside their own cluster and the automate
              leaves, but never reached the automate index, the docs or the
              skills page. */}
          <section className="flex flex-col gap-6">
            <div className="flex items-center gap-4">
              <span className="font-mono text-[11px] font-bold tracking-[0.24em] text-[#A8A29B] uppercase">
                {t('keepGoing')}
              </span>
              <span className="grow h-px bg-[#EAE7E0]" />
            </div>
            <div className="flex flex-wrap gap-3.5">
              <OnwardLink href="/automate" label={t('linkAutomate')} />
              <OnwardLink href="/docs/mcp" label={t('linkDocs')} />
              <OnwardLink href="/docs/skills" label={t('linkSkills')} />
            </div>
          </section>
        </div>
      </div>

      {/* Final CTA */}
      <section className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 pt-20 md:pt-24 pb-20 md:pb-24">
        <div className="bg-[#1A1A1A] text-[#FDFCF9] px-8 md:px-14 py-12 md:py-14 flex flex-col md:flex-row md:items-center justify-between gap-8">
          <div className="flex flex-col gap-3 max-w-[640px]">
            <h2 className="text-[30px] md:text-[42px] font-bold tracking-[-0.03em] leading-[1.05]">
              {t('finalHeadline', { platform: platformName })}
            </h2>
            <p className="font-sans text-[16px] leading-[1.6] text-[#FDFCF9]/70">
              {t('finalSubtitle')}
            </p>
          </div>
          <button
            onClick={handleCTA}
            className={raisedClass(
              'primary',
              'shrink-0 gap-2.5 px-7 py-4 font-sans text-[16px] font-semibold border-[#FDFCF9]'
            )}
          >
            {t('ctaStart')}
            <ArrowRight aria-hidden="true" className="w-4 h-4" strokeWidth={2.5} />
          </button>
        </div>
      </section>

      <LandingFooter />
    </div>
  )
}
