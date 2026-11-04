import { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { Link } from '@/i18n/routing'
import { ArrowRight } from 'lucide-react'
import { generatePageMetadata } from '@/lib/seo'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { LiveTicker } from '@/components/landing/v5/live-ticker'
import { PublishedChart } from '@/components/live/published-chart'
import { getAgentTicker } from '@/lib/live/agent-ticker'
import { getPublishedByDay } from '@/lib/live/published-by-day'

// The chart's own cache is 5 minutes; the page follows it.
export const revalidate = 300

/**
 * `/live` (antwork.pen "Page - /live"): how many posts AI agents published
 * through Antwork, per day and network. Data only: counts, never content,
 * accounts or places. The live bar on top is the landing's.
 */

const L = {
  en: {
    metaTitle: 'Live: posts AI agents publish through Antwork, by day and network | Antwork',
    metaDescription:
      'How many posts AI agents like Claude, ChatGPT and Claude Code published through Antwork each day, by social network. Counts only, updated live.',
    kicker: 'Live on Antwork',
    h1: 'Published by AI agents',
    lede: 'Every post sent through Antwork, by network. Updated live.',
    published: 'published',
    today: 'Today',
    unavailable: 'Live figures are not available right now.',
    sample: 'sample data',
    cta: 'Add your posts to tomorrow’s bar',
    start: 'Start free',
    tickerLive: 'Live on Antwork',
    tickerSample: 'Sample data',
    now: 'now',
    drafted: 'drafted',
    scheduled: 'scheduled',
    publishedAction: 'published',
  },
  es: {
    metaTitle: 'En directo: posts que los agentes de IA publican con Antwork, por día y red | Antwork',
    metaDescription:
      'Cuántos posts publicaron cada día con Antwork agentes de IA como Claude, ChatGPT y Claude Code, por red social. Solo cifras, en directo.',
    kicker: 'En directo en Antwork',
    h1: 'Publicado por agentes de IA',
    lede: 'Cada post enviado con Antwork, por red. En directo.',
    published: 'publicados',
    today: 'Hoy',
    unavailable: 'Las cifras en directo no están disponibles ahora mismo.',
    sample: 'datos de ejemplo',
    cta: 'Suma tus posts a la barra de mañana',
    start: 'Empieza gratis',
    tickerLive: 'En directo en Antwork',
    tickerSample: 'Datos de ejemplo',
    now: 'ahora',
    drafted: 'borrador',
    scheduled: 'programado',
    publishedAction: 'publicado',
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
  // Neither throws: null hides the bar, and the chart says it is unavailable.
  const [ticker, chart] = await Promise.all([getAgentTicker(), getPublishedByDay(30)])

  return (
    <div className="min-h-screen bg-[#FFFEF9] text-ink">
      <LiveTicker
        initial={ticker}
        labels={{
          live: t.tickerLive,
          sample: t.tickerSample,
          now: t.now,
          actions: { drafted: t.drafted, scheduled: t.scheduled, published: t.publishedAction },
        }}
      />
      <LandingHeader />
      <main className="px-[18px] md:px-10 lg:px-[160px]">
        <section className="mx-auto max-w-[1120px] pt-14 pb-8 md:pt-[72px]">
          <span className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-flame">[{t.kicker}]</span>
          <h1 className="mt-3.5 font-ibm-plex text-[40px] font-light leading-[1.05] tracking-[-0.03em] text-ink md:text-[60px]">{t.h1}</h1>
          <p className="mt-3 text-[16px] text-ink-soft md:text-[17px]">{t.lede}</p>
        </section>
        <section className="mx-auto max-w-[1120px]">
          <PublishedChart
            initial={chart}
            labels={{ published: t.published, today: t.today, unavailable: t.unavailable, sample: t.sample, locale }}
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
