import {
  assertFails,
  assertSucceeds,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, query, where, getCountFromServer } from 'firebase/firestore';
import { createTestEnv, asUser, asAnon, asUnverifiedUser, seed } from './setup';

/**
 * Security-rules suite for firestore.rules.
 *
 * Structured around the one question that matters per collection: who is
 * allowed, and who must stay out. Every match block gets at least one allow
 * case and one deny case, because a rule that only has allow coverage will not
 * fail when it is accidentally widened.
 */

const OWNER = 'user_owner';
const MEMBER = 'user_member';
const OUTSIDER = 'user_outsider';
const WS = 'ws_1';

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await createTestEnv();
});

afterAll(async () => {
  if (env) await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await seed(env, async (db) => {
    await setDoc(doc(db, `workspaces/${WS}`), {
      ownerId: OWNER,
      members: [OWNER, MEMBER],
      name: 'Test workspace',
    });
    await setDoc(doc(db, `users/${OWNER}`), {
      uid: OWNER,
      email: 'owner@example.com',
      // Seeded as a free user on purpose. `affectedKeys()` only reports fields
      // whose value actually changes, so seeding 'active' here would make the
      // escalation tests below pass vacuously — writing the same value is a
      // no-op diff and is allowed. The attack we care about is a free user
      // flipping themselves to active.
      subscriptionStatus: 'inactive',
      stripeCustomerId: 'cus_123',
      role: 'user',
      displayName: 'Owner',
    });
    await setDoc(doc(db, 'posts/post_1'), {
      ownerId: OWNER,
      workspaceId: WS,
      status: 'draft',
      content: { text: 'hello' },
    });
    await setDoc(doc(db, 'posts/post_scheduled'), {
      ownerId: OWNER,
      workspaceId: WS,
      status: 'scheduled',
      cloudTaskName: 'projects/p/locations/l/queues/q/tasks/t',
      content: { text: 'queued' },
    });
    await setDoc(doc(db, 'posts/post_campaign'), {
      ownerId: OWNER,
      workspaceId: WS,
      campaignId: 'campaign_1',
      content: { text: 'grouped' },
    });
    await setDoc(doc(db, 'social_accounts/acct_1'), {
      ownerId: OWNER,
      workspaceId: WS,
      platform: 'linkedin',
      isActive: true,
    });
    await setDoc(doc(db, 'media/media_1'), {
      workspaceId: WS,
      ownerId: OWNER,
      url: 'https://example.com/a.png',
    });
  });
});

describe('unverified email', () => {
  // A password account made through Firebase's REST API is signed in but has
  // never proved its email. It must reach nothing, not even its own profile.
  it('cannot read even its own profile', async () => {
    await assertFails(getDoc(doc(asUnverifiedUser(env, OWNER), `users/${OWNER}`)));
  });

  it('cannot create a profile', async () => {
    await assertFails(
      setDoc(doc(asUnverifiedUser(env, OUTSIDER), `users/${OUTSIDER}`), { uid: OUTSIDER, email: 'x@example.com' })
    );
  });
});

