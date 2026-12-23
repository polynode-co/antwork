#!/usr/bin/env node

/**
 * Meta user-data-deletion list: what Antwork holds for each id, and its removal.
 *
 * Meta's app dashboard offers a file of app-scoped user ids whose owners asked
 * for their data to be deleted. This reads that file and reports, per id, the
 * records Antwork holds. It reads only, unless `--apply` is passed.
 *
 * Usage:
 *   node scripts/meta-deletion-check.mjs <ids.csv|txt> --project <gcp-project>
 *   node scripts/meta-deletion-check.mjs <ids.csv|txt> --project <gcp-project> --apply --confirm <gcp-project>
 *
 * Options:
 *   --project <id>   Firebase project to read (required; never taken from the environment).
 *   --bucket <name>  Storage bucket (default `<project>.firebasestorage.app`).
 *   --show-ids       Print the ids in full. Off by default: the report masks them.
 *   --posts delete   With --apply, also delete the connection's posts and their
 *                    metric snapshots. Default `keep`: the posts stay, unlinked.
 *   --apply          Delete. Needs `--confirm <project>` repeated by hand.
 *
 * Credentials are Application Default Credentials
 * (`gcloud auth application-default login`).
 *
 * How an id is matched, on `social_accounts` (connected or disconnected: a
 * disconnect keeps the document and only drops its tokens):
 *   - `appScopedUserId`: what Facebook Login, Instagram Login and Threads store
 *     for the person who connected. One Facebook user can be behind many Pages.
 *   - `accountId`: the Page / Instagram / Threads id, for connections saved
 *     before `appScopedUserId` existed.
 *   - `facebookPageId`: an Instagram account connected through a Page.
 * and on `oauth_sessions` (the account picker's short-lived state, which holds
 * tokens) and `dataDeletionRequests`.
 *
 * What `--apply` removes for each matched connection:
 *   social_accounts/{id}                      the connection, tokens, ids, name, handle
 *   account_recent_posts/{id}                 cached posts read back from the network
 *   account_draft_posts/{id}                  the same, for drafting
 *   account_metric_snapshots (accountId)      daily follower readings
 *   comment_cache (accountId)                 cached comments, other people's included
 *   gs://…/social-profiles/{ws}/{platform}-{accountId}.jpg   the profile picture
 *   oauth_sessions that carry the id
 * and with `--posts delete`: posts (accountId), post_metric_snapshots (postId),
 * comment_cache/{postId}.
 * It then stamps `workspaces/{ws}.connectionsModifiedAt` and writes one
 * `dataDeletionRequests` record holding a SHA-256 of the id, never the id.
 *
 * What it leaves, by design:
 *   - Posts (default). They are the workspace's own writing; with the
 *     connection gone nothing on them resolves to a person on Meta. A post
 *     still scheduled on a matched connection stops --apply: disconnect the
 *     account in the app first (that cancels its Cloud Tasks), or pass
 *     `--posts delete`.
 *   - The Stripe quantity. `cron/billing-reconcile` recounts billable accounts
 *     nightly, so a removed paid connection is given back on its next run.
 *   - Cloud Logging and backups, which age out on their own retention.
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

const META_PLATFORMS = ['facebook', 'instagram', 'threads'];
const ACCOUNT_KEYED_CACHES = ['account_recent_posts', 'account_draft_posts'];
const MATCH_FIELDS = ['appScopedUserId', 'accountId', 'facebookPageId'];
const BATCH = 400;

function parseArgs(argv) {
  const out = { file: null, project: null, bucket: null, showIds: false, apply: false, confirm: null, posts: 'keep' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--project') out.project = argv[++i];
    else if (a === '--bucket') out.bucket = argv[++i];
    else if (a === '--confirm') out.confirm = argv[++i];
    else if (a === '--posts') out.posts = argv[++i];
    else if (a === '--show-ids') out.showIds = true;
    else if (a === '--apply') out.apply = true;
    else if (a.startsWith('--')) fail(`Unknown option ${a}`);
    else if (!out.file) out.file = a;
    else fail(`Unexpected argument ${a}`);
  }
  return out;
}

function fail(message) {
  console.error(`Error: ${message}`);
  console.error('Usage: node scripts/meta-deletion-check.mjs <ids.csv|txt> --project <gcp-project> [--show-ids] [--apply --confirm <gcp-project>] [--posts keep|delete]');
  process.exit(1);
}

/** Ids from Meta's file: one per line or comma-separated, an optional header, an optional BOM. */
function parseIds(text) {
  const seen = new Set();
  for (const token of text.replace(/^\uFEFF/, '').split(/[\s,;]+/)) {
    const id = token.replace(/^["']|["']$/g, '').trim();
    if (/^\d{5,25}$/.test(id)) seen.add(id);
  }
  return [...seen];
}

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

async function deleteRefs(db, refs) {
  for (let i = 0; i < refs.length; i += BATCH) {
    const batch = db.batch();
    for (const ref of refs.slice(i, i + BATCH)) batch.delete(ref);
    await batch.commit();
  }
}

/** Everything Antwork holds for one id. Reads only. */
async function findRecords(db, bucket, id) {
  const accounts = new Map();
  for (const field of MATCH_FIELDS) {
    const snap = await db.collection('social_accounts').where(field, '==', id).get();
    for (const doc of snap.docs) {
      if (!META_PLATFORMS.includes(doc.get('platform'))) continue;
      const entry = accounts.get(doc.id) ?? { doc, matchedBy: [] };
      entry.matchedBy.push(field);
      accounts.set(doc.id, entry);
    }
  }

  // The picker's sessions nest the id inside `accounts[]`, which no query
  // reaches, so the Meta ones are read whole. They live ten minutes by design.
  const sessions = [];
  const sessionSnap = await db.collection('oauth_sessions').where('platform', 'in', META_PLATFORMS).get();
  for (const doc of sessionSnap.docs) {
    if (JSON.stringify(doc.data()).includes(`"${id}"`)) sessions.push(doc.ref);
  }

  const requests = [];
  const requestSnap = await db.collection('dataDeletionRequests').where('platformUserId', '==', id).get();
  for (const doc of requestSnap.docs) requests.push({ id: doc.id, status: doc.get('status') });

  const connections = [];
  for (const { doc, matchedBy } of accounts.values()) {
    const data = doc.data();
    const caches = [];
    for (const name of ACCOUNT_KEYED_CACHES) {
      const ref = db.collection(name).doc(doc.id);
      if ((await ref.get()).exists) caches.push(ref);
    }
    const followerSnaps = await db.collection('account_metric_snapshots').where('accountId', '==', doc.id).select().get();
    const commentCaches = await db.collection('comment_cache').where('accountId', '==', doc.id).select().get();
    const posts = await db.collection('posts').where('accountId', '==', doc.id).select('status').get();
    const byStatus = {};
    for (const post of posts.docs) {
      const status = post.get('status') ?? 'unknown';
      byStatus[status] = (byStatus[status] ?? 0) + 1;
    }
    let picture = null;
    if (data.workspaceId && data.accountId) {
      const file = bucket.file(`social-profiles/${data.workspaceId}/${data.platform}-${data.accountId}.jpg`);
      const [exists] = await file.exists();
      if (exists) picture = file;
    }
    connections.push({
      ref: doc.ref,
      matchedBy,
      platform: data.platform,
      workspaceId: data.workspaceId ?? null,
      ownerId: data.ownerId ?? null,
      isActive: data.isActive === true,
      billingState: data.billingState ?? null,
      hasTokens: Boolean(data.accessToken || data.mainAccessToken || data.refreshToken),
      caches,
      followerSnaps: followerSnaps.docs.map((d) => d.ref),
      commentCaches: commentCaches.docs.map((d) => d.ref),
      posts: posts.docs.map((d) => d.ref),
      postsByStatus: byStatus,
      picture,
    });
  }
  return { connections, sessions, requests };
}

function printReport(label, found, postsMode) {
  const { connections, sessions, requests } = found;
  if (connections.length === 0 && sessions.length === 0) {
    console.log(`${label}: no record.` + (requests.length ? ` (${requests.length} earlier deletion request(s) on file)` : ''));
    return;
  }
  console.log(`${label}: ${connections.length} connection(s), ${sessions.length} picker session(s)`);
  for (const c of connections) {
    console.log(`  social_accounts/${c.ref.id}  ${c.platform}  matched by ${c.matchedBy.join('+')}`);
    console.log(`    workspace ${c.workspaceId}  owner ${c.ownerId}`);
    console.log(`    active ${c.isActive}  billingState ${c.billingState}  tokens stored ${c.hasTokens}`);
    console.log(`    would delete: the connection, ${c.caches.length} post cache(s), ${c.followerSnaps.length} follower snapshot(s), ${c.commentCaches.length} comment cache(s), profile picture ${c.picture ? 'yes' : 'none'}`);
    const statuses = Object.entries(c.postsByStatus).map(([s, n]) => `${n} ${s}`).join(', ') || 'none';
    console.log(`    posts on it: ${statuses}  (${postsMode === 'delete' ? 'would delete, with their metric snapshots' : 'kept, unlinked'})`);
  }
  for (const ref of sessions) console.log(`  oauth_sessions/${ref.id}  would delete`);
  for (const r of requests) console.log(`  dataDeletionRequests/${r.id}  status ${r.status}  (kept)`);
}

async function applyDeletion(db, id, found, postsMode) {
  const scheduled = found.connections.filter((c) => (c.postsByStatus.scheduled ?? 0) > 0);
  if (scheduled.length > 0 && postsMode !== 'delete') {
    throw new Error(
      `${scheduled.length} matched connection(s) still have scheduled posts. Disconnect the account in the app first (it cancels their Cloud Tasks), or pass --posts delete.`,
    );
  }

  let deletedDocs = 0;
  for (const c of found.connections) {
    const refs = [...c.caches, ...c.followerSnaps, ...c.commentCaches];
    if (postsMode === 'delete') {
      for (const post of c.posts) {
        const snaps = await db.collection('post_metric_snapshots').where('postId', '==', post.id).select().get();
        refs.push(...snaps.docs.map((d) => d.ref), db.collection('comment_cache').doc(post.id), post);
      }
    }
    refs.push(c.ref);
    await deleteRefs(db, refs);
    deletedDocs += refs.length;
    if (c.picture) await c.picture.delete({ ignoreNotFound: true });
    if (c.workspaceId) {
      const workspace = db.collection('workspaces').doc(c.workspaceId);
      if ((await workspace.get()).exists) await workspace.update({ connectionsModifiedAt: Timestamp.now() });
    }
  }
  await deleteRefs(db, found.sessions);
  deletedDocs += found.sessions.length;

  // The record that the request was honoured. A hash, so the id itself is gone.
  const code = `meta_list_${sha256(id).slice(0, 24)}`;
  await db.collection('dataDeletionRequests').doc(code).set({
    confirmationCode: code,
    source: 'meta-user-id-list',
    platformUserIdSha256: sha256(id),
    requestedAt: Timestamp.now(),
    completedAt: Timestamp.now(),
    status: 'completed',
    deletedAccountsCount: found.connections.length,
    deletedPlatforms: [...new Set(found.connections.map((c) => c.platform))],
    deletedOAuthSessionsCount: found.sessions.length,
    postsDeleted: postsMode === 'delete',
  });
  return { deletedDocs, code };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.file) fail('The id file is required.');
  if (!args.project) fail('--project is required.');
  if (!['keep', 'delete'].includes(args.posts)) fail('--posts takes keep or delete.');
  if (args.apply && args.confirm !== args.project) {
    fail(`--apply deletes from ${args.project}. Repeat the project to confirm: --confirm ${args.project}`);
  }

  const ids = parseIds(readFileSync(args.file, 'utf8'));
  if (ids.length === 0) fail('No ids found in the file.');

  const app = initializeApp({
    credential: applicationDefault(),
    projectId: args.project,
    storageBucket: args.bucket ?? `${args.project}.firebasestorage.app`,
  });
  const db = getFirestore(app);
  const bucket = getStorage(app).bucket();

  console.log(`${ids.length} id(s) from the file, project ${args.project}, ${args.apply ? 'APPLY' : 'read-only'}\n`);

  let matched = 0;
  for (const [index, id] of ids.entries()) {
    const label = args.showIds ? `id ${id}` : `id #${index + 1} (…${id.slice(-4)})`;
    const found = await findRecords(db, bucket, id);
    printReport(label, found, args.posts);
    const hasData = found.connections.length > 0 || found.sessions.length > 0;
    if (hasData) matched += 1;
    if (args.apply && hasData) {
      const { deletedDocs, code } = await applyDeletion(db, id, found, args.posts);
      console.log(`  DELETED ${deletedDocs} document(s). Record: dataDeletionRequests/${code}`);
    }
  }

  console.log(`\n${matched} of ${ids.length} id(s) match Antwork records.`);
  if (!args.apply && matched > 0) console.log('Nothing was changed. Re-run with --apply --confirm <project> to delete.');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
