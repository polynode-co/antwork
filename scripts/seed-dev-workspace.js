#!/usr/bin/env node
/* eslint-disable no-console */

/**
 * Fill a DEV workspace with published posts and media, so the analytics and
 * media pages can be looked at with something in them.
 *
 * Everything it writes carries `seed: true`, and `--clean` removes exactly
 * that — so this is reversible and re-runnable rather than a one-off dump
 * somebody has to unpick by hand later.
 *
 * Talks to Firestore and Storage over REST with a gcloud access token, NOT the
 * Admin SDK: the gRPC client stalls indefinitely on this machine, which is a
 * known and unfixed local problem.
 *
 *   node scripts/seed-dev-workspace.js --workspace=<id>            # dry run
 *   node scripts/seed-dev-workspace.js --workspace=<id> --apply
 *   node scripts/seed-dev-workspace.js --workspace=<id> --clean
 */

const { execSync } = require('child_process');
const zlib = require('zlib');

const PROJECT = 'antwork-app-dev-01';
const BUCKET = 'antwork-app-dev-01.firebasestorage.app';
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

const args = process.argv.slice(2);
const flag = (name) => args.some((a) => a === `--${name}`);
const value = (name) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split('=').slice(1).join('=') : null;
};

const WORKSPACE_ID = value('workspace');
const APPLY = flag('apply');
const CLEAN = flag('clean');

if (!WORKSPACE_ID) {
  console.error('Missing --workspace=<id>');
  process.exit(1);
}

const token = execSync('gcloud auth print-access-token', { encoding: 'utf8' }).trim();
const authHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

// --- Firestore REST value encoding -----------------------------------------

/**
 * JS value -> Firestore REST value.
 *
 * Integers must go out as `integerValue` and as a STRING; sending a JS number
 * under `doubleValue` makes every count render as `1200.0` downstream.
 */
function encode(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') {
    return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  }
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encode) } };
  return { mapValue: { fields: encodeFields(v) } };
}

function encodeFields(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    out[k] = encode(v);
  }
  return out;
}

async function createDoc(collection, data) {
  const res = await fetch(`${BASE}/${collection}`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ fields: encodeFields(data) }),
  });
  if (!res.ok) throw new Error(`create ${collection}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  const doc = await res.json();
  return doc.name.split('/').pop();
}

async function runQuery(collection, field, op, val) {
  const res = await fetch(`${BASE}:runQuery`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: collection }],
        where: { fieldFilter: { field: { fieldPath: field }, op, value: encode(val) } },
      },
    }),
  });
  const body = await res.json();
  // An error arrives as the first element of a LIST, not as a bare object —
  // checking only for a dict reports "0 rows" on a failed query.
  const errors = Array.isArray(body)
    ? body.filter((x) => x && x.error).map((x) => x.error)
    : body.error
      ? [body.error]
      : [];
  if (errors.length) throw new Error(`query ${collection}: ${errors[0].message}`);
  return (Array.isArray(body) ? body : []).filter((x) => x.document).map((x) => x.document);
}

async function deleteDoc(path) {
  const res = await fetch(`https://firestore.googleapis.com/v1/${path}`, {
    method: 'DELETE',
    headers: authHeaders,
  });
  if (!res.ok) throw new Error(`delete: ${res.status}`);
}

// --- A tiny PNG encoder, so the media grid has real thumbnails --------------

