import Link from 'next/link'
import { headers } from 'next/headers'
import { ArrowRight } from 'lucide-react'
import { raisedClass } from '@/components/ui/raised-button'
import enMessages from '@/messages/en.json'
import esMessages from '@/messages/es.json'

/**
 * Root 404. This is the boundary Next actually renders for a programmatic
 * `notFound()` — a nested `[locale]/not-found.tsx` is not reliably triggered for
 * `notFound()` thrown under a dynamic segment + route groups, so localizing here
 * is what guarantees a Spanish visitor (e.g. an unknown `/es/blog/tags/...`
 * slug) gets a Spanish 404 instead of the black English `global-error` screen.
 *
 * Renders in the root layout, which has no `NextIntlClientProvider`, so it can't
 * use next-intl hooks. Locale comes from the middleware-set `x-locale` header
 * (same source the root layout uses) and copy is read straight from the shared
 * message catalog — no separate translation source to drift.
 */
export default async function NotFound() {
  const headersList = await headers()
  const locale = headersList.get('x-locale') === 'es' ? 'es' : 'en'
  const t = (locale === 'es' ? esMessages : enMessages).notFound

  return (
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
            href="/features"
            className="font-sans text-[12px] text-[#777777] hover:text-[#1A1A1A] transition-colors"
          >
            {t.features}
          </Link>
        </div>
      </div>
    </div>
  )
}
