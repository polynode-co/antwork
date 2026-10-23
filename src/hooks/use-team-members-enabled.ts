'use client'

import { useEffect, useState } from 'react'
import posthog from 'posthog-js'

/**
 * The PostHog flag the team rollout runs behind: inviting people is offered
 * only where it is on. The server checks the same flag before sending an
 * invite (`TEAM_MEMBERS_FLAG` in `src/lib/workspaces/team-flag.ts`).
 */
export const TEAM_MEMBERS_FLAG = 'team-members'

// `npm run dev:emu` only, as in `team-flag.ts`: a local stack whose fake users
// no flag targets.
const LOCAL_EMULATORS =
  process.env.NEXT_PUBLIC_FIREBASE_EMULATORS === '1' && process.env.NODE_ENV !== 'production'

export function useTeamMembersEnabled(): boolean {
  const [enabled, setEnabled] = useState(LOCAL_EMULATORS)
  useEffect(() => {
    if (LOCAL_EMULATORS) return
    // Flags arrive after init; `onFeatureFlags` fires once they have, and again
    // on a reload of them. It hands back its own unsubscribe.
    return posthog.onFeatureFlags(() => setEnabled(posthog.isFeatureEnabled(TEAM_MEMBERS_FLAG) === true))
  }, [])
  return enabled
}
