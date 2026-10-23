import { getPostHogServerClient } from '@/lib/posthog-server-client';

/** The team rollout's PostHog flag. Mirrors `TEAM_MEMBERS_FLAG` in `use-team-members-enabled.ts`. */
export const TEAM_MEMBERS_FLAG = 'team-members';

/**
 * Whether `userId` may send invites. Off when PostHog cannot answer: an invite
 * is an email to a stranger, so an unknown flag is not permission to send one.
 * Joining through an invite already sent, removing and leaving are never gated.
 */
export async function teamMembersEnabled(userId: string): Promise<boolean> {
  // Any local `next dev` (emulators or the dev project): on, so the feature can
  // be worked on without targeting a flag. A deployed build is always
  // `production`, so this never applies there.
  if (process.env.NODE_ENV === 'development') return true;
  const posthog = getPostHogServerClient();
  if (!posthog) return false;
  try {
    return (await posthog.isFeatureEnabled(TEAM_MEMBERS_FLAG, userId)) === true;
  } catch {
    // error-reporting: log-only — a flag read that fails reads as off
    return false;
  }
}
