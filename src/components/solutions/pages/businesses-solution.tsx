'use client'

// Businesses solution page.
//
// Spine: name the problem before selling anything. This reader is not shopping
// for a social tool, they are a person for whom social is the tenth job of ten,
// so the page leads with ProblemPromise — the one block worth keeping from the
// old SolutionPageTemplate — and only then shows the week it saves them.
//
// Startups fold in here. "Launch day" and "we're hiring" are situations this
// same reader has, not a different reader, so they are a use-case block rather
// than a separate page that restated these paragraphs in a younger voice.

import React from 'react'
import { Briefcase } from 'lucide-react'
import { useRouter } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context-lite'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { WeekInOneSittingDemo } from '@/components/solutions/solution-demos'
import {
  PageHero,
  Section,
  SectionHeading,
  StepList,
  CardGrid,
  ProblemPromise,
  Faq,
  RelatedLinks,
  PageCta,
} from '@/components/marketing/page-sections'

export interface BusinessesSolutionProps {
  locale: string
  eyebrow: string
  hero: { title: string; subtitle: string; cta: string }
  week: {
    label: string
    prompt: string
    days: Array<{ day: string; post: string; platform: 'linkedin' | 'instagram' | 'x' }>
    note: string
  }
  stuck: {
    title: string
    subtitle?: string
    problemLabel: string
    promiseLabel: string
    items: Array<{ problem: string; promise: string }>
  }
  howItWorks: { title: string; subtitle?: string; steps: Array<{ title: string; description: string }> }
  moments: { title: string; subtitle?: string; items: Array<{ title: string; description: string }> }
  safety: { title: string; subtitle?: string; items: Array<{ title: string; description: string }> }
  faq: { title: string; items: Array<{ question: string; answer: string }> }
  related: { title: string; items: Array<{ href: string; title: string; description: string }> }
  cta: { title: string; description: string; button: string }
}

export function BusinessesSolution(p: BusinessesSolutionProps) {
  const router = useRouter()
  const { user } = useAuth()
  const go = () => router.push(user ? '/home' : '/login')
  const locale = p.locale

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen flex flex-col">
      <LandingHeader />
      <main className="flex-1">
        <PageHero
          icon={Briefcase}
          eyebrow={p.eyebrow}
          title={p.hero.title}
          subtitle={p.hero.subtitle}
          cta={p.hero.cta}
          onCta={go}
          locale={locale}
          lead={
            <WeekInOneSittingDemo
              label={p.week.label}
              prompt={p.week.prompt}
              days={p.week.days}
              note={p.week.note}
            />
          }
        />

        <Section tinted>
          <div className="max-w-5xl mx-auto flex flex-col gap-10">
            <SectionHeading title={p.stuck.title} subtitle={p.stuck.subtitle} />
            <ProblemPromise
              items={p.stuck.items}
              problemLabel={p.stuck.problemLabel}
              promiseLabel={p.stuck.promiseLabel}
            />
          </div>
        </Section>

        <Section>
          <div className="max-w-5xl mx-auto flex flex-col gap-10">
            <SectionHeading title={p.howItWorks.title} subtitle={p.howItWorks.subtitle} />
            <StepList steps={p.howItWorks.steps} locale={locale} />
          </div>
        </Section>

        <Section tinted>
          <div className="max-w-5xl mx-auto flex flex-col gap-10">
            <SectionHeading title={p.moments.title} subtitle={p.moments.subtitle} />
            <CardGrid items={p.moments.items} />
          </div>
        </Section>

        <Section>
          <div className="max-w-5xl mx-auto flex flex-col gap-10">
            <SectionHeading title={p.safety.title} subtitle={p.safety.subtitle} />
            <CardGrid items={p.safety.items} columns="sm:grid-cols-2" />
          </div>
        </Section>

        <Section tinted>
          <Faq title={p.faq.title} items={p.faq.items} />
        </Section>

        <Section>
          <RelatedLinks title={p.related.title} items={p.related.items} locale={locale} />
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
