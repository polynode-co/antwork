#!/usr/bin/env node

/**
 * Tell IndexNow about pages this deploy added.
 *
 * WHY THIS EXISTS. The IndexNow key file in `public/` only proves ownership;
 * nothing submits a URL unless this script does.
 *
 * Programmatic pages (`/automate/[client]/[platform]`, plus a Spanish mirror of
 * everything) are exactly the ones a crawler reaches last — deep, thinly
 * linked, discovered only by working down a sitemap on its own schedule.
 * Pushing the URL the moment it exists is the entire point of the protocol.
 *
 * Google does not participate in IndexNow. This is Bing, Yandex, Seznam and
 * Naver — and Bing's index is what feeds Copilot and part of ChatGPT's search.
 *
 * TWO MODES, because the diff needs a before and an after:
 *
 *   --snapshot <file>   Write the live sitemap's URLs to <file>. Run BEFORE
 *                       the deploy, when the live site is still the old one.
 *   --submit <file>     Re-read the live sitemap, submit whatever is not in
 *                       <file>. Run AFTER the deploy.
 *
 * Submitting only the difference is deliberate. A routine deploy adds no pages
 * and must send nothing: re-submitting every unchanged URL on every merge is how
 * a site earns a reputation for crying wolf, and IndexNow's own guidance is to
 * send a URL when its content actually changed.
 *
 * AND ONE MODE THAT IS NOT PART OF THE DEPLOY:
 *
 *   --backfill          Submit the entire live sitemap. Run by hand, once.
 *
 * The diff has a blind spot at its own start. Every URL that was already live
 * when the two halves above first ran is, by construction, in the baseline —
 * so it is never new, and nothing will ever submit it: a real page, in the
 * sitemap, that predates the mechanism meant to announce it. No future deploy
 * fixes a single one.
 *
 * A one-time full submission is what IndexNow expects when a site adopts it —
 * the protocol's own onboarding advice, and the 10,000-per-request ceiling
 * exists to allow it. What it must not become is a habit, so this mode is
 * deliberately kept out of `build.tf` (a test asserts that) and takes no
 * snapshot file: there is nothing to diff and nothing to schedule.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const HOST = 'antwork.io';
const ORIGIN = `https://${HOST}`;
const ENDPOINT = 'https://api.indexnow.org/indexnow';

/** IndexNow accepts 10,000 per request. Ours is a ceiling, not a target. */
const MAX_URLS_PER_REQUEST = 10000;

/**
 * The largest diff we will believe, as a share of the live sitemap.
 *
 * A fixed count does not work: one large enough for a launch can be larger
 * than the entire site, so an empty or stale snapshot would submit every URL
 * and sail straight under it. Sizing the limit against the sitemap makes
 * it mean what it should — "this deploy claims to have added more than half the
 * site, which is a broken baseline, not a launch" — and it keeps meaning that
 * as the site grows.
 *
 * The floor keeps a small site from tripping on an ordinary batch.
 */
const sanityLimit = (liveCount) => Math.max(100, Math.floor(liveCount / 2));

/**
 * The key, read from the file that proves ownership.
 *
 * IndexNow verifies by fetching `https://<host>/<key>.txt` and checking the
 * body equals the key. So the filename and the contents must match, and that
 * makes the file the single source of truth — a constant in this script could
 * drift from the thing Bing actually checks.
 */
function readKey() {
  const publicDir = path.join(ROOT, 'public');
  const candidates = fs
    .readdirSync(publicDir)
    .filter((name) => /^[A-Za-z0-9-]{8,128}\.txt$/.test(name));

  for (const name of candidates) {
    const key = name.replace(/\.txt$/, '');
    const body = fs.readFileSync(path.join(publicDir, name), 'utf8').trim();
    if (body === key) return { key, keyLocation: `${ORIGIN}/${name}` };
  }
  return null;
}

/** Every `<loc>` in an XML document. */
function locs(xml) {
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
}

/**
 * Where the sitemap is read from. The live site, except in the unit tests,
 * which point this at a file: they used to fetch antwork.io itself, so they
 * failed on any machine that could not reach it (a sandbox, a plane) and would
 * have failed the deploy's verify step the day the site was down.
 */
const SITEMAP = process.env.INDEXNOW_SITEMAP || `${ORIGIN}/sitemap.xml`;

