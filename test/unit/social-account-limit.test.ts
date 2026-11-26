/**
 * The account-limit rule, behaviourally.
 *
 * `social-connect-error-surface.test.ts` asserts every route *calls* this
 * helper. This one asserts the helper decides correctly, because consolidating
 * four implementations into one is only safe if the survivor behaves like the
 * strictest of them — and it did not, before this: the copies in
 * facebook/callback, facebook/select, linkedin/select and youtube/select read
 * `userData?.plan || 'pro'`, so a missing user doc or an unset plan granted
 * UNLIMITED accounts. They also were the only batch-aware ones.
 */

interface FakeAccount {
  id: string;
  ownerId: string;
  isActive: boolean;
  /** Absent models a document that predates the field. */
  billingState?: 'billable' | 'released';
}

let userDoc: Record<string, unknown> | undefined;
let accounts: FakeAccount[];
let capturedEvents: Array<{ event: string; properties: Record<string, unknown> }>;

function makeQuery() {
  const filters: Array<[string, string, unknown]> = [];
  const query = {
    where(field: string, op: string, value: unknown) {
      filters.push([field, op, value]);
      return query;
    },
    async get() {
      const rows = accounts.filter((row) =>
        filters.every(([field, op, value]) =>
          op === '==' ? (row as unknown as Record<string, unknown>)[field] === value : true
        )
      );
      return {
        size: rows.length,
        docs: rows.map((r) => ({ id: r.id, data: () => r })),
      };
    },
  };
  return query;
}

jest.mock('firebase-admin/firestore', () => ({ Timestamp: { now: jest.fn() } }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({
    collection: (name: string) => {
      if (name === 'users') {
        // `exists`, as a real snapshot has it: the billing model dates a
        // document that does not exist yet as born now (#3097).
        return { doc: () => ({ get: async () => ({ exists: userDoc !== undefined, data: () => userDoc }) }) };
      }
      return {
        where: (field: string, op: string, value: unknown) =>
          makeQuery().where(field, op, value),
      };
    },
  })),
}));

jest.mock('@/lib/server-error-reporting', () => ({
  reportServerError: jest.fn(async () => {}),
}));

jest.mock('@/lib/server-analytics', () => ({
  captureServer: jest.fn(
    async (_id: string, event: string, properties: Record<string, unknown>) => {
      capturedEvents.push({ event, properties });
    }
  ),
}));

import {
  accountRoomBeforeRefusal,
  checkSocialAccountLimit,
  AccountPaymentRequiredError,
  OwnerMustApproveError,
  SocialAccountLimitReachedError,
  ONBOARDING_ACCOUNT_LIMIT,
} from '@/lib/quota-helpers';

const OWNER = 'user-1';

/** Migrated, healthy accounts — the ordinary case. */
function seed(count: number) {
  accounts = Array.from({ length: count }, (_, i) => ({
    id: `acc-${i}`,
    ownerId: OWNER,
    isActive: true,
    billingState: 'billable' as const,
  }));
}

function add(account: Partial<FakeAccount> & { id: string }) {
  accounts.push({ ownerId: OWNER, isActive: true, ...account });
}

beforeEach(() => {
  accounts = [];
  capturedEvents = [];
  userDoc = { plan: 'free', subscriptionStatus: 'active' };
});

async function refusal(adding?: number): Promise<SocialAccountLimitReachedError> {
  try {
    await checkSocialAccountLimit(OWNER, adding);
  } catch (error) {
    return error as SocialAccountLimitReachedError;
  }
  throw new Error('expected a refusal, got none');
}

