'use client'

import React from 'react'
import { BarChart3 } from 'lucide-react'
import { useRouter } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context-lite'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { MetricsDemo } from '@/components/features/feature-demos'
import {
  PageHero,
  Section,
  SectionHeading,
  StepList,
  CardGrid,
  Faq,
  RelatedLinks,
  PageCta,
  type MarketingIconName,
} from '@/components/marketing/page-sections'

export interface AnalyticsFeatureProps {
  locale: string
  hero: { title: string; subtitle: string; cta: string }
  howItWorks: { title: string; steps: Array<{ title: string; description: string }> }
  highlights: { title: string; items: Array<{ icon?: MarketingIconName; title: string; description: string }> }
  faq: { title: string; items: Array<{ question: string; answer: string }> }
  related: { title: string; features: Array<{ slug: string; title: string; description: string }> }
  cta: { title: string; description: string; button: string }
}

export function AnalyticsFeature(p: AnalyticsFeatureProps) {
  const router = useRouter()
  const { user } = useAuth()
  const go = () => router.push(user ? '/home' : '/login')
  const locale = p.locale
  const isEs = locale === 'es'

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen flex flex-col">
      <LandingHeader />
      <main className="flex-1">
        <PageHero
          icon={BarChart3}
          eyebrow={isEs ? 'Analíticas' : 'Analytics'}
          title={p.hero.title}
          subtitle={p.hero.subtitle}
          cta={p.hero.cta}
          onCta={go}
          locale={locale}
          lead={
            <MetricsDemo
              label={isEs ? 'Rendimiento' : 'Performance'}
              metrics={isEs
                ? [{ value: '12.4k', label: 'Impresiones' }, { value: '486', label: 'Interacciones' }, { value: '3.9%', label: 'Tasa' }, { value: '18', label: 'Posts' }]
                : [{ value: '12.4k', label: 'Impressions' }, { value: '486', label: 'Engagements' }, { value: '3.9%', label: 'Rate' }, { value: '18', label: 'Posts' }]}
              note={isEs
                ? 'Pregunta por tus números y vuelven al chat. Las métricas se refrescan desde cada plataforma cuando lo pides.'
                : 'Ask for your numbers and they come back in the chat. Metrics refresh from each platform on request.'}
            />
          }
        />

        <Section tinted>
          <div className="flex flex-col gap-10">
            <SectionHeading title={p.howItWorks.title} />
            <StepList steps={p.howItWorks.steps} locale={locale} />
          </div>
        </Section>

        <Section>
          <div className="flex flex-col gap-10">
            <SectionHeading title={p.highlights.title} />
            <CardGrid items={p.highlights.items} columns="sm:grid-cols-2" />
          </div>
        </Section>

        <Section tinted>
          <Faq title={p.faq.title} items={p.faq.items} />
        </Section>

        <Section>
          <RelatedLinks
            title={p.related.title}
            items={p.related.features.map((f) => ({ ...f, href: `/features/${f.slug}` }))}
            locale={locale}
          />
        </Section>

        <Section className="!pt-0">
          <PageCta title={p.cta.title} description={p.cta.description} button={p.cta.button} onClick={go} />
        </Section>
      </main>
      <LandingFooter />
    </div>
  )
}
