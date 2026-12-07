import { Timestamp } from 'firebase-admin/firestore'

/**
 * An in-memory Firestore for the partner program's tests (#3401): documents
 * with a create time, dotted-path `where('a.b', '==', v)`, `add`, auto ids,
 * `FieldValue.increment` (as `{ __increment: n }`, see the mock in each test)
 * and transactions that read and write the same store. Writes inside a
 * transaction apply at once, which is enough for tests that run one at a time.
 */

type Json = Record<string, unknown>

const at = (doc: Json | undefined, path: string): unknown =>
  path.split('.').reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as Json)[k] : undefined), doc)

const comparable = (v: unknown) => (v instanceof Timestamp ? v.toMillis() : v)

function applyPatch(prev: Json, patch: Json): Json {
  const next = { ...prev }
  for (const [k, v] of Object.entries(patch)) {
    if (v && typeof v === 'object' && '__increment' in (v as Json)) {
      next[k] = ((next[k] as number) ?? 0) + ((v as Json).__increment as number)
    } else {
      next[k] = v
    }
  }
  return next
}

export class PartnerFirestore {
  readonly data = new Map<string, Map<string, Json>>()
  readonly created = new Map<string, number>()
  private nextId = 0

  private col(name: string): Map<string, Json> {
    if (!this.data.has(name)) this.data.set(name, new Map())
    return this.data.get(name)!
  }

  seed(collection: string, id: string, doc: Json, createdAtMs = Date.now()): void {
    this.col(collection).set(id, { ...doc })
    this.created.set(`${collection}/${id}`, createdAtMs)
  }

  read(collection: string, id: string): Json | undefined {
    return this.col(collection).get(id)
  }

  all(collection: string): Array<[string, Json]> {
    return [...this.col(collection).entries()]
  }

  collection(name: string) {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const db = this
    const docRef = (id: string = `auto${++db.nextId}`) => {
      const ref = {
        id,
        __query: false as const,
        async get() {
          const d = db.col(name).get(id)
          const created = db.created.get(`${name}/${id}`)
          return {
            id,
            ref,
            exists: !!d,
            data: () => (d ? { ...d } : undefined),
            get: (k: string) => at(d, k),
            createTime: d && created !== undefined ? Timestamp.fromMillis(created) : undefined,
          }
        },
        async set(doc: Json, opts?: { merge?: boolean }) {
          const prev = db.col(name).get(id)
          if (!prev) db.created.set(`${name}/${id}`, Date.now())
          db.col(name).set(id, opts?.merge && prev ? applyPatch(prev, doc) : { ...doc })
        },
        async create(doc: Json) {
          if (db.col(name).has(id)) throw new Error(`partner-firestore: ${name}/${id} already exists`)
          await ref.set(doc)
        },
        async update(patch: Json) {
          const prev = db.col(name).get(id)
          if (!prev) throw new Error(`partner-firestore: no document ${name}/${id}`)
          db.col(name).set(id, applyPatch(prev, patch))
        },
      }
      return ref
    }
    const query = (filters: Array<[string, unknown]>, max: number | null) => ({
      __query: true as const,
      where: (field: string, op: string, value: unknown) => {
        if (op !== '==') throw new Error(`partner-firestore: unsupported operator ${op}`)
        return query([...filters, [field, value]], max)
      },
      orderBy: () => query(filters, max),
      limit: (n: number) => query(filters, n),
      async get() {
        let rows = [...db.col(name).entries()].filter(([, d]) => filters.every(([f, v]) => comparable(at(d, f)) === comparable(v)))
        if (max !== null) rows = rows.slice(0, max)
        const docs = rows.map(([id, d]) => ({ id, ref: docRef(id), data: () => ({ ...d }), get: (k: string) => at(d, k) }))
        return { docs, size: docs.length, empty: docs.length === 0 }
      },
    })
    return {
      doc: docRef,
      async add(doc: Json) {
        const ref = docRef()
        await ref.set(doc)
        return ref
      },
      ...query([], null),
    }
  }

  /** A write batch: its writes wait for `commit`, then apply in order. */
  batch() {
    const writes: Array<() => Promise<void>> = []
    return {
      create: (ref: { create: (d: Json) => Promise<void> }, doc: Json) => void writes.push(() => ref.create(doc)),
      set: (ref: { set: (d: Json, o?: { merge?: boolean }) => Promise<void> }, doc: Json, opts?: { merge?: boolean }) =>
        void writes.push(() => ref.set(doc, opts)),
      update: (ref: { update: (d: Json) => Promise<void> }, patch: Json) => void writes.push(() => ref.update(patch)),
      async commit() {
        for (const write of writes) await write()
      },
    }
  }

  async runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
    const tx = {
      get: (target: { get: () => Promise<unknown> }) => target.get(),
      set: (ref: { set: (d: Json, o?: { merge?: boolean }) => Promise<void> }, doc: Json, opts?: { merge?: boolean }) =>
        void ref.set(doc, opts),
      update: (ref: { update: (d: Json) => Promise<void> }, patch: Json) => void ref.update(patch),
    }
    return fn(tx)
  }
}
