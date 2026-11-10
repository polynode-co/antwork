import { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { Link } from '@/i18n/routing'
import { ArrowRight } from 'lucide-react'
import { generatePageMetadata } from '@/lib/seo'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { PublishedChart } from '@/components/live/published-chart'
import { getPublishedByDay } from '@/lib/live/published-by-day'

// Rendered per request, never prerendered (#2658). The build has no PostHog
// key (it is a Cloud Run runtime secret), so an ISR copy was baked without
// figures at every deploy and served, "Live figures are not available", until
// a visit past its 5 minutes regenerated it.
// The PostHog read keeps its own 5-minute cache (`published-by-day.ts`), so
// PostHog sees at most one query per instance per 5 minutes either way.
export const dynamic = 'force-dynamic'

/**
 * `/live` (antwork.pen "/live · Alt 2", 2026-11-07): how many posts were published
 * through Antwork, per day and network. Data only: counts, never content,
 * accounts or places.
 */

const L = {
  en: {
    metaTitle: 'Live: posts published with Antwork, by network and day | Antwork',
    metaDescription:
      'How many posts were published with Antwork each day, on each social network. Counts only, never content. Updated every 5 minutes.',
    kicker: 'Live · updated every 5 minutes',
    h1: 'Posts published with Antwork, by network and day',
    lede: 'Every post sent through Antwork, counted as it goes out. Counts only, never content.',
    published: 'published',
    today: 'Today',
    unavailable: 'Live figures are not available right now.',
    sample: 'sample data',
    todaySoFar: 'so far',
    lastDays: 'Last {days} days',
    vsPrevious: '{change} on the {days} before',
    perDay: 'Per day, on average',
    networks: 'Networks',
    leads: '{network} leads with {share}%',
    chartTitle: 'Posts per day, by network',
    showAll: 'Show all',
    hint: 'Hover a day for its split. Pick a network to see only it.',
    rangeDays: '{days} days',
    cta: 'Add your posts to tomorrow’s bar',
    start: 'Start free',
  },
  es: {
    metaTitle: 'En directo: posts publicados con Antwork, por red y por día | Antwork',
    metaDescription:
      'Cuántos posts se publicaron con Antwork cada día, en cada red social. Solo cifras, nunca contenido. Se actualiza cada 5 minutos.',
    kicker: 'En directo · se actualiza cada 5 minutos',
    h1: 'Posts publicados con Antwork, por red y por día',
    lede: 'Cada post enviado con Antwork, contado al salir. Solo cifras, nunca contenido.',
    published: 'publicados',
    today: 'Hoy',
    unavailable: 'Las cifras en directo no están disponibles ahora mismo.',
    sample: 'datos de ejemplo',
    todaySoFar: 'hasta ahora',
    lastDays: 'Últimos {days} días',
    vsPrevious: '{change} frente a los {days} anteriores',
    perDay: 'Al día, de media',
    networks: 'Redes',
    leads: '{network} lidera con un {share}%',
    chartTitle: 'Posts al día, por red',
    showAll: 'Ver todas',
    hint: 'Pasa el cursor por un día para ver el reparto. Elige una red para ver solo esa.',
    rangeDays: '{days} días',
    cta: 'Suma tus posts a la barra de mañana',
    start: 'Empieza gratis',
  },
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const t = L[locale === 'es' ? 'es' : 'en']
  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development'
  return generatePageMetadata({ locale, title: t.metaTitle, description: t.metaDescription, path: '/live', noIndex: isDev })
}

export default async function LivePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = L[locale === 'es' ? 'es' : 'en']
  // Never throws: null and the chart says the data is unavailable.
  const chart = await getPublishedByDay(30)

  return (
    <div className="min-h-screen bg-[#FFFEF9] text-ink">
      <LandingHeader />
      <main className="px-[18px] md:px-10 lg:px-[160px]">
        <section className="mx-auto max-w-[1120px] pt-14 pb-8 md:pt-[72px]">
          <span className="inline-flex items-center gap-2 rounded-full bg-[#E8F3EC] px-3 py-1 text-[12.5px] font-semibold text-[#2F7D4F]">
            <span className="h-2 w-2 rounded-full bg-[#2F7D4F]" aria-hidden />
            {t.kicker}
          </span>
          <h1 className="mt-4 max-w-[900px] font-ibm-plex text-[38px] font-light leading-[1.08] tracking-[-0.03em] text-ink md:text-[56px]">{t.h1}</h1>
          <p className="mt-3 text-[16px] text-ink-soft md:text-[17px]">{t.lede}</p>
        </section>
        <section className="mx-auto max-w-[1120px]">
          <PublishedChart
            initial={chart}
            labels={{
              published: t.published,
              today: t.today,
              unavailable: t.unavailable,
              sample: t.sample,
              locale,
              todaySoFar: t.todaySoFar,
              lastDays: t.lastDays,
              vsPrevious: t.vsPrevious,
              perDay: t.perDay,
              networks: t.networks,
              leads: t.leads,
              chartTitle: t.chartTitle,
              showAll: t.showAll,
              hint: t.hint,
              rangeDays: t.rangeDays,
            }}
          />
        </section>
        <section className="mx-auto flex max-w-[1120px] flex-col items-center gap-5 py-20 text-center md:py-24">
          <h2 className="font-ibm-plex text-[30px] font-light tracking-[-0.02em] text-ink md:text-[40px]">{t.cta}</h2>
          <Link
            href="/login"
            className="inline-flex items-center gap-2 rounded-[4px] border-[1.5px] border-ink bg-flame px-[22px] py-[13px] text-[15px] font-semibold text-white shadow-[0_3px_0_0_#1A1A1A] hover:translate-y-[1px] hover:shadow-[0_2px_0_0_#1A1A1A]"
          >
            {t.start}
            <ArrowRight className="h-4 w-4" />
          </Link>
        </section>
      </main>
      <LandingFooter />
    </div>
  )
}
