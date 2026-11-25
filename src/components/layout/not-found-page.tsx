'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ArrowRight } from 'lucide-react'
import { raisedClass } from '@/components/ui/raised-button'
import { HtmlDocument } from '@/components/layout/html-document'
import { CriticalStyles, FullStylesheet, WhenStyled } from '@/components/layout/critical-styles'
import type enMessages from '@/messages/en.json'

type NotFoundCopy = (typeof enMessages)['notFound']

/**
 * The 404 page `app/not-found.tsx` renders, as a whole document.
 *
 * The locale comes from the URL, not a request header. Next renders the root
 * not-found boundary as part of every page's tree, so a `headers()` call here
 * made every route in the app dynamic, exactly like the one the root layout
 * used to make (#796). `usePathname()` is known while a page prerenders and
 * while a 404 renders on demand, so `/es/...` still gets the Spanish page, with
 * `lang="es"`, in the server HTML.
 *
 * `/es` is the only prefixed locale (`localePrefix: 'as-needed'`), so anything
 * else is English.
 */
export function NotFoundPage({ copy }: { copy: Record<'en' | 'es', NotFoundCopy> }) {
  const pathname = usePathname()
  const locale = /^\/es(\/|$)/.test(pathname ?? '') ? 'es' : 'en'
  const t = copy[locale]

  return (
    <HtmlDocument locale={locale}>
      {/* Styled like a public page (#3355). A stylesheet import here would be
          preloaded by every page, since Next ships this boundary's CSS with
          each one. After a `notFound()` Next renders this page in the browser,
          where there is no inline CSS: `WhenStyled` holds it until the full
          sheet is in, as the stylesheet link used to. */}
      <CriticalStyles />
      <FullStylesheet />
      <WhenStyled>
      <div className="min-h-screen bg-[#FDFCF9] text-[#1A1A1A] flex flex-col items-center justify-center px-6 py-12">
        <div className="flex flex-col items-center text-center max-w-[560px] w-full">
          {/* Giant number */}
          <div
            className="font-semibold leading-none select-none text-[140px] sm:text-[180px] md:text-[200px] text-[#1A1A1A] tracking-[-0.04em]"
            aria-hidden="true"
          >
            {t.code}
          </div>

          {/* Title */}
          <h1 className="font-semibold text-[#1A1A1A] text-[28px] sm:text-[34px] md:text-[40px] leading-[1.1] tracking-[-0.025em] mt-4">
            {t.title}
          </h1>

          {/* Description */}
          <p className="font-sans text-[#555555] text-[15px] md:text-[16px] leading-[1.55] mt-4 max-w-[440px]">
            {t.description}
          </p>

          {/* CTAs */}
          <div className="flex flex-col sm:flex-row items-center gap-3.5 mt-9">
            <Link
              href="/"
              className={raisedClass(
                'primary',
                'gap-2 px-6 py-3 font-sans text-[14px] font-semibold'
              )}
            >
              {t.goHome}
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <Link
              href="/blog"
              className={raisedClass(
                'neutral',
                'gap-2 px-6 py-3 font-sans text-[14px] font-semibold'
              )}
            >
              {t.readJournal}
            </Link>
          </div>

          {/* Separator + footer links */}
          <div className="w-48 h-px bg-[#E5E2DC] mt-12 mb-5" />
          <div className="flex items-center gap-4">
            <Link
              href="/pricing"
              className="font-sans text-[12px] text-[#777777] hover:text-[#1A1A1A] transition-colors"
            >
              {t.pricing}
            </Link>
            <span className="text-[#CCCCCC]">·</span>
            <Link
              href="/contact"
              className="font-sans text-[12px] text-[#777777] hover:text-[#1A1A1A] transition-colors"
            >
              {t.contact}
            </Link>
            <span className="text-[#CCCCCC]">·</span>
            <Link
              href="/#features"
              className="font-sans text-[12px] text-[#777777] hover:text-[#1A1A1A] transition-colors"
            >
              {t.features}
            </Link>
          </div>
        </div>
      </div>
      </WhenStyled>
    </HtmlDocument>
  )
}
