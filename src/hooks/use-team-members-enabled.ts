'use client'

import { useEffect, useState } from 'react'
import posthog from 'posthog-js'

/**
 * The PostHog flag the team rollout runs behind: inviting people is offered
 * only where it is on. The server checks the same flag before sending an
 * invite (`TEAM_MEMBERS_FLAG` in `src/lib/workspaces/team-flag.ts`).
 */
export const TEAM_MEMBERS_FLAG = 'team-members'

// Any local `next dev`, as in `team-flag.ts`. Deployed builds are `production`.
const LOCAL_DEV = process.env.NODE_ENV === 'development'

export function useTeamMembersEnabled(): boolean {
  const [enabled, setEnabled] = useState(LOCAL_DEV)
  useEffect(() => {
    if (LOCAL_DEV) return
    // Flags arrive after init; `onFeatureFlags` fires once they have, and again
    // on a reload of them. It hands back its own unsubscribe.
    return posthog.onFeatureFlags(() => setEnabled(posthog.isFeatureEnabled(TEAM_MEMBERS_FLAG) === true))
  }, [])
  return enabled
}
