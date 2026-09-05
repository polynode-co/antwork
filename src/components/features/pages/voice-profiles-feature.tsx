'use client'

import React from 'react'
import { Fingerprint } from 'lucide-react'
import { useRouter } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context-lite'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { VoiceCompareDemo } from '@/components/features/feature-demos';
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

export interface VoiceProfilesFeatureProps {
  locale: string
  hero: { title: string; subtitle: string; cta: string }
  howItWorks: { title: string; steps: Array<{ title: string; description: string }> }
  highlights: { title: string; subtitle?: string; items: Array<{ icon?: MarketingIconName; title: string; description: string }> }
  useCases: { title: string; subtitle?: string; cases: Array<{ icon?: MarketingIconName; title: string; description: string }> }
  faq: { title: string; items: Array<{ question: string; answer: string }> }
  related: { title: string; features: Array<{ slug: string; title: string; description: string }> }
  cta: { title: string; description: string; button: string }
}

export function VoiceProfilesFeature(p: VoiceProfilesFeatureProps) {
  const router = useRouter()
  const { user } = useAuth()
  const go = () => router.push(user ? '/home' : '/login')
  const locale = p.locale

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen flex flex-col">
      <LandingHeader />
      <main className="flex-1">
        <PageHero
          icon={Fingerprint}
          eyebrow="Voice profiles"
          title={p.hero.title}
          subtitle={p.hero.subtitle}
          cta={p.hero.cta}
          onCta={go}
          locale={locale}
          lead={
            <VoiceCompareDemo
              genericLabel="Generic AI"
              genericText="Excited to share that we've just launched our latest feature! 🚀 This is a game-changer for productivity. Check it out and let us know what you think! #innovation #startup"
              yoursLabel="Your voice"
              yoursText="Spent the week on scheduling. The hard part was never the posting. It was remembering which account I'd already used that idea on."
              traits={['first person', 'short lines', 'no hashtags', 'no emoji']}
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
            <SectionHeading title={p.highlights.title} subtitle={p.highlights.subtitle} />
            <CardGrid items={p.highlights.items} columns="sm:grid-cols-2" />
          </div>
        </Section>

        <Section tinted>
          <div className="flex flex-col gap-10">
            <SectionHeading title={p.useCases.title} subtitle={p.useCases.subtitle} />
            <CardGrid items={p.useCases.cases} columns="sm:grid-cols-2 lg:grid-cols-3" />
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