describe('users', () => {
  it('lets a user read their own profile', async () => {
    await assertSucceeds(getDoc(doc(asUser(env, OWNER), `users/${OWNER}`)));
  });

  it('denies reading another user profile', async () => {
    await assertFails(getDoc(doc(asUser(env, OUTSIDER), `users/${OWNER}`)));
  });

  it('denies an anonymous read', async () => {
    await assertFails(getDoc(doc(asAnon(env), `users/${OWNER}`)));
  });

  it('lets a user create their own profile with a matching uid', async () => {
    await assertSucceeds(
      setDoc(doc(asUser(env, OUTSIDER), `users/${OUTSIDER}`), {
        uid: OUTSIDER,
        email: 'new@example.com',
      })
    );
  });

  it('denies creating a profile whose uid does not match the caller', async () => {
    await assertFails(
      setDoc(doc(asUser(env, OUTSIDER), `users/${OUTSIDER}`), {
        uid: OWNER,
        email: 'spoof@example.com',
      })
    );
  });

  it('denies creating a profile at another user id', async () => {
    await assertFails(
      setDoc(doc(asUser(env, OUTSIDER), 'users/somebody_else'), {
        uid: OUTSIDER,
      })
    );
  });

  it('lets a user update a non-billing field', async () => {
    await assertSucceeds(
      updateDoc(doc(asUser(env, OWNER), `users/${OWNER}`), {
        displayName: 'Renamed',
      })
    );
  });

  // The reason this guard exists: without it a client could grant itself a paid
  // plan with a single updateDoc. These three are the highest-value assertions
  // in the suite.
  it('denies a client granting itself a subscription', async () => {
    await assertFails(
      updateDoc(doc(asUser(env, OWNER), `users/${OWNER}`), {
        subscriptionStatus: 'active',
      })
    );
  });

  it('denies a client rewriting its stripeCustomerId', async () => {
    await assertFails(
      updateDoc(doc(asUser(env, OWNER), `users/${OWNER}`), {
        stripeCustomerId: 'cus_attacker',
      })
    );
  });

  it('allows a user to edit their job title, which is all `role` is', async () => {
    // The settings modal's "Role/Title" field. Nothing reads users.role as a
    // permission, so blocking it only broke saving settings.
    await assertSucceeds(
      updateDoc(doc(asUser(env, OWNER), `users/${OWNER}`), { role: 'Founder' })
    );
  });

  it('allows the settings modal to save a language change with an empty title', async () => {
    // What the modal sends: the whole form, so `role: ''` rides along.
    await assertSucceeds(
      setDoc(
        doc(asUser(env, OWNER), `users/${OWNER}`),
        { displayName: 'Owner', company: '', role: '', preferredLocale: 'es', updatedAt: new Date() },
        { merge: true }
      )
    );
  });

  // `accountAllowance: null` is the comp and `proStatus` is Pro: either one
  // written by a client is free product.
  it.each([
    ['accountAllowance', null],
    ['accountSubscriptionId', 'sub_attacker'],
    ['billingModel', 'usage'],
    ['proStatus', 'active'],
    ['proSubscriptionId', 'sub_attacker'],
    ['proTrialEndsAt', new Date('2099-01-01')],
    ['proTrialStartedAt', new Date('2099-01-01')],
    ['trialPlan', 'agency'],
    ['proPlan', 'business'],
    ['proCancelAtPeriodEnd', false],
    ['proAmountCents', 0],
    // Server-only plan fields that were missing until 2026-11-13: each is free product.
    ['compPlan', 'agency'],
    ['freeGraceEndsAt', new Date('2099-01-01')],
    ['foundingOfferEndsAt', new Date('2099-01-01')],
    ['personalOffer', { couponId: 'any', endsAt: new Date('2099-01-01') }],
    ['xLinkCredits', 1000],
    ['xPostCredits', 1000],
    ['proScheduledPlan', 'agency'],
    ['currentPeriodStart', new Date('2099-01-01')],
    // A lifetime plan (#2878): three code ids are Scale.
    ['appsumoCodes', ['a', 'b', 'c']],
    ['lifetimeSince', new Date('2020-01-01')],
    // The legacy billing model's entitlement: with an active status, a paid plan.
    ['plan', 'pro'],
    ['plan', 'free'],
  ])('denies a client writing %s on update', async (field, value) => {
    await assertFails(
      updateDoc(doc(asUser(env, OWNER), `users/${OWNER}`), { [field]: value })
    );
  });

  it.each([
    ['accountAllowance', null],
    ['proStatus', 'active'],
    ['proTrialEndsAt', new Date('2099-01-01')],
    ['trialPlan', 'agency'],
    ['billingModel', 'plans'],
    ['compPlan', 'agency'],
    ['freeGraceEndsAt', new Date('2099-01-01')],
    ['xLinkCredits', 1000],
    ['xPostCredits', 1000],
    ['appsumoCodes', ['a', 'b', 'c']],
  ])('denies creating a profile that already carries %s', async (field, value) => {
    await assertFails(
      setDoc(doc(asUser(env, OUTSIDER), `users/${OUTSIDER}`), {
        uid: OUTSIDER,
        [field]: value,
      })
    );
  });

  it.each(['pro', 'agency', 'business', ''])('denies creating a profile on plan %p', async (plan) => {
    await assertFails(
      setDoc(doc(asUser(env, OUTSIDER), `users/${OUTSIDER}`), {
        uid: OUTSIDER,
        plan,
        subscriptionStatus: 'active',
      })
    );
  });

  it('lets the signup write create a profile on the free plan', async () => {
    // What `createUserProfile` in auth-context.tsx sends for a new document.
    await assertSucceeds(
      setDoc(doc(asUser(env, OUTSIDER), `users/${OUTSIDER}`), {
        uid: OUTSIDER,
        email: 'new@example.com',
        plan: 'free',
        subscriptionStatus: 'active',
      })
    );
  });

  it('still accepts the old bundle creating a profile with billingModel usage', async () => {
    // Tabs open from before the plans work send this on create. The server
    // ignores it for anyone born after the plans launch.
    await assertSucceeds(
      setDoc(doc(asUser(env, OUTSIDER), `users/${OUTSIDER}`), {
        uid: OUTSIDER,
        plan: 'free',
        subscriptionStatus: 'active',
        billingModel: 'usage',
      })
    );
  });

  it('denies smuggling a billing field alongside a legitimate one', async () => {
    await assertFails(
      updateDoc(doc(asUser(env, OWNER), `users/${OWNER}`), {
        displayName: 'Legit',
        subscriptionStatus: 'active',
      })
    );
  });

  it('allows a no-op write of an unchanged billing field', async () => {
    // Not a hole: affectedKeys() reports changed fields only, so rewriting the
    // current value grants nothing. Pinned so the distinction stays understood.
    await assertSucceeds(
      updateDoc(doc(asUser(env, OWNER), `users/${OWNER}`), {
        subscriptionStatus: 'inactive',
      })
    );
  });

  it('denies updating another user profile', async () => {
    await assertFails(
      updateDoc(doc(asUser(env, OUTSIDER), `users/${OWNER}`), {
        displayName: 'Hacked',
      })
    );
  });

  // `signupTrackedAt` is the latch that keeps the `sign_up` conversion event to
  // one per account. It has to be settable on the signup write (a merge, so an
  // update when a skeleton doc already exists) and immutable afterwards — a
  // client that could clear it could re-fire the conversion event at will.
  it('allows setting signupTrackedAt when it is absent', async () => {
    await assertSucceeds(
      updateDoc(doc(asUser(env, OWNER), `users/${OWNER}`), {
        signupTrackedAt: new Date(),
      })
    );
  });

  it('denies clearing or rewriting signupTrackedAt once present', async () => {
    await seed(env, async (db) => {
      await updateDoc(doc(db, `users/${OWNER}`), { signupTrackedAt: new Date() });
    });
    await assertFails(
      updateDoc(doc(asUser(env, OWNER), `users/${OWNER}`), {
        signupTrackedAt: new Date('2030-01-01'),
      })
    );
    await assertFails(
      updateDoc(doc(asUser(env, OWNER), `users/${OWNER}`), { signupTrackedAt: null })
    );
  });

  // Deleting the profile and signing in again would recreate it with a new
  // `createTime` and no `proTrialEndsAt`: a fresh trial. Account deletion is a
  // server route (Admin SDK), so no client delete is allowed at all.
  it('denies a user deleting their own profile', async () => {
    await assertFails(deleteDoc(doc(asUser(env, OWNER), `users/${OWNER}`)));
  });

  it('denies a user deleting another profile', async () => {
    await assertFails(deleteDoc(doc(asUser(env, OUTSIDER), `users/${OWNER}`)));
  });

  it('denies an anonymous delete', async () => {
    await assertFails(deleteDoc(doc(asAnon(env), `users/${OWNER}`)));
  });
});

