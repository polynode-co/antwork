'use client'

import { Suspense } from 'react'
import { useParams, useSearchParams } from 'next/navigation'
import { SettingsPage } from '@/components/settings/settings-page'
import { parseSection } from '@/lib/settings/sections'

/**
 * Settings: the person's own settings and this workspace's, on one page
 * (`?section=profile|language|notifications|privacy|workspace|members|approvals`).
 * Replaces the account-settings and workspace-settings dialogs; every place
 * that opened them links here instead.
 */
function SettingsRoute() {
  const { workspaceId } = useParams<{ workspaceId: string }>()
  const params = useSearchParams()
  return (
    <SettingsPage
      workspaceId={workspaceId}
      section={parseSection(params.get('section'))}
      focusInvite={params.get('invite') === '1'}
    />
  )
}

export default function Page() {
  // `useSearchParams` needs a boundary to prerender.
  return (
    <Suspense fallback={null}>
      <SettingsRoute />
    </Suspense>
  )
}
