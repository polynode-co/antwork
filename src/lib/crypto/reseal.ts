import { FieldPath, type Firestore, type DocumentSnapshot } from 'firebase-admin/firestore';
import { currentKeyId, openLabelled, sealLabelled, sealedKeyId } from './sealed';

/**
 * Move every stored sealed value onto the current key (`sealed.ts`), so an
 * old data key, or `MCP_CONNECT_SECRET` for legacy values, can be retired.
 * Run by `scripts/ops/reseal-secrets.mjs`.
 *
 * - Idempotent and resumable: a value already under the current key is left
 *   alone, so a second run (or one after a crash) only finishes the rest.
 * - Dry run counts and writes nothing.
 * - Each write is conditional on the document not having changed since it was
 *   read; a lost race is counted and picked up by the next run.
 * - Never returns or logs a value: only counts and document ids.
 */

export interface ResealTarget {
  collection: string;
  /** Dotted path of the sealed field. */
  field: string;
  label: string;
}

/** Every sealed value Antwork stores. A new one belongs here too. */
export const RESEAL_TARGETS: readonly ResealTarget[] = [
  { collection: 'slack_connections', field: 'secretSealed', label: 'slack-secret' },
  { collection: 'webhook_endpoints', field: 'secretSealed', label: 'webhook-secret' },
  { collection: 'client_links', field: 'tokenCipher', label: 'client-link-token' },
  { collection: 'routines', field: 'trigger.tokenSealed', label: 'routine-trigger' },
  { collection: 'mcp_event_subscriptions', field: 'secretSealed', label: 'mcp-event-secret' },
  // Sealed and opened by the agent service (`agent-service/app/relay/sealed.py`,
  // the same format), which therefore needs the same DATA_ENCRYPTION_KEYS.
  { collection: 'self_hosted_connections', field: 'sealedKey', label: 'self-hosted-api-key' },
];

export interface ResealCounts {
  collection: string;
  field: string;
  scanned: number;
  /** Already under the current key. */
  current: number;
  /** Moved (or, in a dry run, would be moved) onto the current key. */
  resealed: number;
  /** No configured key opens it: its owner has to set it up again. */
  unreadable: number;
  /** Changed between read and write; the next run retries it. */
  raced: number;
  /** Ids of the unreadable documents, for follow-up. Never values. */
  unreadableIds: string[];
}

export interface ResealOptions {
  dryRun: boolean;
  batchSize?: number;
  /** Progress line per batch; the caller prints it. */
  onBatch?: (counts: ResealCounts) => void;
}

function valueAt(doc: DocumentSnapshot, field: string): unknown {
  let value: unknown = doc.data();
  for (const part of field.split('.')) {
    value = value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined;
  }
  return value;
}

export async function resealTarget(db: Firestore, target: ResealTarget, options: ResealOptions): Promise<ResealCounts> {
  const current = currentKeyId();
  if (!current) throw new Error('No encryption key is configured (DATA_ENCRYPTION_KEYS or MCP_CONNECT_SECRET).');
  const counts: ResealCounts = {
    collection: target.collection,
    field: target.field,
    scanned: 0,
    current: 0,
    resealed: 0,
    unreadable: 0,
    raced: 0,
    unreadableIds: [],
  };
  const size = options.batchSize ?? 200;
  let after: string | null = null;
  for (;;) {
    let query = db.collection(target.collection).orderBy(FieldPath.documentId()).limit(size);
    if (after) query = query.startAfter(after);
    const page = await query.get();
    if (page.empty) break;
    for (const doc of page.docs) {
      const sealed = valueAt(doc, target.field);
      const keyId = sealedKeyId(sealed);
      if (keyId === null) continue;
      counts.scanned++;
      if (keyId === current) {
        counts.current++;
        continue;
      }
      const plain = openLabelled(target.label, sealed);
      if (plain === null) {
        counts.unreadable++;
        counts.unreadableIds.push(doc.id);
        continue;
      }
      if (options.dryRun) {
        counts.resealed++;
        continue;
      }
      const next = sealLabelled(target.label, plain);
      if (!next) throw new Error('Sealing failed: no key configured.');
      try {
        await doc.ref.update({ [target.field]: next }, { lastUpdateTime: doc.updateTime });
        counts.resealed++;
      } catch (error) {
        // error-reporting: log-only — a write that lost a race (the doc changed after the read); the next run retries it
        console.warn(`[reseal] ${target.collection}/${doc.id} changed during the run:`, error instanceof Error ? error.message : error);
        counts.raced++;
      }
    }
    after = page.docs[page.docs.length - 1].id;
    options.onBatch?.(counts);
    if (page.size < size) break;
  }
  return counts;
}

export async function resealAll(db: Firestore, options: ResealOptions, targets: readonly ResealTarget[] = RESEAL_TARGETS): Promise<ResealCounts[]> {
  const out: ResealCounts[] = [];
  for (const target of targets) out.push(await resealTarget(db, target, options));
  return out;
}