describe('workspaces', () => {
  it('lets a member read', async () => {
    await assertSucceeds(getDoc(doc(asUser(env, MEMBER), `workspaces/${WS}`)));
  });

  // Every edit goes through PATCH /api/workspace/[id] (`editWorkspace`), the
  // function MCP and the REST API use, so the browser writes nothing here.
  it('denies a member writing the identity or settings from the client', async () => {
    for (const patch of [
      { name: 'Renamed' },
      { website: 'https://example.com' },
      { logoUrl: '' },
      { 'settings.defaultPostingSchedule.timezone': 'Europe/Madrid' },
      { 'settings.defaultPostingSchedule.preferredTimes': ['09:00'] },
      { 'settings.tagOutboundLinks': true },
      { settings: { tagOutboundLinks: true } },
    ]) {
      await assertFails(updateDoc(doc(asUser(env, MEMBER), `workspaces/${WS}`), patch));
      await assertFails(updateDoc(doc(asUser(env, OWNER), `workspaces/${WS}`), patch));
    }
  });

  it('denies a member rewriting ownership or membership', async () => {
    await assertFails(updateDoc(doc(asUser(env, MEMBER), `workspaces/${WS}`), { ownerId: MEMBER }));
    await assertFails(updateDoc(doc(asUser(env, MEMBER), `workspaces/${WS}`), { members: [MEMBER] }));
  });

  it('denies deleting a workspace from the client, even the owner', async () => {
    await assertFails(deleteDoc(doc(asUser(env, OWNER), `workspaces/${WS}`)));
  });

  it('denies a non-member reading or writing', async () => {
    await assertFails(getDoc(doc(asUser(env, OUTSIDER), `workspaces/${WS}`)));
    await assertFails(
      updateDoc(doc(asUser(env, OUTSIDER), `workspaces/${WS}`), { name: 'Hijacked' })
    );
  });

  it('denies an anonymous read', async () => {
    await assertFails(getDoc(doc(asAnon(env), `workspaces/${WS}`)));
  });

  // Creation moved to POST /api/workspaces, because the plan's workspace limit
  // has nowhere else to live: rules cannot count documents, so a client-side
  // create is unbounded by construction.
  it('denies creating a workspace from the client, even one you own', async () => {
    await assertFails(
      setDoc(doc(asUser(env, OUTSIDER), 'workspaces/ws_new'), {
        ownerId: OUTSIDER,
        members: [OUTSIDER],
        name: 'Mine',
      })
    );
  });

  it('denies creating a workspace owned by someone else', async () => {
    await assertFails(
      setDoc(doc(asUser(env, OUTSIDER), 'workspaces/ws_bad'), {
        ownerId: OWNER,
        members: [OWNER, OUTSIDER],
      })
    );
  });

  it('denies creating a workspace the creator is not a member of', async () => {
    await assertFails(
      setDoc(doc(asUser(env, OUTSIDER), 'workspaces/ws_bad2'), {
        ownerId: OUTSIDER,
        members: [OWNER],
      })
    );
  });
});

