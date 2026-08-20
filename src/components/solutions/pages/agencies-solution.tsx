'use client'

// Agencies solution page.
//
// Spine: the roster first. An agency's problem is not "posting is hard", it is
// "posting is hard times eleven clients, each of whom sounds different and none
// of whom will log into another tool". So the page opens on a client list and
// spends its middle on the two things that only matter at that multiple:
// keeping voices separate, and getting sign-off without a shared login.
//
// This is also where community managers land — same job, employed differently.
// The vocabulary stays in the copy and the FAQ rather than owning a thin URL of
// its own.

import React from 'react'
import { Building2 } from 'lucide-react'
import { useRouter } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context-lite'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { MetricsDemo } from '@/components/features/feature-demos'
import { ClientRosterDemo } from '@/components/solutions/solution-demos'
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

export interface AgenciesSolutionProps {
  locale: string
  eyebrow: string
  hero: { title: string; subtitle: string; cta: string }
  roster: {
    label: string
    clients: Array<{ name: string; voice: string; status: string; pending?: boolean }>
    note: string
  }
  setup: { title: string; subtitle?: string; steps: Array<{ title: string; description: string }> }
  approval: { title: string; subtitle?: string; items: Array<{ title: string; description: string }> }
  reporting: {
    title: string
    subtitle?: string
    label: string
    metrics: Array<{ value: string; label: string }>
    note: string
  }
  faq: { title: string; items: Array<{ question: string; answer: string }> }
  related: { title: string; items: Array<{ href: string; title: string; description: string }> }
  cta: { title: string; description: string; button: string }
}

export function AgenciesSolution(p: AgenciesSolutionProps) {
  const router = useRouter()
  const { user } = useAuth()
  const go = () => router.push(user ? '/home' : '/login')
  const locale = p.locale

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen flex flex-col">
      <LandingHeader />
      <main className="flex-1">
        <PageHero
          icon={Building2}
          eyebrow={p.eyebrow}
          title={p.hero.title}
          subtitle={p.hero.subtitle}
          cta={p.hero.cta}
          onCta={go}
          locale={locale}
          lead={
            <ClientRosterDemo
              label={p.roster.label}
              clients={p.roster.clients}
              note={p.roster.note}
            />
          }
        />

        <Section tinted>
          <div className="max-w-5xl mx-auto flex flex-col gap-10">
            <SectionHeading title={p.setup.title} subtitle={p.setup.subtitle} />
            <StepList steps={p.setup.steps} locale={locale} />
          </div>
        </Section>

        <Section>
          <div className="max-w-5xl mx-auto flex flex-col gap-10">
            <SectionHeading title={p.approval.title} subtitle={p.approval.subtitle} />
            <CardGrid items={p.approval.items} columns="sm:grid-cols-2" />
          </div>
        </Section>

        <Section tinted>
          <div className="max-w-5xl mx-auto flex flex-col gap-10">
            <SectionHeading title={p.reporting.title} subtitle={p.reporting.subtitle} />
            <MetricsDemo
              label={p.reporting.label}
              metrics={p.reporting.metrics}
              note={p.reporting.note}
            />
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
