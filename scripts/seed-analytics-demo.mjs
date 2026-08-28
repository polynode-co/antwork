/**
 * Seed synthetic published posts so the analytics page can be reviewed locally.
 *
 * Dev Firestore has no published posts with metrics, so the analytics page is
 * an empty state and none of the charts can be looked at. This writes a corpus
 * with the shapes that actually matter for the UI:
 *
 *   - a long enough span (14 months) to exercise every range including custom
 *   - a rising engagement rate against a FALLING reach per post, because those
 *     two moving in opposite directions is the case the page has to make legible
 *   - one viral outlier, so the median-vs-mean treatment is visible
 *   - X on a basic token, whose impressions are `requires_elevated_scope` and
 *     must render as a dash rather than a zero
 *   - a handful of posts with `degradedFields`, which render as carried-forward
 *   - TWO LinkedIn accounts, because one workspace holding a personal profile
 *     and a company page is the ordinary case and the only one that exercises
 *     the account filter — with a single account per platform the filter has
 *     nothing to choose between and hides itself
 *
 * Uses the Firestore REST API rather than the Admin SDK on purpose: the gRPC
 * client stalls indefinitely on some local machines. Same reason as
 * `repair-metrics-history.js`.
 *
 * Usage:
 *   node scripts/seed-analytics-demo.mjs --workspace=<id>            # dry run
 *   node scripts/seed-analytics-demo.mjs --workspace=<id> --apply
 *   node scripts/seed-analytics-demo.mjs --workspace=<id> --clean --apply
 */

import { GoogleAuth } from 'google-auth-library';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split('=').slice(1).join('=') : fallback;
};

const PROJECT = flag('project', 'antwork-app-dev-01');
const WORKSPACE = flag('workspace');
const OWNER = flag('owner', 'seed-owner');
const APPLY = args.includes('--apply');
const CLEAN = args.includes('--clean');

if (!WORKSPACE) {
  console.error('Missing --workspace=<workspaceId>');
  process.exit(1);
}

// Synthetic engagement in a real analytics page is indistinguishable from
// measured engagement once it is written, and every number on the page is
// meant to be something a platform actually reported. There is no --force.
if (/prd|prod/i.test(PROJECT)) {
  console.error(`Refusing to seed synthetic posts into ${PROJECT}. Dev only.`);
  process.exit(1);
}

const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