describe('posts', () => {
  it('lets any workspace member read a post', async () => {
    await assertSucceeds(getDoc(doc(asUser(env, MEMBER), 'posts/post_1')));
  });

  it('denies a non-member reading a post', async () => {
    await assertFails(getDoc(doc(asUser(env, OUTSIDER), 'posts/post_1')));
  });

  // Every post write goes through the server (`createPosts`, `updatePost`,
  // `attachMedia`, `deletePostWithCascade`), whose Admin SDK these rules do
  // not govern. The composer's draft saves moved to /api/posts/draft; nothing
  // in the browser writes a post any more, so the rules deny it outright.
  it('denies the author updating their own draft', async () => {
    await assertFails(
      updateDoc(doc(asUser(env, OWNER), 'posts/post_1'), {
        content: { text: 'edited' },
      })
    );
  });

  it('denies a workspace member updating someone else post', async () => {
    await assertFails(
      updateDoc(doc(asUser(env, MEMBER), 'posts/post_1'), {
        content: { text: 'edited by other' },
      })
    );
  });

  it('denies a workspace member creating a draft they own', async () => {
    await assertFails(
      setDoc(doc(asUser(env, MEMBER), 'posts/post_new'), {
        ownerId: MEMBER,
        workspaceId: WS,
        status: 'draft',
        content: { text: 'new' },
      })
    );
  });

  // Committing a post consumes plan quota, which is enforced server-side in
  // commitPost. These were the field guards before client writes were denied
  // altogether; they stay as the cases that matter most.
  it('denies the author flipping their own post to scheduled or published', async () => {
    await assertFails(
      updateDoc(doc(asUser(env, OWNER), 'posts/post_1'), { status: 'scheduled' })
    );
    await assertFails(
      updateDoc(doc(asUser(env, OWNER), 'posts/post_1'), {
        status: 'published',
        publishedAt: new Date(),
      })
    );
  });

  it('denies the author moving a scheduled post back to draft (its task would stay queued)', async () => {
    await assertFails(
      updateDoc(doc(asUser(env, OWNER), 'posts/post_scheduled'), { status: 'draft' })
    );
  });

  it('denies the author forging the delivery record of a scheduled post', async () => {
    await assertFails(
      updateDoc(doc(asUser(env, OWNER), 'posts/post_scheduled'), {
        cloudTaskName: 'projects/p/locations/l/queues/q/tasks/forged',
      })
    );
  });

  it('denies creating a post that is already committed', async () => {
    await assertFails(
      setDoc(doc(asUser(env, MEMBER), 'posts/post_committed'), {
        ownerId: MEMBER,
        workspaceId: WS,
        status: 'scheduled',
        content: { text: 'skipping the queue' },
      })
    );
  });

  it('denies creating a post in a workspace the caller is not in', async () => {
    await assertFails(
      setDoc(doc(asUser(env, OUTSIDER), 'posts/post_bad'), {
        ownerId: OUTSIDER,
        workspaceId: WS,
        status: 'draft',
        content: { text: 'intruder' },
      })
    );
  });

  // A scheduled post owns a Cloud Task only /api/posts/delete cancels.
  it('denies deleting a post from the client, author or member, campaign or not', async () => {
    await assertFails(deleteDoc(doc(asUser(env, OWNER), 'posts/post_1')));
    await assertFails(deleteDoc(doc(asUser(env, MEMBER), 'posts/post_1')));
    await assertFails(deleteDoc(doc(asUser(env, MEMBER), 'posts/post_campaign')));
    await assertFails(deleteDoc(doc(asUser(env, OWNER), 'posts/post_scheduled')));
  });

  it('denies a non-member deleting a post, with or without a campaignId', async () => {
    await assertFails(deleteDoc(doc(asUser(env, OUTSIDER), 'posts/post_1')));
    await assertFails(
      deleteDoc(doc(asUser(env, OUTSIDER), 'posts/post_campaign'))
    );
  });

  // A post the composer still holds can vanish under it: the composer's own
  // send deletes the draft it replaced, and MCP or another tab can delete it
  // too. Every rule here reads `resource.data`, which errors on a missing
  // document, so the composer's next write surfaced as "Missing or
  // insufficient permissions". Reading a
  // missing post is allowed so the client can see it is gone and stop; it
  // reveals nothing, as there is no document to read.
  it('lets a signed-in user see that a post no longer exists', async () => {
    const snap = await assertSucceeds(getDoc(doc(asUser(env, MEMBER), 'posts/post_gone')));
    expect(snap.exists()).toBe(false);
  });

  it('still denies an anonymous read of a missing post', async () => {
    await assertFails(getDoc(doc(asAnon(env), 'posts/post_gone')));
  });

  it('still denies writing to a missing post', async () => {
    await assertFails(
      updateDoc(doc(asUser(env, OWNER), 'posts/post_gone'), { text: 'x' })
    );
    await assertFails(deleteDoc(doc(asUser(env, OWNER), 'posts/post_gone')));
  });
});

