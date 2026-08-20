'use client'

// Content creators solution page.
//
// Spine: this is the only audience where the brand is a person, so the whole
// page is built around one objection — "AI will make me sound like everyone
// else". The fan-out demo answers the volume question in the hero, and then the
// voice comparison answers the fidelity question immediately after, before any
// feature is mentioned. Getting that order wrong loses this reader.
//
// No steps-then-features stack here: a creator already knows what posting is.

import React from 'react'
import { PenTool } from 'lucide-react'
import { useRouter } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context-lite'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { VoiceCompareDemo } from '@/components/features/feature-demos'
import { RepurposeFanDemo } from '@/components/solutions/solution-demos'
import {
  PageHero,
  Section,
  SectionHeading,
  StepList,
  CardGrid,
  Faq,
  RelatedLinks,
  PageCta,
} from '@/components/marketing/page-sections'

export interface ContentCreatorsSolutionProps {
  locale: string
  eyebrow: string
  hero: { title: string; subtitle: string; cta: string }
  fan: {
    label: string
    sourceLabel: string
    sourceTitle: string
    outputs: Array<{
      platform: 'linkedin' | 'instagram' | 'x' | 'tiktok' | 'youtube'
      shape: string
    }>
    note: string
  }
  voice: {
    title: string
    subtitle?: string
    genericLabel: string
    genericText: string
    yoursLabel: string
    yoursText: string
    traits: string[]
  }
  repurpose: {
    title: string
    subtitle?: string
    steps: Array<{ title: string; description: string }>
  }
  reclaim: { title: string; subtitle?: string; items: Array<{ title: string; description: string }> }
  faq: { title: string; items: Array<{ question: string; answer: string }> }
  related: { title: string; items: Array<{ href: string; title: string; description: string }> }
  cta: { title: string; description: string; button: string }
}

export function ContentCreatorsSolution(p: ContentCreatorsSolutionProps) {
  const router = useRouter()
  const { user } = useAuth()
  const go = () => router.push(user ? '/home' : '/login')
  const locale = p.locale

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen flex flex-col">
      <LandingHeader />
      <main className="flex-1">
        <PageHero
          icon={PenTool}
          eyebrow={p.eyebrow}
          title={p.hero.title}
          subtitle={p.hero.subtitle}
          cta={p.hero.cta}
          onCta={go}
          locale={locale}
          lead={
            <RepurposeFanDemo
              label={p.fan.label}
              sourceLabel={p.fan.sourceLabel}
              sourceTitle={p.fan.sourceTitle}
              outputs={p.fan.outputs}
              note={p.fan.note}
            />
          }
        />

        {/* The objection, answered before anything is sold. */}
        <Section tinted>
          <div className="max-w-5xl mx-auto flex flex-col gap-10">
            <SectionHeading title={p.voice.title} subtitle={p.voice.subtitle} />
            <VoiceCompareDemo
              genericLabel={p.voice.genericLabel}
              genericText={p.voice.genericText}
              yoursLabel={p.voice.yoursLabel}
              yoursText={p.voice.yoursText}
              traits={p.voice.traits}
            />
          </div>
        </Section>

        <Section>
          <div className="max-w-5xl mx-auto flex flex-col gap-10">
            <SectionHeading title={p.repurpose.title} subtitle={p.repurpose.subtitle} />
            <StepList steps={p.repurpose.steps} locale={locale} />
          </div>
        </Section>

        <Section tinted>
          <div className="max-w-5xl mx-auto flex flex-col gap-10">
            <SectionHeading title={p.reclaim.title} subtitle={p.reclaim.subtitle} />
            <CardGrid items={p.reclaim.items} columns="sm:grid-cols-2" />
          </div>
        </Section>

        <Section>
          <Faq title={p.faq.title} items={p.faq.items} />
        </Section>

        <Section tinted>
          <RelatedLinks title={p.related.title} items={p.related.items} locale={locale} />
        </Section>

        <Section>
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
