'use client'

import React from 'react'
import Image from 'next/image'
import { Link } from '@/i18n/routing'
import { useRouter } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useTranslations, useLocale } from 'next-intl'
import { ArrowRight } from 'lucide-react'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { raisedClass, raisedCardClass } from '@/components/ui/raised-button'
import { SectionHead, Stat, OnwardLink } from '@/components/socials/cluster-blocks'

const platforms = [
  { name: 'LinkedIn', slug: 'linkedin', logo: '/linkedin-logo.svg', descKey: 'list.linkedin' as const },
  { name: 'X', slug: 'x', logo: '/x-logo.svg', descKey: 'list.x' as const },
  { name: 'Instagram', slug: 'instagram', logo: '/Instagram_logo_2022.svg.webp', unoptimized: true, descKey: 'list.instagram' as const },
  { name: 'Facebook', slug: 'facebook', logo: '/facebook-logo.svg', descKey: 'list.facebook' as const },
  { name: 'YouTube', slug: 'youtube', logo: '/youtube-logo.svg', descKey: 'list.youtube' as const },
  { name: 'TikTok', slug: 'tiktok', logo: '/tiktok-logo.svg', descKey: 'list.tiktok' as const },
  { name: 'Threads', slug: 'threads', logo: '/threads-white-icon.webp', invert: true, unoptimized: true, descKey: 'list.threads' as const },
  { name: 'Pinterest', slug: 'pinterest', logo: '/pinterest-logo.svg', descKey: 'list.pinterest' as const },
]

/** The per-platform numbers, read from the rules file in the route. */
export interface HubPlatformFacts {
  textLimit: number
  maxTotalItems: number
}

export interface HubAgent {
  client: string
  name: string
  href: string
  logo: string | null
  /** The mark is white-on-transparent and needs flattening to ink on cream. */
  logoInvert: boolean
}

interface SocialsHubPageProps {
  /** Keyed by slug. Derived from `platform-rules.json`, never hand-typed. */
  facts: Record<string, HubPlatformFacts>
  /** The MCP clients that can drive these platforms, for the agent row. */
  agents: HubAgent[]
  /** How many client × platform guides exist, for the hero stat. */
  pairCount: number
}