describe('checkSocialAccountLimit', () => {
  describe('a subscribed free user, allowance 2', () => {
    it('allows the 1st and 2nd', async () => {
      seed(0);
      await expect(checkSocialAccountLimit(OWNER)).resolves.toBeUndefined();
      seed(1);
      await expect(checkSocialAccountLimit(OWNER)).resolves.toBeUndefined();
    });

    it('refuses the 3rd', async () => {
      seed(2);
      const error = await refusal();
      expect(error).toBeInstanceOf(SocialAccountLimitReachedError);
      expect(error.used).toBe(2);
      expect(error.limit).toBe(2);
      expect(error.available).toBe(0);
    });

    it('records the refusal for the funnel', async () => {
      seed(2);
      await refusal();
      const quota = capturedEvents.find((e) => e.properties.quota === 'social_accounts');
      expect(quota).toBeDefined();
      expect(quota!.properties).toMatchObject({ used: 2, limit: 2, plan: 'free' });
    });
  });

  describe('batch (the behaviour only the inline copies had)', () => {
    it('refuses a batch that would cross the line even when there is room for one', async () => {
      seed(1); // one slot left
      await expect(checkSocialAccountLimit(OWNER, 1)).resolves.toBeUndefined();
      const error = await refusal(2);
      expect(error.used).toBe(1);
      expect(error.available).toBe(1);
      // The message has to say how many actually fit, or the user retries blind.
      expect(error.message).toContain('1 more');
    });

    it('allows a batch that exactly fills the allowance', async () => {
      seed(0);
      await expect(checkSocialAccountLimit(OWNER, 2)).resolves.toBeUndefined();
    });
  });

  describe('fails closed, where the copies failed open', () => {
    it('treats an unset plan as free, not pro', async () => {
      // This is the actual regression the copies carried: `userData?.plan ||
      // 'pro'` turned a missing plan field into unlimited. `getEffectivePlan`
      // routes through `normalizePlan`, which fails closed to `free`.
      userDoc = { subscriptionStatus: 'active' };
      seed(2);
      await expect(refusal()).resolves.toBeInstanceOf(SocialAccountLimitReachedError);
    });

    it('treats an unknown legacy plan string as free', async () => {
      userDoc = { plan: 'wildly-unknown-tier', subscriptionStatus: 'active' };
      seed(2);
      await expect(refusal()).resolves.toBeInstanceOf(SocialAccountLimitReachedError);
    });

    it('does not grant pro to a lapsed subscriber', async () => {
      userDoc = { plan: 'pro', subscriptionStatus: 'canceled' };
      seed(10);
      // Not unlimited: `resolveEntitledPlan` drops them off `pro`.
      await expect(refusal()).resolves.toBeInstanceOf(SocialAccountLimitReachedError);
    });
  });

  describe('KNOWN ODDITY: no subscription is looser than a free subscription', () => {
    // Pinned as-is because this PR consolidates without changing behaviour, and
    // because it is genuinely surprising: `hasCompletedOnboarding` is only
    // `subscriptionStatus in ('active','trialing')`, so ANY user without one —
    // including a cancelled ex-subscriber — gets the setup allowance of 5,
    // while an active free user gets 2.
    //
    // Every user since April 2026 is created `active`/`free`, so this affects
    // the legacy docs with no subscription and anyone who cancels. The
    // pay-per-account work deletes `hasCompletedOnboarding` outright, which is
    // where this should be resolved rather than here.
    it('lets a user with no subscription hold 3 accounts', async () => {
      userDoc = { plan: 'free' };
      seed(2);
      await expect(checkSocialAccountLimit(OWNER)).resolves.toBeUndefined();
    });

    it('lets a cancelled subscriber hold 3, where an active free user is refused at 2', async () => {
      userDoc = { plan: 'pro', subscriptionStatus: 'canceled' };
      seed(2);
      await expect(checkSocialAccountLimit(OWNER)).resolves.toBeUndefined();

      userDoc = { plan: 'free', subscriptionStatus: 'active' };
      await expect(refusal()).resolves.toBeInstanceOf(SocialAccountLimitReachedError);
    });
  });

  describe('counts correctly before and after the backfill', () => {
    it('counts a legacy account that has no billingState at all', async () => {
      // Deploying the read ahead of the backfill must not silently exclude
      // every pre-existing account — that undershoots and fails OPEN.
      accounts = [];
      add({ id: 'legacy-1', isActive: true });
      add({ id: 'legacy-2', isActive: true });
      const error = await refusal();
      expect(error.used).toBe(2);
    });

    it('still counts an account whose token has died', async () => {
      // THE fix. `isActive` goes false at ~11 publisher and token modules when
      // a platform rejects a token. The slot is still the user's.
      accounts = [];
      add({ id: 'healthy', isActive: true, billingState: 'billable' });
      add({ id: 'token-dead', isActive: false, billingState: 'billable' });
      const error = await refusal();
      expect(error.used).toBe(2);
    });

    it('does not count a released account', async () => {
      accounts = [];
      add({ id: 'kept', isActive: true, billingState: 'billable' });
      add({ id: 'given-back', isActive: false, billingState: 'released' });
      await expect(checkSocialAccountLimit(OWNER)).resolves.toBeUndefined();
    });

    it('never double-counts an account that matches both legs', async () => {
      accounts = [];
      add({ id: 'both', isActive: true, billingState: 'billable' });
      add({ id: 'legacy', isActive: true });
      const error = await refusal();
      expect(error.used).toBe(2);
    });

    it('does not resurrect a released account via the isActive leg', async () => {
      // Release writes both fields, so this state should not occur — but if it
      // ever did, the released marker must win.
      accounts = [];
      add({ id: 'weird', isActive: true, billingState: 'released' });
      add({ id: 'real', isActive: true, billingState: 'billable' });
      await expect(checkSocialAccountLimit(OWNER)).resolves.toBeUndefined();
    });
  });

  describe('a usage-billed user is never unlimited, whatever their plan says', () => {
    // The migration onto per-account pricing stamps `billingModel: 'usage'` and
    // leaves `plan` alone, so a user carrying a legacy paid tier arrives here as
    // plan `pro` + model `usage`. `getPlanLimits('pro').socialAccounts` is null,
    // and reading that first returns before the payment branch — which hands
    // that user unlimited FREE accounts and bills nothing, forever.
    it('charges a migrated legacy-pro user instead of giving accounts away', async () => {
      userDoc = { plan: 'pro', subscriptionStatus: 'active', billingModel: 'usage' };
      seed(2);
      await expect(checkSocialAccountLimit(OWNER)).rejects.toBeInstanceOf(
        AccountPaymentRequiredError
      );
    });

    it('holds for the aliased legacy tiers too', async () => {
      // `solo` / `starter` / `growth` / `business` all normalise to `pro`.
      userDoc = { plan: 'solo', subscriptionStatus: 'active', billingModel: 'usage' };
      seed(12);
      await expect(checkSocialAccountLimit(OWNER)).rejects.toBeInstanceOf(
        AccountPaymentRequiredError
      );
    });

    it("refuses a member instead of charging the owner's card", async () => {
      // Members are free and the owner pays: an addition that costs money is
      // the owner's to make, so a member gets a refusal, never a purchase.
      userDoc = { plan: 'free', subscriptionStatus: 'active', billingModel: 'usage' };
      seed(2);
      const error = await checkSocialAccountLimit(OWNER, 1, 'x', 'member-1').catch((e) => e);
      expect(error).toBeInstanceOf(OwnerMustApproveError);
      expect(error.code).toBe('owner_must_approve');
      // Inside the allowance a member connects like anyone else.
      seed(1);
      await expect(checkSocialAccountLimit(OWNER, 1, 'x', 'member-1')).resolves.toBeUndefined();
      // The owner themselves is still sold the account.
      seed(2);
      await expect(checkSocialAccountLimit(OWNER, 1, 'x', OWNER)).rejects.toBeInstanceOf(AccountPaymentRequiredError);
    });

    it('still lets a migrated user have the free allowance', async () => {
      userDoc = { plan: 'pro', subscriptionStatus: 'active', billingModel: 'usage' };
      seed(1);
      await expect(checkSocialAccountLimit(OWNER)).resolves.toBeUndefined();
    });

    it('leaves a legacy pro user unlimited', async () => {
      // The other half of the rule: absent `billingModel` is legacy, and legacy
      // pro really is uncapped. Grandfathering must not become a wall.
      userDoc = { plan: 'pro', subscriptionStatus: 'active' };
      seed(50);
      await expect(checkSocialAccountLimit(OWNER, 10)).resolves.toBeUndefined();
    });
  });

  describe('unlimited and pre-subscription', () => {
    it('never refuses an entitled pro user', async () => {
      userDoc = { plan: 'pro', subscriptionStatus: 'active' };
      seed(50);
      await expect(checkSocialAccountLimit(OWNER, 10)).resolves.toBeUndefined();
    });

    it('allows more before a subscription exists, then refuses at the setup ceiling', async () => {
      userDoc = { plan: 'free' }; // no subscriptionStatus => onboarding
      seed(ONBOARDING_ACCOUNT_LIMIT - 1);
      await expect(checkSocialAccountLimit(OWNER)).resolves.toBeUndefined();
      seed(ONBOARDING_ACCOUNT_LIMIT);
      const error = await refusal();
      expect(error.limit).toBe(ONBOARDING_ACCOUNT_LIMIT);
    });

    it('records the onboarding refusal too, which it never used to', async () => {
      userDoc = { plan: 'free' };
      seed(ONBOARDING_ACCOUNT_LIMIT);
      await refusal();
      expect(
        capturedEvents.find((e) => e.properties.quota === 'social_accounts')
      ).toBeDefined();
    });
  });

  describe('Free / Pro / Business / Scale / Agency plans', () => {
    it('stops a Free user at 2 accounts, whatever the onboarding state', async () => {
      userDoc = { billingModel: 'plans' };
      seed(1);
      await expect(checkSocialAccountLimit(OWNER)).resolves.toBeUndefined();
      seed(2);
      const error = await refusal();
      expect(error).toBeInstanceOf(SocialAccountLimitReachedError);
      expect(error).not.toBeInstanceOf(AccountPaymentRequiredError);
      expect(error.limit).toBe(2);
      expect(error.message).toContain('Upgrade to Pro');
    });

    it('stops the trial and Pro at 5, pointing at Business', async () => {
      for (const extra of [
        { proTrialEndsAt: new Date(Date.now() + 86_400_000) },
        { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder' },
      ]) {
        userDoc = { billingModel: 'plans', ...extra };
        seed(4);
        await expect(checkSocialAccountLimit(OWNER)).resolves.toBeUndefined();
        seed(5);
        const error = await refusal();
        expect(error.limit).toBe(5);
        expect(error.message).toContain('Upgrade to Business');
      }
    });

    // Business sells no extras since 2026-10-28 (Iker): above 10 it is Scale.
    it('stops Business at 10, pointing at Scale', async () => {
      userDoc = {
        billingModel: 'plans',
        proSubscriptionId: 'sub_1',
        proStatus: 'active',
        proPlan: 'business',
      };
      seed(9);
      await expect(checkSocialAccountLimit(OWNER)).resolves.toBeUndefined();
      seed(10);
      const error = await refusal();
      expect(error.limit).toBe(10);
      expect(error.code).toBe('plan_account_limit');
      expect(error.message).toContain('Upgrade to Scale');
    });

    // Scale sells no extras either: above 30 it is Agency.
    it('stops Scale at 30, pointing at Agency', async () => {
      userDoc = {
        billingModel: 'plans',
        proSubscriptionId: 'sub_1',
        proStatus: 'active',
        proPlan: 'scale',
      };
      seed(29);
      await expect(checkSocialAccountLimit(OWNER)).resolves.toBeUndefined();
      seed(30);
      const error = await refusal();
      expect(error.limit).toBe(30);
      expect(error.code).toBe('plan_account_limit');
      expect(error.message).toContain('Upgrade to Agency');
      expect(error.message).toContain('up to 100');
    });

    it('has no wall on Agency: accounts above 100 are billed as extras', async () => {
      userDoc = {
        billingModel: 'plans',
        proSubscriptionId: 'sub_1',
        proStatus: 'active',
        proPlan: 'agency',
      };
      seed(104);
      await expect(checkSocialAccountLimit(OWNER)).resolves.toBeUndefined();
    });

    it('refuses with the upgrade code, so the connections page offers the plans', async () => {
      userDoc = { billingModel: 'plans' };
      seed(2);
      expect((await refusal()).code).toBe('plan_account_limit');
    });

    it('never opens the per-account checkout', async () => {
      userDoc = { billingModel: 'plans' };
      seed(2);
      await refusal();
      expect(capturedEvents.map((e) => e.event)).not.toContain('account_paywall_reached');
    });
  });
});

/**
 * The pickers' read of the same rule (#3452): `accountRoomBeforeRefusal` is
 * the room the picker states and ticks up to, so it must be exactly the batch
 * `checkSocialAccountLimit` takes before it refuses. Null only where crossing
 * the line is not a refusal.
 */
describe('accountRoomBeforeRefusal agrees with checkSocialAccountLimit', () => {
  const walls: Array<[string, Record<string, unknown> | undefined, number]> = [
    ['plans Free', { billingModel: 'plans' }, 1],
    ['plans Pro', { billingModel: 'plans', proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder' }, 3],
    ['plans trial', { billingModel: 'plans', proTrialEndsAt: new Date(Date.now() + 86_400_000) }, 2],
    ['plans Business', { billingModel: 'plans', proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business' }, 7],
    ['legacy free, subscribed', { plan: 'free', subscriptionStatus: 'active' }, 1],
    ['legacy, before a subscription', { plan: 'free' }, 2],
  ];

  it.each(walls)('%s: the room is the batch that fits, and one more is refused', async (_name, doc, used) => {
    userDoc = doc;
    seed(used);
    const room = await accountRoomBeforeRefusal(OWNER);
    expect(room).not.toBeNull();
    if (room! > 0) await expect(checkSocialAccountLimit(OWNER, room!)).resolves.toBeUndefined();
    const error = await refusal(room! + 1);
    expect(error).toBeInstanceOf(SocialAccountLimitReachedError);
    expect(error).not.toBeInstanceOf(AccountPaymentRequiredError);
    expect(error.available).toBe(room);
  });

  it('is zero at the limit, never negative', async () => {
    userDoc = { billingModel: 'plans' };
    seed(5);
    expect(await accountRoomBeforeRefusal(OWNER)).toBe(0);
  });

  it.each([
    ['plans Agency (billed extras)', { billingModel: 'plans', proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'agency' }],
    ['per-account billing (a purchase, priced by the picker)', { plan: 'free', subscriptionStatus: 'active', billingModel: 'usage' }],
    ['legacy pro (unlimited)', { plan: 'pro', subscriptionStatus: 'active' }],
  ])('%s: no wall, so null', async (_name, doc) => {
    userDoc = doc;
    seed(2);
    expect(await accountRoomBeforeRefusal(OWNER)).toBeNull();
  });

  it('records nothing: it is a read', async () => {
    userDoc = { billingModel: 'plans' };
    seed(2);
    await accountRoomBeforeRefusal(OWNER);
    expect(capturedEvents).toEqual([]);
  });
});