function crc32(buf) {
  let c;
  const table = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (const byte of buf) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** Flat-colour PNG with a lighter band, enough to tell thumbnails apart. */
function makePng(width, height, [r, g, b]) {
  const raw = [];
  for (let y = 0; y < height; y++) {
    raw.push(0); // filter: none
    const band = y > height * 0.62 && y < height * 0.78;
    for (let x = 0; x < width; x++) {
      raw.push(band ? Math.min(r + 60, 255) : r, band ? Math.min(g + 60, 255) : g, band ? Math.min(b + 60, 255) : b);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolour
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(Buffer.from(raw))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function uploadObject(path, body, contentType) {
  const res = await fetch(
    `https://storage.googleapis.com/upload/storage/v1/b/${BUCKET}/o?uploadType=media&name=${encodeURIComponent(path)}`,
    { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': contentType }, body }
  );
  if (!res.ok) throw new Error(`upload ${path}: ${res.status}`);
  return `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(path)}?alt=media`;
}

// --- The content -----------------------------------------------------------

const COPY = [
  'The world does not need another dashboard. So I did not build one.',
  'Two accounts free. Then $5 a month for each one after.',
  'Ask for your calendar and a real calendar appears inside the chat.',
  'Built for developers. Written for everyone.',
  'Most social tools charge per seat. We charge per account.',
  'Run your Instagram from ChatGPT. No new tab.',
  'Your posts should not sound like everyone else’s AI.',
  'Antwork reads what you already published, then writes like you.',
  'Pay for what your AI does. Not for seats.',
  'Twelve open-source skills. Just ask.',
  'Automate your X from Claude. No credit card.',
  'Scheduling is a solved problem. Sounding like yourself is not.',
  'A calendar that renders in the chat, not in a fifth browser tab.',
  'Connect an account, ask for a post, approve it. That is the product.',
  'Every social tool wants to be your homepage. This one wants to be invisible.',
];

const PALETTE = [
  [255, 109, 31], [26, 26, 26], [90, 120, 200], [60, 160, 120],
  [200, 80, 90], [120, 90, 190], [230, 170, 40], [70, 150, 190],
  [180, 100, 150], [100, 140, 60], [40, 110, 140], [190, 130, 80],
];

/** Deterministic, so re-running produces the same shape rather than new noise. */
function rng(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

async function seed() {
  const accounts = (await runQuery('social_accounts', 'workspaceId', 'EQUAL', WORKSPACE_ID))
    .map((d) => ({
      id: d.name.split('/').pop(),
      platform: d.fields.platform?.stringValue,
      name: d.fields.accountName?.stringValue,
    }))
    // The nameless Facebook row is the phantom from the billing defect; seeding
    // onto it would make a broken document look like a real account.
    .filter((a) => a.platform && a.name);

  if (!accounts.length) throw new Error('workspace has no usable social accounts');
  console.log(`accounts: ${accounts.map((a) => `${a.platform}/${a.name}`).join(', ')}`);

  const workspace = await fetch(`${BASE}/workspaces/${WORKSPACE_ID}`, { headers: authHeaders }).then((r) => r.json());
  const ownerId = workspace.fields?.ownerId?.stringValue;
  if (!ownerId) throw new Error('workspace has no ownerId');

  // --- media -------------------------------------------------------------
  const mediaUrls = [];
  const mediaPlan = [];

  for (let i = 0; i < PALETTE.length; i++) {
    const [w, h] = i % 3 === 0 ? [1200, 630] : i % 3 === 1 ? [1080, 1350] : [1080, 1080];
    mediaPlan.push({ kind: 'image', i, w, h, name: `seed-card-${String(i + 1).padStart(2, '0')}.png` });
  }
  mediaPlan.push({ kind: 'video', name: 'seed-panels-demo.mp4' });
  mediaPlan.push({ kind: 'video', name: 'seed-calendar-walkthrough.mp4' });
  mediaPlan.push({ kind: 'document', name: 'seed-antwork-one-pager.pdf' });
  mediaPlan.push({ kind: 'document', name: 'seed-pricing-brief.pdf' });

  console.log(`\nmedia to create: ${mediaPlan.length}`);
  if (APPLY) {
    for (const item of mediaPlan) {
      let url;
      if (item.kind === 'image') {
        const png = makePng(item.w, item.h, PALETTE[item.i]);
        url = await uploadObject(`workspaces/${WORKSPACE_ID}/media/${item.name}`, png, 'image/png');
        mediaUrls.push(url);
      } else {
        // No bytes: a video whose source fails hides itself and the card falls
        // back to its kind badge, which is the state worth being able to see.
        url = `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(
          `workspaces/${WORKSPACE_ID}/media/${item.name}`
        )}?alt=media`;
      }
      await createDoc('media', {
        workspaceId: WORKSPACE_ID,
        url,
        name: item.name,
        type: item.kind,
        size: item.kind === 'image' ? 180_000 + item.i * 24_000 : item.kind === 'video' ? 8_400_000 : 240_000,
        uploadedAt: new Date(Date.now() - (mediaPlan.indexOf(item) % 9) * 86_400_000),
        uploadedBy: ownerId,
        usedInPosts: 0,
        tags: [],
        seed: true,
      });
    }
    console.log(`  created ${mediaPlan.length} media documents`);
  }

  // --- posts -------------------------------------------------------------
  const random = rng(20260827);
  const now = new Date();
  const posts = [];

  // Thursday 17:00 is planted as the strongest slot: four posts, all with
  // rates well above the rest. Anything less and `buildSlotHeatmap` withholds
  // the callout, which would leave the panel's whole point untested.
  const planted = [
    { daysAgo: 7, hour: 17 }, { daysAgo: 14, hour: 17 },
    { daysAgo: 21, hour: 18 }, { daysAgo: 28, hour: 17 },
  ];

  for (const slot of planted) {
    const at = new Date(now);
    at.setDate(at.getDate() - slot.daysAgo);
    // Nudge onto a Thursday (day 4) without moving it out of the window.
    at.setDate(at.getDate() - ((at.getDay() - 4 + 7) % 7));
    at.setHours(slot.hour, 0, 0, 0);
    posts.push({ at, strong: true });
  }

  // The rest: scattered across the window with deliberate gaps, so the daily
  // chart has days that are flat because nothing was published.
  for (let day = 2; day < 88; day += 1) {
    if (random() > 0.42) continue;
    const at = new Date(now);
    at.setDate(at.getDate() - day);
    at.setHours(8 + Math.floor(random() * 13), Math.floor(random() * 60), 0, 0);
    posts.push({ at, strong: false });
  }

  console.log(`posts to create: ${posts.length}`);

  if (APPLY) {
    let n = 0;
    for (const post of posts) {
      const account = accounts[n % accounts.length];
      const text = COPY[n % COPY.length];

      // Pinterest exposes none of likes/comments/shares, so writing them would
      // be inventing numbers the platform cannot produce. The read model marks
      // them unsupported either way; leaving them out keeps the document honest.
      const isPinterest = account.platform === 'pinterest';
      const impressions = Math.round(900 + random() * 6200);
      const rate = post.strong ? 0.055 + random() * 0.03 : 0.004 + random() * 0.028;
      const engagement = Math.max(1, Math.round(impressions * rate));

      const metrics = isPinterest
        ? { impressions, saves: Math.round(engagement * 0.6), clicks: Math.round(engagement * 0.4) }
        : {
            impressions,
            likes: Math.round(engagement * 0.72),
            comments: Math.round(engagement * 0.16),
            shares: Math.round(engagement * 0.12),
          };

      await createDoc('posts', {
        workspaceId: WORKSPACE_ID,
        ownerId,
        createdBy: ownerId,
        accountId: account.id,
        platform: account.platform,
        status: 'published',
        publishedAt: post.at,
        createdAt: post.at,
        updatedAt: post.at,
        content: {
          text,
          // Roughly every third post carries an image, so the media page shows
          // a real mix of used and unused files.
          mediaUrls: n % 3 === 0 && mediaUrls.length ? [mediaUrls[n % mediaUrls.length]] : [],
        },
        platformMetrics: {
          [account.platform]: {
            metrics,
            fetchedAt: new Date(Date.now() - 12 * 60 * 1000),
            platformPostId: `seed-${n}`,
          },
        },
        seed: true,
      });
      n += 1;
    }
    console.log(`  created ${n} posts`);
  }

  if (!APPLY) console.log('\nDry run. Re-run with --apply to write.');
}

async function clean() {
  let removed = 0;
  for (const collection of ['posts', 'media']) {
    const docs = await runQuery(collection, 'seed', 'EQUAL', true);
    const mine = docs.filter((d) => d.fields.workspaceId?.stringValue === WORKSPACE_ID);
    console.log(`${collection}: ${mine.length} seeded documents`);
    if (APPLY) {
      for (const doc of mine) {
        await deleteDoc(doc.name);
        removed += 1;
      }
    }
  }
  // Storage objects are left deliberately: they are inert without a media
  // document pointing at them, and deleting bytes is the one step here that
  // cannot be undone by re-running the script.
  console.log(APPLY ? `removed ${removed} documents` : 'Dry run. Re-run with --apply to delete.');
}

(async () => {
  console.log(`project ${PROJECT} · workspace ${WORKSPACE_ID}\n`);
  if (CLEAN) await clean();
  else await seed();
})().catch((error) => {
  console.error('\nFAILED:', error.message);
  process.exit(1);
});