describe('social_accounts', () => {
  // The documents hold OAuth tokens and rules cannot hide fields, so nobody
  // reads them from a browser, the owner included. The app reads through
  // /api/workspace/[id]/social-accounts and /api/socials/owned, without them.
  it('denies the owner reading their account', async () => {
    await assertFails(
      getDoc(doc(asUser(env, OWNER), 'social_accounts/acct_1'))
    );
  });

  // Writes are server-only. An owner who could write their own account could
  // mark an unpaid one `billingState: 'active'` and publish for free.
  it('denies the owner writing their own account', async () => {
    await assertFails(
      updateDoc(doc(asUser(env, OWNER), 'social_accounts/acct_1'), {
        billingState: 'active',
        isActive: true,
      })
    );
    await assertFails(
      deleteDoc(doc(asUser(env, OWNER), 'social_accounts/acct_1'))
    );
  });

  // A member sees the workspace's accounts through the server, never the
  // documents, so they never hold the owner's tokens.
  it('denies a workspace member reading an account they do not own', async () => {
    await assertFails(
      getDoc(doc(asUser(env, MEMBER), 'social_accounts/acct_1'))
    );
  });

  it('denies an outsider reading or writing', async () => {
    await assertFails(
      getDoc(doc(asUser(env, OUTSIDER), 'social_accounts/acct_1'))
    );
    await assertFails(
      updateDoc(doc(asUser(env, OUTSIDER), 'social_accounts/acct_1'), {
        isActive: false,
      })
    );
  });

  it('denies creating an account from the client, even one you own', async () => {
    await assertFails(
      setDoc(doc(asUser(env, MEMBER), 'social_accounts/acct_mine'), {
        ownerId: MEMBER,
        workspaceId: WS,
        platform: 'x',
      })
    );
    await assertFails(
      setDoc(doc(asUser(env, MEMBER), 'social_accounts/acct_theirs'), {
        ownerId: OWNER,
        workspaceId: WS,
        platform: 'x',
      })
    );
  });
});

