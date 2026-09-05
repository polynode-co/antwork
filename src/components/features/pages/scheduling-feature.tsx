'use client'

// Scheduling feature page.
//
// Spine: show the calendar, then explain it. The thing being sold is a queue
// you can see, so the hero leads with the live CalendarDemo rather than a
// paragraph about calendars — the same component the landing uses, so the
// page is recognisably part of the site without being a clone of it.
//
// No use-cases block here on purpose: "who schedules posts" is every reader,
// and the answer was three restatements of the same feature.

import React from 'react'
import { Calendar } from 'lucide-react'
import { useRouter } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context-lite'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { CalendarDemo } from '@/components/landing/ai-native/calendar-demo'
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

export interface SchedulingFeatureProps {
  locale: string
  hero: { title: string; subtitle: string; cta: string }
  howItWorks: { title: string; steps: Array<{ title: string; description: string }> }
  highlights: { title: string; subtitle?: string; items: Array<{ icon?: MarketingIconName; title: string; description: string }> }
  faq: { title: string; items: Array<{ question: string; answer: string }> }
  related: { title: string; features: Array<{ slug: string; title: string; description: string }> }
  cta: { title: string; description: string; button: string }
}

export function SchedulingFeature(p: SchedulingFeatureProps) {
  const router = useRouter()
  const { user } = useAuth()
  const go = () => router.push(user ? '/home' : '/login')
  const locale = p.locale

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen flex flex-col">
      <LandingHeader />
      <main className="flex-1">
        <PageHero
          icon={Calendar}
          eyebrow="Scheduling"
          title={p.hero.title}
          subtitle={p.hero.subtitle}
          cta={p.hero.cta}
          onCta={go}
          locale={locale}
          lead={<CalendarDemo />}
        />

        <Section tinted>
          <div className="flex flex-col gap-10">
            <SectionHeading title={p.howItWorks.title} />
            <StepList steps={p.howItWorks.steps} locale={locale} />
          </div>
        </Section>

        <Section>
          <div className="flex flex-col gap-10">
            <SectionHeading title={p.highlights.title} subtitle={p.highlights.subtitle} />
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
          <PageCta
            title={p.cta.title}
            description={p.cta.description}
            button={p.cta.button}
            onClick={go}
          />
        </Section>
      </main>
      <LandingFooter />
    </div>
  )
}