let token;
async function api(path, init = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  if (!res.ok) throw new Error(`${res.status} ${path}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

/* --------------------------------------------------------------------------
 * Firestore REST value helpers
 * ------------------------------------------------------------------------ */

const S = (v) => ({ stringValue: String(v) });
const I = (v) => ({ integerValue: String(Math.round(v)) });
const T = (d) => ({ timestampValue: d.toISOString() });
const M = (fields) => ({ mapValue: { fields } });
const A = (values) => ({ arrayValue: { values } });

/* --------------------------------------------------------------------------
 * Deterministic randomness
 * ------------------------------------------------------------------------ */

/** mulberry32: same seed, same corpus, so a re-run is idempotent in content. */
function rng(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = rng(20260826);
const between = (lo, hi) => lo + rand() * (hi - lo);
const pick = (xs) => xs[Math.floor(rand() * xs.length)];

/* --------------------------------------------------------------------------
 * The corpus
 * ------------------------------------------------------------------------ */

const TOPICS = [
  'What I learned shipping a feature nobody asked for',
  'The metric I stopped tracking, and what replaced it',
  'Three things that broke in production this week',
  'Why I deleted 2,000 lines of code today',
  'A build that took 9 minutes now takes 4',
  'The bug was in the part I was sure about',
  'How I decide what not to build',
  'Small teams should not copy big-company process',
  'I was measuring the wrong thing for six months',
  'The feature I almost shipped, and why I did not',
];

const MONTHS = 14;

/**
 * Two trends pulling opposite ways, which is the case the page exists to make
 * readable: the rate improves month over month while reach per post decays.
 * Volume tapers too, so the totals fall for a reason that is not performance.
 */
function linkedinPosts(now) {
  const posts = [];
  for (let m = MONTHS - 1; m >= 0; m--) {
    const monthsAgo = m;
    const progress = (MONTHS - 1 - m) / (MONTHS - 1); // 0 oldest -> 1 newest

    const count = Math.max(2, Math.round(between(9, 11) - progress * 6));
    const baseReach = between(700, 900) * (1 - progress * 0.8);
    const baseRate = 0.004 + progress * 0.011;

    for (let i = 0; i < count; i++) {
      const at = new Date(now);
      at.setMonth(at.getMonth() - monthsAgo);
      at.setDate(1 + Math.floor(between(0, 27)));
      at.setHours(9 + Math.floor(between(0, 8)), Math.floor(between(0, 59)), 0, 0);
      if (at > now) continue;

      // One post, ten months back, goes wide. It is the reason the bars plot a
      // median: on a mean it flattens every other month on the axis.
      const viral = monthsAgo === 10 && i === 2;
      const reach = Math.round(viral ? 9873 : baseReach * between(0.45, 1.9));
      const rate = viral ? 0.003 : baseRate * between(0.6, 1.5);
      const engagement = Math.max(0, Math.round(reach * rate));

      const likes = Math.round(engagement * between(0.7, 0.85));
      const comments = Math.round(engagement * between(0.05, 0.2));
      posts.push({
        platform: 'linkedin',
        // Roughly a third to the company page, so both accounts have enough
        // posts for the filter's counts and the cohort deltas to mean something.
        account: rand() < 0.35 ? 'linkedin-brand' : 'linkedin-personal',
        at,
        metrics: {
          likes,
          comments,
          shares: Math.max(0, engagement - likes - comments),
          impressions: reach,
          clicks: Math.round(reach * between(0.001, 0.006)),
        },
        // A few reads failed and were carried forward. Renders dotted, with a
        // date, and is excluded from every sum.
        degraded: rand() < 0.06 ? ['impressions'] : undefined,
      });
    }
  }
  return posts;
}

/**
 * X on a basic token. The fetcher declares no `impressions` basis, so the
 * capability table resolves `x:basic` and the reach tile must render `—` with
 * "needs elevated API access", never a zero.
 */
function xPosts(now) {
  const posts = [];
  for (let m = MONTHS - 1; m >= 0; m--) {
    const count = Math.round(between(2, 5));
    for (let i = 0; i < count; i++) {
      const at = new Date(now);
      at.setMonth(at.getMonth() - m);
      at.setDate(1 + Math.floor(between(0, 27)));
      at.setHours(10 + Math.floor(between(0, 8)), 0, 0, 0);
      if (at > now) continue;
      posts.push({
        platform: 'x',
        account: 'x-main',
        at,
        metrics: {
          likes: Math.round(between(0, 6)),
          comments: Math.round(between(0, 2)),
          shares: Math.round(between(0, 2)),
          bookmarks: Math.round(between(0, 3)),
        },
      });
    }
  }
  return posts;
}

/** Instagram reports `views`, not impressions — a different denominator label. */
function instagramPosts(now) {
  const posts = [];
  for (let m = 8; m >= 0; m--) {
    const count = Math.round(between(1, 3));
    for (let i = 0; i < count; i++) {
      const at = new Date(now);
      at.setMonth(at.getMonth() - m);
      at.setDate(1 + Math.floor(between(0, 27)));
      at.setHours(18, 0, 0, 0);
      if (at > now) continue;
      const views = Math.round(between(200, 1400));
      posts.push({
        platform: 'instagram',
        account: 'instagram-main',
        at,
        metrics: {
          likes: Math.round(views * between(0.02, 0.06)),
          comments: Math.round(between(0, 4)),
          shares: Math.round(between(0, 3)),
          saves: Math.round(between(0, 8)),
          impressions: views,
        },
        basis: { impressions: 'views' },
      });
    }
  }
  return posts;
}

function toDoc(post, index, now) {
  const platform = post.platform;
  const inner = {};
  for (const [k, v] of Object.entries(post.metrics)) inner[k] = I(v);

  const pm = {
    metrics: M(inner),
    fetchedAt: T(new Date(Math.min(now.getTime(), post.at.getTime() + 30 * 864e5))),
    platformPostId: S(`seed-${platform}-${index}`),
  };
  if (post.degraded) pm.degradedFields = A(post.degraded.map(S));
  if (post.basis) {
    pm.basis = M(Object.fromEntries(Object.entries(post.basis).map(([k, v]) => [k, S(v)])));
  }

  return {
    fields: {
      workspaceId: S(WORKSPACE),
      ownerId: S(OWNER),
      createdBy: S(OWNER),
      updatedBy: S(OWNER),
      content: M({ text: S(`${pick(TOPICS)} (${index})`) }),
      status: S('published'),
      platform: S(platform),
      accountId: S(`seed-${post.account}`),
      scheduledFor: T(post.at),
      publishedAt: T(post.at),
      createdAt: T(post.at),
      updatedAt: T(post.at),
      createdVia: S('web'),
      publishTrigger: S('scheduled'),
      platformMetrics: M({ [platform]: M(pm) }),
      // The marker that makes this corpus removable, and identifiable as not
      // real if it is ever looked at outside this script.
      seededAt: T(now),
    },
  };
}

/* --------------------------------------------------------------------------
 * Connected accounts
 * ------------------------------------------------------------------------ */

/**
 * The `social_accounts` docs the posts point at.
 *
 * Written with fixed ids so a re-run overwrites rather than duplicating, and
 * with no token fields at all — a seeded account must never look connectable to
 * the publish path, only reportable by analytics. `isActive: false` on one of
 * them covers the case where a disconnected account still has history worth
 * reading.
 */
const ACCOUNTS = [
  { key: 'linkedin-personal', platform: 'linkedin', name: 'Iker González', handle: 'iker-gonzalez', type: 'personal', active: true },
  { key: 'linkedin-brand', platform: 'linkedin', name: 'Antwork', handle: 'antwork-io', type: 'organization', active: true },
  { key: 'x-main', platform: 'x', name: 'Antwork', handle: '@antwork_io', type: 'personal', active: true },
  { key: 'instagram-main', platform: 'instagram', name: 'Antwork', handle: '@antwork.io', type: 'personal', active: false },
];

function accountDoc(account, now) {
  return {
    fields: {
      workspaceId: S(WORKSPACE),
      ownerId: S(OWNER),
      platform: S(account.platform),
      accountId: S(`seed-platform-${account.key}`),
      accountName: S(account.name),
      accountHandle: S(account.handle),
      accountType: S(account.type),
      isActive: { booleanValue: account.active },
      connectedAt: T(now),
      seededAt: T(now),
    },
  };
}

async function listSeededAccounts() {
  const body = {
    structuredQuery: {
      from: [{ collectionId: 'social_accounts' }],
      where: {
        fieldFilter: { field: { fieldPath: 'workspaceId' }, op: 'EQUAL', value: S(WORKSPACE) },
      },
      select: { fields: [{ fieldPath: 'seededAt' }] },
      limit: 500,
    },
  };
  const rows = await api(':runQuery', { method: 'POST', body: JSON.stringify(body) });
  return rows
    .filter((r) => r.document?.fields?.seededAt)
    .map((r) => r.document.name.split('/').pop());
}

/* --------------------------------------------------------------------------
 * Run
 * ------------------------------------------------------------------------ */

async function listSeeded() {
  // Filtered on workspaceId alone and narrowed in JS. Adding `seededAt != null`
  // to the query needs a composite index, and a dev-only helper should not be
  // a reason to grow `firestore.indexes.json` — a stray index there aborts the
  // next firestore deploy in whichever project does not have it.
  const body = {
    structuredQuery: {
      from: [{ collectionId: 'posts' }],
      where: {
        fieldFilter: { field: { fieldPath: 'workspaceId' }, op: 'EQUAL', value: S(WORKSPACE) },
      },
      select: { fields: [{ fieldPath: 'seededAt' }] },
      limit: 5000,
    },
  };
  const rows = await api(':runQuery', { method: 'POST', body: JSON.stringify(body) });
  return rows
    .filter((r) => r.document?.fields?.seededAt)
    .map((r) => r.document.name.split('/').pop());
}

async function main() {
  const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/datastore'] });
  token = await (await auth.getClient()).getAccessToken().then((t) => t.token || t);

  const existing = await listSeeded();
  const existingAccounts = await listSeededAccounts();
  console.log(`project=${PROJECT} workspace=${WORKSPACE}`);
  console.log(`existing seeded: ${existing.length} posts, ${existingAccounts.length} accounts`);

  if (CLEAN) {
    console.log(
      `${APPLY ? 'deleting' : 'would delete'} ${existing.length} posts and ${existingAccounts.length} accounts`,
    );
    if (APPLY) {
      for (const id of existing) await api(`/posts/${id}`, { method: 'DELETE' });
      for (const id of existingAccounts) await api(`/social_accounts/${id}`, { method: 'DELETE' });
      console.log('deleted');
    }
    if (!args.includes('--reseed')) return;
  }

  const now = new Date();
  const posts = [...linkedinPosts(now), ...xPosts(now), ...instagramPosts(now)].sort(
    (a, b) => a.at - b.at,
  );

  const byPlatform = posts.reduce((acc, p) => ({ ...acc, [p.platform]: (acc[p.platform] || 0) + 1 }), {});
  console.log(`${APPLY ? 'writing' : 'would write'} ${posts.length} posts:`, byPlatform);
  console.log(`span: ${posts[0].at.toISOString().slice(0, 10)} -> ${posts[posts.length - 1].at.toISOString().slice(0, 10)}`);

  if (!APPLY) {
    console.log('\ndry run. re-run with --apply');
    return;
  }

  // Fixed document ids, so a re-run replaces the accounts rather than stacking
  // a second set of them next to the first.
  for (const account of ACCOUNTS) {
    await api(`/social_accounts?documentId=seed-${account.key}`, {
      method: 'POST',
      body: JSON.stringify(accountDoc(account, now)),
    }).catch(async (e) => {
      if (!/ALREADY_EXISTS|409/.test(e.message)) throw e;
      await api(`/social_accounts/seed-${account.key}`, {
        method: 'PATCH',
        body: JSON.stringify(accountDoc(account, now)),
      });
    });
  }
  console.log(`wrote ${ACCOUNTS.length} accounts`);

  let n = 0;
  for (const [i, post] of posts.entries()) {
    await api('/posts', { method: 'POST', body: JSON.stringify(toDoc(post, i, now)) });
    if (++n % 25 === 0) console.log(`  ${n}/${posts.length}`);
  }
  console.log(`wrote ${n} posts`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
