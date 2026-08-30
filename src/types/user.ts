export interface UserProfile {
  // Firebase Auth fields
  uid: string;
  email: string;
  displayName: string | null;
  photoURL: string | null;
  
  // Basic profile fields
  firstName?: string;
  lastName?: string;
  company?: string;
  role?: string;
  website?: string;
  
  // Onboarding information
  industry?: string;

  // Trial information
  trialStartDate?: Date;
  trialEndDate?: Date;
  
  // Workspace tracking
  lastWorkspaceId?: string; // ID of the last workspace the user was in
  workspaceOrder?: string[]; // Ordered array of workspace IDs for sidebar rail
  
  // Language preference
  preferredLocale?: string; // User's preferred language (e.g., 'en', 'es')

  /**
   * Set when the user says they will not connect an AI.
   *
   * Antwork is AI-first, so Connections leads with "add Antwork to the AI you
   * already use" and waits for one to appear. Not everyone wants that — the web
   * app can compose, schedule and publish on its own — and without a way to say
   * so the page sits there listening forever for something that is never coming.
   *
   * Durable and per-user for the same reasons as `onboardingCompletedAt`: the
   * answer must survive a reload and a second device, and "how many accounts
   * never intend to connect an AI" is worth being able to ask later. Absence
   * means "hasn't said", not "will use one", so nothing changes for accounts
   * that predate it. Clearing the field is how the user changes their mind.
   */
  aiOptOutAt?: Date;

  /**
   * Latch so the `sign_up` analytics event fires exactly once per account.
   *
   * `isNewlyCreatedAuthUser` stays true for a user's whole first session, and
   * `onAuthStateChanged` fires repeatedly during an OAuth signup, so without a
   * durable marker one signup emits several events. Deliberately a field
   * nothing else writes: document existence is racy (SubscriptionService's
   * throttle stamp creates the doc first), and an in-memory guard would not
   * survive a reload mid-session.
   */
  signupTrackedAt?: Date;

  /**
   * Set by `/api/user/send-welcome-email` once both sends have returned.
   *
   * Two jobs. It makes the route idempotent, so a reload during the fire-and-
   * forget window cannot welcome the same account twice. And it is the only
   * place the outcome is recorded at all: the caller uses `keepalive` and
   * navigates away immediately, so the browser's promise rejects on unload
   * whether or not the route ran, and cannot be used to tell. A profile with an
   * `email` and no `welcomeEmailSentAt` is a welcome email that was lost.
   *
   * Released again if a send throws, so the stamp never claims an email that
   * did not go out.
   */
  welcomeEmailSentAt?: Date;

  /**
   * Set once the user has been through the post-signup setup sequence, either
   * by finishing it or by skipping out of it.
   *
   * A durable field rather than localStorage because the sequence must not
   * reappear on a second device, and because "did they see it" is a question
   * worth being able to answer in the funnel later. Absence means never shown,
   * so existing accounts are not sent back through it — `/home` also requires
   * the account to have nothing set up before routing there, so anyone who is
   * already running skips it on both counts.
   */
  onboardingCompletedAt?: Date;

  // Metadata
  createdAt?: Date;
  updatedAt?: Date;
}

// Type for creating/updating user profiles (without required Firebase fields)
export type UserProfileUpdate = Omit<UserProfile, 'uid' | 'email' | 'createdAt' | 'updatedAt'>;
