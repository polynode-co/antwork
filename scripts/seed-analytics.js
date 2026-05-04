/**
 * Seed analytics for published posts in workspace RedactedWorkspace01
 * (dev / antwork-app-dev-01).
 *
 * Writes:
 *   posts/{postId}/metrics_history/{YYYY-MM-DD}        cumulative per-day snapshots
 *   workspaces/{wsId}/daily_metrics/{YYYY-MM-DD}        per-workspace daily delta rollups
 *
 *   node scripts/seed-analytics.js              # dry run (counts only)
 *   node scripts/seed-analytics.js --execute    # apply
 */

const admin = require('firebase-admin');

const PROJECT_ID = 'antwork-app-dev-01';
const WS_ID = 'RedactedWorkspace01';
const EXECUTE = process.argv.includes('--execute');

admin.initializeApp({
  credential: admin.credential.applicationDefault(),
  projectId: PROJECT_ID,
});
const db = admin.firestore();

const todayUtc = () => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
};
const dayKey = (d) => d.toISOString().split('T')[0];
const addDays = (d, n) => {
  const x = new Date(d);
  x.setUTCDate(x.getUTCDate() + n);
  return x;
};
const daysBetween = (a, b) => Math.round((b - a) / (24 * 60 * 60 * 1000));

// Logistic-style growth curve. day 0 → ~10%, day 1 → ~45%, day 3 → ~85%,
// then trickle. Returns a fraction in [0, 1] given a day index and total span.
function growthFraction(dayIdx, totalDays) {
  if (totalDays <= 0) return 1;
  // Sigmoid centred at day 1.5, k=1.4 — heavy front-loading.
  const k = 1.4;
  const center = 1.5;
  const sig = (x) => 1 / (1 + Math.exp(-k * (x - center)));
  const minS = sig(0);
  const maxS = sig(totalDays);
  return Math.max(0, Math.min(1, (sig(dayIdx) - minS) / (maxS - minS || 1)));
}

const numericMetricKeys = ['likes', 'comments', 'shares', 'impressions', 'saves', 'clicks', 'reach', 'bookmarks'];

function scaleMetrics(target, frac) {
  const out = {};
  for (const k of numericMetricKeys) {
    if (target[k] != null) out[k] = Math.round(target[k] * frac);
  }
  // Ensure required fields are present even if 0.
  for (const k of ['likes', 'comments', 'shares', 'impressions']) {
    if (out[k] == null) out[k] = 0;
  }
  return out;
}

function diffMetrics(today, yesterday) {
  const out = { likes: 0, comments: 0, shares: 0, impressions: 0 };
  for (const k of numericMetricKeys) {
    const t = today?.[k];
    if (t == null) continue;
    const y = yesterday?.[k] ?? 0;
    out[k] = Math.max(0, t - y);
  }
  return out;
}

function addMetricsInto(target, addend) {
  for (const k of numericMetricKeys) {
    if (addend[k] == null) continue;
    target[k] = (target[k] ?? 0) + addend[k];
  }
}

async function loadPublishedPosts() {
  const snap = await db
    .collection('posts')
    .where('workspaceId', '==', WS_ID)
    .where('status', '==', 'published')
    .get();
  const posts = [];
  for (const d of snap.docs) {
    const data = d.data();
    const publishedAt = data.publishedAt?.toDate ? data.publishedAt.toDate() : data.publishedAt;
    if (!publishedAt) continue;
    if (!data.platformMetrics) continue;
    const lifetime = {};
    for (const [pl, pm] of Object.entries(data.platformMetrics)) {
      if (pm?.metrics) lifetime[pl] = pm.metrics;
    }
    if (!Object.keys(lifetime).length) continue;
    posts.push({
      id: d.id,
      ref: d.ref,
      ownerId: data.ownerId ?? null,
      publishedAt: new Date(publishedAt),
      lifetime,
    });
  }
  return posts;
}

