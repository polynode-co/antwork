'use client'

import { useMemo } from 'react'
import { useRouter, useParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { TourStep } from '@/contexts/tour-context'

export function useTourSteps(): TourStep[] {
  const router = useRouter()
  const params = useParams()
  const workspaceId = params.workspaceId as string
  const t = useTranslations('onboarding.tour.steps')

  return useMemo(() => [
    {
      id: 'navChat',
      target: '[data-tour="nav-chat"]',
      title: t('navChat.title'),
      description: t('navChat.description'),
      position: 'bottom' as const,
    },
    {
      id: 'navCompose',
      target: '[data-tour="nav-compose"]',
      title: t('navCompose.title'),
      description: t('navCompose.description'),
      position: 'bottom' as const,
      action: () => router.push(`/workspace/${workspaceId}/compose`),
    },
    {
      id: 'composeScheduleTab',
      target: '[data-tour="compose-schedule-tab"]',
      title: t('composeScheduleTab.title'),
      description: t('composeScheduleTab.description'),
      position: 'bottom' as const,
    },
    {
      id: 'composeAiTab',
      target: '[data-tour="compose-ai-tab"]',
      title: t('composeAiTab.title'),
      description: t('composeAiTab.description'),
      position: 'bottom' as const,
    },
    {
      id: 'composePreviewTab',
      target: '[data-tour="compose-preview-tab"]',
      title: t('composePreviewTab.title'),
      description: t('composePreviewTab.description'),
      position: 'bottom' as const,
    },
    {
      id: 'navPosts',
      target: '[data-tour="nav-posts"]',
      title: t('navPosts.title'),
      description: t('navPosts.description'),
      position: 'bottom' as const,
    },
    {
      id: 'navCalendar',
      target: '[data-tour="nav-calendar"]',
      title: t('navCalendar.title'),
      description: t('navCalendar.description'),
      position: 'bottom' as const,
    },
    {
      id: 'navAnalytics',
      target: '[data-tour="nav-analytics"]',
      title: t('navAnalytics.title'),
      description: t('navAnalytics.description'),
      position: 'bottom' as const,
    },
    {
      id: 'navSocials',
      target: '[data-tour="nav-socials"]',
      title: t('navSocials.title'),
      description: t('navSocials.description'),
      position: 'bottom' as const,
    },
  ], [t, router, workspaceId])
}