describe('media', () => {
  it('lets a workspace member read media', async () => {
    await assertSucceeds(getDoc(doc(asUser(env, MEMBER), 'media/media_1')));
  });

  it('denies a non-member reading media', async () => {
    await assertFails(getDoc(doc(asUser(env, OUTSIDER), 'media/media_1')));
  });

  // Media is server-written only, via the Admin SDK. No client may write,
  // including the workspace owner.
  it('denies every client write, even from the owner', async () => {
    await assertFails(
      updateDoc(doc(asUser(env, OWNER), 'media/media_1'), { url: 'https://evil' })
    );
    await assertFails(
      setDoc(doc(asUser(env, OWNER), 'media/media_new'), { workspaceId: WS })
    );
    await assertFails(deleteDoc(doc(asUser(env, OWNER), 'media/media_1')));
  });
});

describe('default deny', () => {
  // Collections removed during the Firestore cleanup. If any of these is ever
  // reintroduced without an explicit match block, the catch-all must keep
  // denying rather than silently exposing it.
  const removed = [
    'brand_dna',
    'campaigns',
    'workspace_invitations',
    'feature_requests',
    'bug_reports',
    'support_requests',
    'campaign_plans',
    'post_generation_jobs',
  ];

  it.each(removed)('denies client access to %s', async (collection) => {
    await assertFails(getDoc(doc(asUser(env, OWNER), `${collection}/any_id`)));
    await assertFails(
      setDoc(doc(asUser(env, OWNER), `${collection}/any_id`), { x: 1 })
    );
  });

  // Server-only collections. These hold OAuth grants and platform tokens; a
  // client must never reach them.
  const serverOnly = [
    'api_keys',
    'api_usage',
    'idempotency_keys',
    'oauth_clients',
    'oauth_refresh_tokens',
    'oauth_auth_requests',
    'oauth_sessions',
    // Media-upload tickets (agent-service `app/uploads/tickets.py`).
    'upload_tickets',
    // MCP tasks for a publish still going out (agent-service `app/mcp/tasks.py`).
    'mcp_tasks',
    'dataDeletionRequests',
    // Daily follower counts per account (src/lib/metrics/follower-snapshots.ts);
    // read through the analytics route, never by the client.
    'account_metric_snapshots',
  ];

  it.each(serverOnly)('denies client access to %s', async (collection) => {
    await assertFails(getDoc(doc(asUser(env, OWNER), `${collection}/any_id`)));
    await assertFails(
      setDoc(doc(asUser(env, OWNER), `${collection}/any_id`), { x: 1 })
    );
  });

  it('denies an entirely unknown collection', async () => {
    await assertFails(getDoc(doc(asUser(env, OWNER), 'not_a_collection/x')));
  });

  describe('disconnect dialog', () => {
    // The Connections dialog counts the scheduled posts a disconnect strands.
    it('lets a member count scheduled posts for an account in their workspace', async () => {
      await assertSucceeds(
        getCountFromServer(
          query(
            collection(asUser(env, OWNER), 'posts'),
            where('workspaceId', '==', WS),
            where('accountId', '==', 'acc_x'),
            where('status', '==', 'scheduled')
          )
        )
      );
    });
  });
});