async function run() {
  console.log(`Project: ${PROJECT_ID}`);
  console.log(`Ws:      ${WS_ID}`);
  console.log(`Mode:    ${EXECUTE ? 'EXECUTE (writing)' : 'DRY RUN'}\n`);

  const posts = await loadPublishedPosts();
  console.log(`Published posts with metrics: ${posts.length}`);
  if (!posts.length) return;

  const today = todayUtc();

  // Build per-post snapshots: cumulative platforms map per dateKey.
  // postSnapshots[postId][dateKey] = { workspaceId, ownerId, platforms }
  const postSnapshots = {};
  // For workspace rollup, we need per-day deltas across all posts.
  // wsDailyDeltas[dateKey] = { platforms: { [platform]: PostMetrics }, totals: PostMetrics, postCount: Set }
  const wsDailyDeltas = {};

  for (const p of posts) {
    const startDay = new Date(p.publishedAt);
    startDay.setUTCHours(0, 0, 0, 0);
    if (startDay > today) continue;
    const totalDays = Math.max(1, daysBetween(startDay, today));

    postSnapshots[p.id] = {};
    let prevPlatforms = {}; // cumulative on previous day, used for delta computation
    for (let i = 0; i <= totalDays; i++) {
      const day = addDays(startDay, i);
      const key = dayKey(day);
      const frac = growthFraction(i, totalDays);
      const platforms = {};
      for (const [pl, target] of Object.entries(p.lifetime)) {
        platforms[pl] = scaleMetrics(target, frac);
      }
      postSnapshots[p.id][key] = {
        date: key,
        workspaceId: WS_ID,
        ownerId: p.ownerId,
        platforms,
        recordedAt: admin.firestore.Timestamp.fromDate(day),
      };

      // Compute deltas vs prevPlatforms and accumulate into wsDailyDeltas[key].
      const bucket = wsDailyDeltas[key] || {
        platforms: {},
        totals: { likes: 0, comments: 0, shares: 0, impressions: 0 },
        posts: new Set(),
      };
      for (const [pl, todayM] of Object.entries(platforms)) {
        const delta = diffMetrics(todayM, prevPlatforms[pl] || {});
        if (!bucket.platforms[pl]) bucket.platforms[pl] = { likes: 0, comments: 0, shares: 0, impressions: 0 };
        addMetricsInto(bucket.platforms[pl], delta);
        addMetricsInto(bucket.totals, delta);
      }
      bucket.posts.add(p.id);
      wsDailyDeltas[key] = bucket;

      prevPlatforms = platforms;
    }
  }

  const totalSnapshots = Object.values(postSnapshots).reduce((acc, m) => acc + Object.keys(m).length, 0);
  const totalRollupDays = Object.keys(wsDailyDeltas).length;

  console.log(`metrics_history docs to write:    ${totalSnapshots}`);
  console.log(`daily_metrics docs to write:      ${totalRollupDays}`);

  // Show a small sample for sanity.
  const sortedDays = Object.keys(wsDailyDeltas).sort();
  console.log('\nSample daily totals (first/last 3):');
  const sample = [...sortedDays.slice(0, 3), ...sortedDays.slice(-3)];
  for (const d of sample) {
    const b = wsDailyDeltas[d];
    console.log(`  ${d}  totals=${JSON.stringify(b.totals)}  posts=${b.posts.size}`);
  }

  if (!EXECUTE) {
    console.log('\nDry run complete. Re-run with --execute to apply.');
    return;
  }

  console.log('\nWriting...');

  // Firestore batch limit is 500 ops. Chunk all writes.
  const ops = [];
  for (const [postId, snapsByDay] of Object.entries(postSnapshots)) {
    const postRef = db.collection('posts').doc(postId);
    for (const [key, snap] of Object.entries(snapsByDay)) {
      ops.push({ ref: postRef.collection('metrics_history').doc(key), data: snap });
    }
  }
  for (const [key, b] of Object.entries(wsDailyDeltas)) {
    const ref = db.collection('workspaces').doc(WS_ID).collection('daily_metrics').doc(key);
    ops.push({
      ref,
      data: {
        date: key,
        platforms: b.platforms,
        totals: b.totals,
        postCount: b.posts.size,
        recordedAt: admin.firestore.Timestamp.now(),
      },
    });
  }

  let written = 0;
  for (let i = 0; i < ops.length; i += 400) {
    const chunk = ops.slice(i, i + 400);
    const batch = db.batch();
    for (const op of chunk) batch.set(op.ref, op.data, { merge: true });
    await batch.commit();
    written += chunk.length;
    process.stdout.write(`  wrote ${written}/${ops.length}\r`);
  }
  console.log(`\nDone. Wrote ${written} docs.`);
}

run()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
