'use client'

import React from 'react'
import { LayoutGrid } from 'lucide-react'
import { useRouter } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context-lite'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { PanelsDemo } from '@/components/features/feature-demos'
import { McpAppsShowcase } from '@/components/landing/ai-native/mcp-apps-showcase'
import {
  FeatureHero,
  Section,
  SectionHeading,
  StepList,
  CardGrid,
  Faq,
  RelatedFeatures,
  FeatureCta,
} from '@/components/features/feature-sections'

export interface McpAppsFeatureProps {
  isEs: boolean
  hero: { title: string; subtitle: string; cta: string }
  howItWorks: { title: string; steps: Array<{ title: string; description: string }> }
  highlights: { title: string; items: Array<{ title: string; description: string }> }
  faq: { title: string; items: Array<{ question: string; answer: string }> }
  related: { title: string; features: Array<{ slug: string; title: string; description: string }> }
  cta: { title: string; description: string; button: string }
}

export function McpAppsFeature(p: McpAppsFeatureProps) {
  const router = useRouter()
  const { user } = useAuth()
  const go = () => router.push(user ? '/home' : '/login')
  const isEs = p.isEs

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen flex flex-col">
      <LandingHeader />
      <main className="flex-1">
        <FeatureHero
          icon={LayoutGrid}
          eyebrow={isEs ? 'Paneles interactivos' : 'Interactive panels'}
          title={p.hero.title}
          subtitle={p.hero.subtitle}
          cta={p.hero.cta}
          onCta={go}
          lead={
            <PanelsDemo
              label={isEs ? 'Dentro de tu IA' : 'Inside your AI'}
              panels={isEs
                ? ['Calendario', 'Vista previa', 'Multimedia', 'Publicaciones', 'Cuentas']
                : ['Calendar', 'Post preview', 'Media', 'Posts table', 'Accounts']}
            />
          }
        />

        {/* Real captures — moved here from the landing, where they were a
            gallery with nowhere to click through to. */}
        <McpAppsShowcase hideHeading />

        <Section tinted>
          <div className="max-w-5xl mx-auto flex flex-col gap-10">
            <SectionHeading title={p.howItWorks.title} />
            <StepList steps={p.howItWorks.steps} />
          </div>
        </Section>

        <Section>
          <div className="max-w-5xl mx-auto flex flex-col gap-10">
            <SectionHeading title={p.highlights.title} />
            <CardGrid items={p.highlights.items} columns="sm:grid-cols-2" />
          </div>
        </Section>

        <Section tinted>
          <Faq title={p.faq.title} items={p.faq.items} />
        </Section>

        <Section>
          <RelatedFeatures title={p.related.title} features={p.related.features} />
        </Section>

        <Section className="!pt-0">
          <FeatureCta title={p.cta.title} description={p.cta.description} button={p.cta.button} onClick={go} />
        </Section>
      </main>
      <LandingFooter />
    </div>
  )
}
