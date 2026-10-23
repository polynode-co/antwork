import { getPostHogServerClient } from '@/lib/posthog-server-client';

/** The team rollout's PostHog flag. Mirrors `TEAM_MEMBERS_FLAG` in `use-team-members-enabled.ts`. */
export const TEAM_MEMBERS_FLAG = 'team-members';

/**
 * Whether `userId` may send invites. Off when PostHog cannot answer: an invite
 * is an email to a stranger, so an unknown flag is not permission to send one.
 * Joining through an invite already sent, removing and leaving are never gated.
 */
export async function teamMembersEnabled(userId: string): Promise<boolean> {
  // `npm run dev:emu`: a local stack with fake users, where the flag has no one
  // to target. Never set on a deployed build (see `scripts/lib/emulators.js`).
  if (process.env.NEXT_PUBLIC_FIREBASE_EMULATORS === '1' && process.env.NODE_ENV !== 'production') return true;
  const posthog = getPostHogServerClient();
  if (!posthog) return false;
  try {
    return (await posthog.isFeatureEnabled(TEAM_MEMBERS_FLAG, userId)) === true;
  } catch {
    // error-reporting: log-only — a flag read that fails reads as off
    return false;
  }
}
