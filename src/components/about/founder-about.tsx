'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { Link } from '@/i18n/routing'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { founder } from '@/lib/seo'
import { raisedButtonClass } from '@/components/ui/raised-button'

/**
 * The /about body.
 *
 * Deliberately short. The job here is to be a real, identifiable person with
 * profiles that resolve, not to tell a founding story nobody asked for — so
 * the page is a portrait, three claims that are actually true of a one-person
 * product, the links, and a way to write.
 *
 * Every claim on this page has to survive the reader checking it. There are no
 * user counts, no funding, no "trusted by" line: those are the first things an
 * unknown solo product is tempted to invent and the first things that get
 * caught.
 */

const EYEBROW = 'font-mono text-[10px] font-semibold tracking-[0.12em] text-[#8C857D] uppercase'

/** The profile row. `founder.profiles` is the same set the JSON-LD `sameAs` emits. */
const LINKS = [
  { key: 'site', href: founder.site, value: 'ikergonzalez.dev' },
  { key: 'linkedin', href: 'https://www.linkedin.com/in/ikgonzal/', value: '@ikgonzal' },
  { key: 'x', href: 'https://x.com/ikerbuilds', value: '@ikerbuilds' },
  { key: 'github', href: 'https://github.com/iker-gonzalez', value: 'iker-gonzalez' },
] as const

const PRINCIPLES = ['solo', 'yourWords', 'reply'] as const

export function FounderAbout() {
  const t = useTranslations('about')

  return (
    <div className="bg-paper">
      {/* Context bar, matching /contact — same chrome, so arriving from there
          does not feel like landing on a different site. */}
      <div className="bg-band border-b border-[#D8D3C9] px-[18px] md:px-10 py-3">
        <div className="mx-auto w-full max-w-[1280px] flex items-center gap-[9px] font-mono text-[10px] tracking-[0.12em]">
          <span className="text-[#8C857D]">{t('breadcrumb.root')}</span>
          <span className="text-[#8C857D]" aria-hidden>/</span>
          <span className="font-semibold text-ink">{t('breadcrumb.current')}</span>
        </div>
      </div>

      {/* Hero. Photo first on mobile so the face arrives before the claim. */}
      <section className="border-b border-rule px-[18px] md:px-10 pt-12 md:pt-16 pb-10 md:pb-[52px]">
        <div className="mx-auto w-full max-w-[1280px] flex flex-col-reverse md:flex-row md:items-center gap-8 md:gap-12">
          <div className="flex flex-col gap-3.5 md:flex-1">
            <span className={EYEBROW}>{t('hero.label')}</span>
            <h1 className="font-ibm-plex text-[40px] sm:text-[48px] md:text-[56px] font-bold text-ink leading-[1.02]">
              {t('hero.title')}
            </h1>
            <p className="font-sans text-[16px] md:text-[17px] text-ink-soft leading-[27px] max-w-[620px]">
              {t('hero.description')}
            </p>
          </div>
          {/* `object-top`: the source is a 2344x2776 portrait and centring it
              crops the face off the top. Same framing the footer chip and the
              blog byline use. */}
          <div className="shrink-0 w-[132px] h-[132px] md:w-[188px] md:h-[188px] rounded-[6px] border-[1.5px] border-ink overflow-hidden shadow-[0px_3px_0px_0px_theme(colors.lift)]">
            <Image
              src="/profile-croped.jpg"
              alt={String(t('hero.photoAlt'))}
              width={376}
              height={376}
              priority
              className="w-full h-full object-cover object-top"
            />
          </div>
        </div>
      </section>

      {/* Body */}
      <section className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 pt-10 md:pt-14 pb-16 md:pb-[76px] flex flex-col lg:flex-row gap-10 lg:gap-14 items-start">
        <div className="w-full lg:flex-1 min-w-0 flex flex-col gap-9">
          <div className="flex flex-col gap-4">
            <span className={EYEBROW}>{t('story.label')}</span>
            {(['p1', 'p2', 'p3'] as const).map((k) => (
              <p key={k} className="font-sans text-[15px] md:text-[15.5px] text-ink-soft leading-[26px] max-w-[640px]">
                {t(`story.${k}`)}
              </p>
            ))}
          </div>

          <div className="flex flex-col gap-3.5">
            <span className={EYEBROW}>{t('principles.label')}</span>
            <ul className="list-none p-0 m-0 grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              {PRINCIPLES.map((k) => (
                <li
                  key={k}
                  className="bg-band border-[1.5px] border-[#D8D3C9] rounded-[4px] p-[17px] flex flex-col gap-2"
                >
                  <span className="font-ibm-plex text-[15px] font-bold text-ink leading-[20px]">
                    {t(`principles.${k}.title`)}
                  </span>
                  <span className="font-sans text-[13px] text-ink-soft leading-[20px]">
                    {t(`principles.${k}.body`)}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link href="/contact" className={raisedButtonClass('primary', 'md')}>
              {t('cta.write')}
              <ArrowRight className="w-[15px] h-[15px]" />
            </Link>
            <Link
              href="/pricing"
              className="font-sans text-[14px] font-semibold text-ink-soft hover:text-flame transition-colors"
            >
              {t('cta.pricing')}
            </Link>
          </div>
        </div>

        {/* Rail: the profiles. These are the `sameAs` set, rendered — a claim
            about who this is that the reader can check in one click. */}
        <aside className="w-full lg:w-[340px] shrink-0">
          <span className={EYEBROW}>{t('links.label')}</span>
          <ul className="list-none p-0 m-0 pt-3.5">
            {LINKS.map(({ key, href, value }, i) => (
              <li key={key} className={`border-t border-rule ${i === LINKS.length - 1 ? 'border-b' : ''}`}>
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-center gap-3 py-[13px]"
                >
                  <span className="flex-1 min-w-0 flex flex-col gap-[3px]">
                    <span className="font-mono text-[9px] tracking-[0.1em] text-[#8C857D] uppercase">
                      {t(`links.${key}`)}
                    </span>
                    <span className="font-sans text-[13.5px] text-ink truncate group-hover:text-flame transition-colors">
                      {value}
                    </span>
                  </span>
                  <ArrowUpRight
                    className="w-3.5 h-3.5 text-[#D8D3C9] shrink-0 group-hover:text-flame transition-colors"
                    aria-hidden
                  />
                </a>
              </li>
            ))}
          </ul>
        </aside>
      </section>
    </div>
  )
}
