'use client'

import { useCallback } from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { billingHref, type UpgradeReason } from '@/lib/billing/billing-link'
import type { PaidPlan } from '@/lib/billing/entitlements'

/**
 * `billingHref` for the workspace the user is in: an in-app upgrade prompt
 * lands straight on that workspace's Settings · Plan & billing, without the
 * `/billing` hop. Outside a workspace it is `/billing`, which redirects.
 */
export function useBillingHref(): (opts?: { plan?: PaidPlan | null; reason?: UpgradeReason | null }) => string {
  const { currentWorkspace } = useWorkspace()
  const workspaceId = currentWorkspace?.id ?? null
  return useCallback((opts = {}) => billingHref({ ...opts, workspaceId }), [workspaceId])
}
