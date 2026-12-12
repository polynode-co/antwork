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
   * Claimed by the server when it records the signup (`captureSignUpOnce`,
   * and `claim_signup_event` in agent-service). Absent on a profile with an
   * email means the signup was never recorded; the browser retries on that
   * for the rest of the first session.
   */
  signupEventCapturedAt?: Date;

  /**
   * Where the account came from, written once by the server with the signup
   * claim (`buildAcquisition` in `lib/acquisition.ts`, `ai_client_acquisition`
   * in agent-service). Server-only: firestore.rules refuses it from a client.
   */
  acquisition?: {
    source: string;
    medium: string;
    campaign?: string;
    content?: string;
    referrer_domain?: string;
    landing_path?: string;
    ref?: string;
    locale: string;
    captured_at: Date;
    last_touch?: Omit<NonNullable<UserProfile['acquisition']>, 'locale' | 'captured_at' | 'last_touch'>;
  };

  /**
   * Historical. Nothing writes this any more.
   *
   * It used to do two jobs for `/api/user/send-welcome-email`: make the route
   * idempotent, and record an outcome the browser could not observe, so that a
   * profile with an `email` and no stamp was a welcome email that got lost.
   *
   * The welcome email is now a PostHog workflow keyed on `sign_up`, so both jobs
   * moved. Idempotency is `signupEventCapturedAt`, which the route already
   * claims and which agent-service claims too. Whether an email went out is in
   * the workflow's own invocation log, which — unlike this field — also covers
   * the MCP-first accounts that never reach the route at all.
   *
   * Left declared because prd documents still carry it. Do not start writing it
   * again; read the workflow log instead.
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

  /**
   * When the source question was answered on its own, on the MCP consent
   * screen. The questionnaire then leaves that question out.
   */
  foundViaAnsweredAt?: Date;

  /**
   * Web onboarding v2: the page reached and the answers so far
   * (`FlowProgress`, `src/lib/web-onboarding.ts`), so a person who leaves
   * mid-way resumes at the same page. Written only by `api/user/onboarding`.
   */
  onboardingFlow?: unknown;

  // Metadata
  createdAt?: Date;
  updatedAt?: Date;
}

// Type for creating/updating user profiles (without required Firebase fields)
export type UserProfileUpdate = Omit<UserProfile, 'uid' | 'email' | 'createdAt' | 'updatedAt'>;