async function fetchText(url) {
  if (!/^https?:\/\//.test(url)) return fs.readFileSync(url, 'utf8');
  const res = await fetch(url, { headers: { 'User-Agent': 'antwork-indexnow' } });
  if (!res.ok) throw new Error(`GET ${url} → ${res.status}`);
  return res.text();
}

/**
 * Every page URL on the live site, following a sitemap index if there is one.
 *
 * `next-sitemap` emits a flat sitemap today and an index once it passes its
 * per-file limit. Handling both means the split does not silently turn this
 * into a no-op the day it happens.
 */
async function liveSitemapUrls() {
  const root = await fetchText(SITEMAP);
  if (!/<sitemapindex/i.test(root)) return locs(root);

  const children = locs(root);
  const all = [];
  for (const child of children) {
    all.push(...locs(await fetchText(child)));
  }
  return all;
}

function readSnapshot(file) {
  if (!fs.existsSync(file)) return null;
  return new Set(
    fs
      .readFileSync(file, 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
  );
}

async function submit(urls, key) {
  const body = {
    host: HOST,
    key: key.key,
    keyLocation: key.keyLocation,
    urlList: urls.slice(0, MAX_URLS_PER_REQUEST),
  };

  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
  });

  // 200 accepted, 202 accepted but key still being validated. Both are fine.
  if (res.status !== 200 && res.status !== 202) {
    const detail = await res.text().catch(() => '');
    throw new Error(`IndexNow rejected the submission (${res.status}) ${detail}`.trim());
  }
  return res.status;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const [mode, file] = args.filter((a) => a !== '--dry-run');

  // --backfill is the only mode with nothing to diff against, so it is the only
  // one that does not need a file.
  const needsFile = mode !== '--backfill';

  if (!['--snapshot', '--submit', '--backfill'].includes(mode) || (needsFile && !file)) {
    console.error(
      [
        '',
        '  Usage:',
        '    node scripts/indexnow-submit.js --snapshot <file>   (before deploy)',
        '    node scripts/indexnow-submit.js --submit <file>     (after deploy)',
        '    node scripts/indexnow-submit.js --backfill          (by hand, once)',
        '',
        '  Add --dry-run to a --submit or --backfill to print what it would send.',
        '',
      ].join('\n')
    );
    process.exit(2);
  }

  if (mode === '--snapshot') {
    const urls = await liveSitemapUrls();
    fs.writeFileSync(file, urls.join('\n'));
    console.log(`[indexnow] snapshot: ${urls.length} live URLs → ${file}`);
    return;
  }

  if (mode === '--backfill') {
    const key = readKey();
    if (!key) {
      console.error('[indexnow] no key file in public/ whose contents match its name');
      process.exit(1);
    }

    const urls = (await liveSitemapUrls()).filter((url) => url.startsWith(`${ORIGIN}/`));
    if (urls.length === 0) {
      console.error('[indexnow] live sitemap yielded no URLs on our origin; refusing');
      process.exit(1);
    }
    if (urls.length > MAX_URLS_PER_REQUEST) {
      // Silently truncating would leave the tail of the sitemap permanently
      // unannounced, which is the bug this mode exists to fix.
      console.error(
        `[indexnow] ${urls.length} URLs exceeds the ${MAX_URLS_PER_REQUEST} per-request ` +
          'ceiling; batching is not implemented because the site is nowhere near it'
      );
      process.exit(1);
    }

    if (dryRun) {
      console.log(`[indexnow] DRY RUN: would backfill ${urls.length} URL(s)`);
    } else {
      const status = await submit(urls, key);
      console.log(`[indexnow] backfilled ${urls.length} URL(s), HTTP ${status}`);
    }
    for (const url of urls.slice(0, 20)) console.log(`  + ${url}`);
    if (urls.length > 20) console.log(`  … and ${urls.length - 20} more`);
    return;
  }

  const before = readSnapshot(file);
  if (!before) {
    // No baseline means we cannot tell new from existing. Submitting the whole
    // sitemap on that guess is worse than submitting nothing: the next deploy
    // has a baseline and picks up anything genuinely new.
    console.log(`[indexnow] no snapshot at ${file}; nothing to compare, skipping`);
    return;
  }

  const key = readKey();
  if (!key) {
    console.log('[indexnow] no key file in public/ whose contents match its name, skipping');
    return;
  }

  const after = await liveSitemapUrls();
  const added = after.filter((url) => !before.has(url) && url.startsWith(`${ORIGIN}/`));

  if (added.length === 0) {
    console.log(`[indexnow] no new URLs (${after.length} live), nothing to submit`);
    return;
  }

  const limit = sanityLimit(after.length);
  if (added.length > limit) {
    console.error(
      `[indexnow] ${added.length} new URLs of ${after.length} live exceeds the ` +
        `${limit} sanity limit — the snapshot is probably stale or empty. ` +
        'Submitting nothing.'
    );
    process.exit(1);
  }

  if (dryRun) {
    console.log(`[indexnow] DRY RUN: would submit ${added.length} URL(s)`);
  } else {
    const status = await submit(added, key);
    console.log(`[indexnow] submitted ${added.length} URL(s), HTTP ${status}`);
  }
  for (const url of added.slice(0, 20)) console.log(`  + ${url}`);
  if (added.length > 20) console.log(`  … and ${added.length - 20} more`);
}

main().catch((error) => {
  console.error(`[indexnow] ${error.message}`);

  // A hand-run backfill has a human reading the exit code, and it is the one
  // mode no later deploy retries. Everything else must never fail the deploy:
  // the pages are live either way, IndexNow only changes how soon Bing hears
  // about them, and the next deploy that adds a page will submit it.
  if (process.argv.includes('--backfill')) process.exit(1);
  process.exit(0);
});
