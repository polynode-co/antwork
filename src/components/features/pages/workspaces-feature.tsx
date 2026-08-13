'use client'

import React from 'react'
import { FolderOpen } from 'lucide-react'
import { useRouter } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context-lite'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { WorkspaceSwitchDemo } from '@/components/features/feature-demos'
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

export interface WorkspacesFeatureProps {
  isEs: boolean
  hero: { title: string; subtitle: string; cta: string }
  howItWorks: { title: string; steps: Array<{ title: string; description: string }> }
  highlights: { title: string; items: Array<{ title: string; description: string }> }
  faq: { title: string; items: Array<{ question: string; answer: string }> }
  related: { title: string; features: Array<{ slug: string; title: string; description: string }> }
  cta: { title: string; description: string; button: string }
}

export function WorkspacesFeature(p: WorkspacesFeatureProps) {
  const router = useRouter()
  const { user } = useAuth()
  const go = () => router.push(user ? '/home' : '/login')
  const isEs = p.isEs

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen flex flex-col">
      <LandingHeader />
      <main className="flex-1">
        <FeatureHero
          icon={FolderOpen}
          eyebrow={isEs ? 'Espacios' : 'Workspaces'}
          title={p.hero.title}
          subtitle={p.hero.subtitle}
          cta={p.hero.cta}
          onCta={go}
          lead={
            <WorkspaceSwitchDemo
              label={isEs ? 'Tus espacios' : 'Your workspaces'}
              workspaces={[
                { name: 'Antwork', accounts: isEs ? '3 cuentas' : '3 accounts' },
                { name: 'Helio Climate', accounts: isEs ? '2 cuentas' : '2 accounts' },
                { name: 'Example Brand', accounts: isEs ? '1 cuenta' : '1 account' },
              ]}
              note={isEs
                ? 'Cada espacio tiene sus cuentas, su voz y su calendario. Cambia desde la cabecera de cualquier panel.'
                : 'Each workspace has its own accounts, voice and calendar. Switch from the header of any panel.'}
            />
          }
        />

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
