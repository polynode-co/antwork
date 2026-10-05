'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { RelatedLinks } from '@/components/marketing/page-sections'
import {
  SOLUTION_FEATURES,
  solutionSiblings,
  type FeatureSlug,
  type SolutionSlug,
} from '@/lib/solution-links'

/** `content-creators` -> `contentCreators`, the message-key spelling. */
const keyOf = (slug: string) => slug.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())

/**
 * "Explore related solutions" + "Relevant features", shared by every solution
 * page (#590). Both lists come from `solution-links.ts`, so adding a solution or
 * re-pointing a feature is a data change, not three hand-edited "Read next"
 * blocks that each forgot a sibling.
 */
export function SolutionCrossLinks({ current, locale }: { current: SolutionSlug; locale: string }) {
  const t = useTranslations('solutionLinks')

  const siblings = solutionSiblings(current).map((slug) => ({
    href: `/solutions/${slug}`,
    title: t(`solutions.${keyOf(slug)}.title`),
    description: t(`solutions.${keyOf(slug)}.description`),
  }))
  const features = SOLUTION_FEATURES[current].map((slug: FeatureSlug) => ({
    href: `/features/${slug}`,
    title: t(`features.${keyOf(slug)}.title`),
    description: t(`features.${keyOf(slug)}.description`),
  }))

  return (
    <div className="flex flex-col gap-16 md:gap-20">
      <RelatedLinks title={t('featuresTitle')} items={features} locale={locale} />
      <RelatedLinks title={t('siblingsTitle')} items={siblings} locale={locale} />
    </div>
  )
}