export function SocialsHubPage({ facts, agents, pairCount }: SocialsHubPageProps) {
  const router = useRouter()
  const { user } = useAuth()
  const locale = useLocale()
  const t = useTranslations('publicSocials')

  const handleCTA = () => {
    router.push(user ? '/home' : '/login')
  }

  const num = (n: number) => n.toLocaleString(locale === 'es' ? 'es-ES' : 'en-US')

  const steps = [
    { title: t('hub.step1Title'), body: t('hub.step1Body') },
    { title: t('hub.step2Title'), body: t('hub.step2Body') },
    { title: t('hub.step3Title'), body: t('hub.step3Body') },
    { title: t('hub.step4Title'), body: t('hub.step4Body') },
  ]

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />

      {/* Hero. Claim on the left, the numbers the publishers enforce on the
          right — same shape as /automate and the platform pages. */}
      <section className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 pt-14 md:pt-20">
        <div className="flex flex-col gap-6">
          <div className="flex items-baseline gap-4">
            <span className="font-mono text-[12px] font-bold tracking-[0.28em] text-[#FF6D1F] uppercase">
              {t('hub.label')}
            </span>
            <span className="grow h-px bg-[#EAE7E0]" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
            <div className="lg:col-span-7 flex flex-col gap-6">
              <h1 className="text-[42px] md:text-[62px] lg:text-[74px] font-extrabold tracking-[-0.035em] leading-[0.98] whitespace-pre-line">
                {t('hub.title')}
              </h1>
              <p className="font-sans text-[17px] md:text-[20px] leading-[1.55] text-[#333333] max-w-[52ch] whitespace-pre-line">
                {t('hub.subtitle')}
              </p>
              <div className="flex flex-wrap items-center gap-3.5">
                <button
                  onClick={handleCTA}
                  className={raisedClass(
                    'primary',
                    'gap-2.5 px-6 py-3.5 font-sans text-[15px] font-semibold'
                  )}
                >
                  {t('hub.ctaStart')}
                  <ArrowRight aria-hidden="true" className="w-4 h-4" strokeWidth={2.5} />
                </button>
                <Link
                  href="/pricing"
                  className={raisedClass(
                    'neutral',
                    'gap-2.5 px-6 py-3.5 font-sans text-[15px] font-medium'
                  )}
                >
                  {t('hub.ctaPricing')}
                  <ArrowRight
                    aria-hidden="true"
                    className="w-3.5 h-3.5 text-[#FF6D1F]"
                    strokeWidth={2.5}
                  />
                </Link>
              </div>
            </div>

            <div className="lg:col-span-5 grid grid-cols-2 border-[1.5px] border-[#1A1A1A] bg-white">
              <Stat
                label={t('hub.statPlatforms')}
                value={String(platforms.length)}
                className="border-r border-[#EAE7E0]"
              />
              <Stat label={t('hub.statAgents')} value={String(agents.length)} />
              <Stat
                label={t('hub.statPairs')}
                value={String(pairCount)}
                className="col-span-2 border-t border-[#EAE7E0]"
              />
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 pt-20 md:pt-24">
        <div className="flex flex-col gap-20 md:gap-24">
          {/* Platform grid — each card carries the two numbers that decide
              whether a draft is publishable, so the grid is not eight
              identical marketing tiles. */}
          <section className="flex flex-col gap-7">
            <SectionHead title={t('hub.allHeadline')} />
            <p className="font-sans text-[15.5px] leading-[1.75] text-[#555555] max-w-[62ch]">
              {t('hub.gridIntro')}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {platforms.map((p) => {
                const f = facts[p.slug]
                return (
                  <Link
                    key={p.slug}
                    href={`/socials/${p.slug}` as never}
                    className={raisedCardClass('group flex flex-col gap-4 p-6 bg-[#FDFCF9]')}
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center justify-center w-10 h-10 bg-white border-[1.5px] border-[#1A1A1A]">
                        <Image
                          src={p.logo}
                          alt=""
                          aria-hidden
                          width={22}
                          height={22}
                          className={`object-contain w-[22px] h-[22px] ${
                            'invert' in p && p.invert ? 'brightness-0' : ''
                          }`}
                          unoptimized={p.unoptimized}
                        />
                      </span>
                      <ArrowRight
                        aria-hidden="true"
                        className="w-4 h-4 text-[#A8A29B] group-hover:text-[#FF6D1F] group-hover:translate-x-0.5 transition-all"
                      />
                    </div>
                    <h3 className="text-[20px] font-bold tracking-[-0.02em] group-hover:text-[#FF6D1F] transition-colors">
                      {p.name}
                    </h3>
                    <p className="font-sans text-[13.5px] text-[#555555] leading-[1.6]">
                      {t(p.descKey)}
                    </p>
                    {f ? (
                      <dl className="mt-auto pt-4 border-t border-[#EAE7E0] grid grid-cols-2 gap-3">
                        <div className="flex flex-col gap-0.5">
                          <dt className="font-mono text-[9.5px] font-bold tracking-[0.18em] text-[#A8A29B] uppercase">
                            {t('hub.factChars')}
                          </dt>
                          <dd className="font-mono text-[15px] font-bold">{num(f.textLimit)}</dd>
                        </div>
                        <div className="flex flex-col gap-0.5">
                          <dt className="font-mono text-[9.5px] font-bold tracking-[0.18em] text-[#A8A29B] uppercase">
                            {t('hub.factMedia')}
                          </dt>
                          <dd className="font-mono text-[15px] font-bold">
                            {String(f.maxTotalItems)}
                          </dd>
                        </div>
                      </dl>
                    ) : null}
                  </Link>
                )
              })}
            </div>
            <p className="font-sans text-[13.5px] leading-[1.7] text-[#777777] max-w-[62ch]">
              {t('hub.limitsNote')}
            </p>
          </section>

          {/* How it works — the four steps that actually happen, in order. */}
          <section className="flex flex-col gap-7">
            <SectionHead title={t('hub.howHeadline')} />
            <p className="font-sans text-[15.5px] leading-[1.75] text-[#555555] max-w-[62ch]">
              {t('hub.howIntro')}
            </p>
            <div className="flex flex-col gap-5">
              {steps.map((s, i) => (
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
                    <span className="font-sans text-[15.5px] font-semibold">{s.title}</span>
                  </div>
                  <p className="font-sans text-[15.5px] leading-[1.75] text-[#444444]">{s.body}</p>
                </article>
              ))}
            </div>
          </section>

          {/* The agents. The platform pages link out per agent; the hub links
              to each agent's own page so the two clusters meet here. */}
          {agents.length > 0 ? (
            <section className="flex flex-col gap-7">
              <SectionHead title={t('hub.agentsHeadline')} />
              <p className="font-sans text-[15.5px] leading-[1.75] text-[#555555] max-w-[62ch]">
                {t('hub.agentsIntro')}
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {agents.map((a) => (
                  <Link
                    key={a.client}
                    href={a.href as never}
                    className={raisedCardClass(
                      'group flex items-center gap-3 py-4 px-4 bg-[#FDFCF9]'
                    )}
                  >
                    {a.logo ? (
                      <Image
                        src={a.logo}
                        alt=""
                        aria-hidden
                        width={20}
                        height={20}
                        className={`object-contain shrink-0 ${
                          a.logoInvert ? 'brightness-0' : ''
                        }`}
                        unoptimized
                      />
                    ) : null}
                    <span className="font-sans text-[13.5px] font-medium group-hover:text-[#FF6D1F] transition-colors">
                      {a.name}
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}

          {/* Onward. The hub reached only its own eight children before. */}
          <section className="flex flex-col gap-6">
            <div className="flex items-center gap-4">
              <span className="font-mono text-[11px] font-bold tracking-[0.24em] text-[#A8A29B] uppercase">
                {t('hub.keepGoing')}
              </span>
              <span className="grow h-px bg-[#EAE7E0]" />
            </div>
            <div className="flex flex-wrap gap-3.5">
              <OnwardLink href="/automate" label={t('hub.linkAutomate')} />
              <OnwardLink href="/docs/mcp" label={t('hub.linkDocs')} />
              <OnwardLink href="/docs/skills" label={t('hub.linkSkills')} />
              <OnwardLink href="/pricing" label={t('hub.linkPricing')} />
            </div>
          </section>
        </div>
      </div>

      {/* Final CTA */}
      <section className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 pt-20 md:pt-24 pb-20 md:pb-24">
        <div className="bg-[#1A1A1A] text-[#FDFCF9] px-8 md:px-14 py-12 md:py-14 flex flex-col md:flex-row md:items-center justify-between gap-8">
          <div className="flex flex-col gap-3 max-w-[640px]">
            <h2 className="text-[30px] md:text-[42px] font-bold tracking-[-0.03em] leading-[1.05]">
              {t('hub.ctaTitle')}
            </h2>
            <p className="font-sans text-[16px] leading-[1.6] text-[#FDFCF9]/70">
              {t('hub.ctaSubtitle')}
            </p>
          </div>
          <button
            onClick={handleCTA}
            className={raisedClass(
              'primary',
              'shrink-0 gap-2.5 px-7 py-4 font-sans text-[16px] font-semibold border-[#FDFCF9]'
            )}
          >
            {t('hub.ctaStart')}
            <ArrowRight aria-hidden="true" className="w-4 h-4" strokeWidth={2.5} />
          </button>
        </div>
      </section>

      <LandingFooter />
    </div>
  )
}
