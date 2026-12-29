import { FieldValue, Timestamp } from 'firebase-admin/firestore'

/**
 * A small in-memory stand-in for the Admin SDK's Firestore: collections of
 * documents with get / set (merge) / update (dotted paths) / delete and
 * subcollections (stored under `parent/id/name`), queries with
 * `where` (==, in, array-contains, <, <=, >, >=), `orderBy`, `limit` and `select`, a `batch`
 * and a `runTransaction` that runs once, one at a time, as if each saw the
 * others' writes. A filter field may be a dotted path. Enough for unit tests of
 * code that reads and writes a few collections; not a full emulator.
 */

type Json = Record<string, unknown>

const comparable = (v: unknown): unknown => (v instanceof Timestamp ? v.toMillis() : v instanceof Date ? v.getTime() : v)

function matches(value: unknown, op: string, target: unknown): boolean {
  const a = comparable(value) as number | string
  const b = comparable(target) as number | string
  switch (op) {
    case '==':
      return a === b
    case 'in':
      return (target as unknown[]).includes(value)
    case 'array-contains':
      return Array.isArray(value) && value.includes(target)
    case '<':
      return a !== undefined && a !== null && a < b
    case '<=':
      return a !== undefined && a !== null && a <= b
    case '>':
      return a !== undefined && a !== null && a > b
    case '>=':
      return a !== undefined && a !== null && a >= b
    default:
      throw new Error(`memory-firestore: unsupported operator ${op}`)
  }
}

/** The value at a dotted path. */
const at = (doc: Json, path: string): unknown =>
  path.split('.').reduce<unknown>((value, key) => (value as Json | undefined)?.[key], doc)

export class MemoryFirestore {
  private lastTransaction: Promise<unknown> = Promise.resolve()

  readonly data = new Map<string, Map<string, Json>>()

  private col(name: string): Map<string, Json> {
    if (!this.data.has(name)) this.data.set(name, new Map())
    return this.data.get(name)!
  }

  seed(collection: string, id: string, doc: Json): void {
    this.col(collection).set(id, { ...doc })
  }

  read(collection: string, id: string): Json | undefined {
    return this.col(collection).get(id)
  }

  collection(name: string) {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const db = this
    const docRef = (id: string) => {
      const ref = {
        id,
        async get() {
          const d = db.col(name).get(id)
          return { id, exists: !!d, ref, data: () => (d ? { ...d } : undefined), get: (k: string) => d?.[k] }
        },
        async set(doc: Json, opts?: { merge?: boolean }) {
          const prev = db.col(name).get(id)
          db.col(name).set(id, opts?.merge && prev ? { ...prev, ...doc } : { ...doc })
        },
        async update(patch: Json) {
          const prev = db.col(name).get(id)
          if (!prev) throw new Error(`memory-firestore: no document ${name}/${id}`)
          const next: Json = { ...prev }
          for (const [key, value] of Object.entries(patch)) {
            // `a.b.c` reaches into nested maps, copied on the way down.
            const path = key.split('.')
            const field = path.pop()!
            let target = next
            for (const step of path) {
              target[step] = { ...(target[step] as Json | undefined) }
              target = target[step] as Json
            }
            // `FieldValue.delete()` removes the field, as the real store does.
            if (value instanceof FieldValue && value.isEqual(FieldValue.delete())) delete target[field]
            else target[field] = value
          }
          db.col(name).set(id, next)
        },
        async delete() {
          db.col(name).delete(id)
        },
        collection: (sub: string): ReturnType<MemoryFirestore['collection']> => db.collection(`${name}/${id}/${sub}`),
      }
      return ref
    }
    const query = (filters: Array<[string, string, unknown]>, order: [string, 'asc' | 'desc'] | null, max: number | null) => ({
      where: (field: string, op: string, value: unknown) => query([...filters, [field, op, value]], order, max),
      orderBy: (field: string, dir: 'asc' | 'desc' = 'asc') => query(filters, [field, dir], max),
      limit: (n: number) => query(filters, order, n),
      /** Field masks only trim the payload; the documents returned are the same. */
      select: () => query(filters, order, max),
      async get() {
        let rows = [...db.col(name).entries()].filter(([, d]) => filters.every(([f, op, v]) => matches(at(d, f), op, v)))
        if (order) {
          const [f, dir] = order
          rows.sort((x, y) => {
            const a = comparable(x[1][f]) as number
            const b = comparable(y[1][f]) as number
            return dir === 'asc' ? a - b : b - a
          })
        }
        if (max !== null) rows = rows.slice(0, max)
        const docs = rows.map(([id, d]) => ({ id, ref: docRef(id), data: () => ({ ...d }), get: (k: string) => d[k] }))
        return { docs, size: docs.length, empty: docs.length === 0 }
      },
    })
    return { doc: docRef, ...query([], null, null) }
  }

  batch() {
    const pending: Array<() => Promise<void>> = []
    return {
      delete: (ref: { delete: () => Promise<void> }) => {
        pending.push(() => ref.delete())
      },
      update: (ref: { update: (patch: Json) => Promise<void> }, patch: Json) => {
        pending.push(() => ref.update(patch))
      },
      set: (ref: { set: (doc: Json) => Promise<void> }, doc: Json) => {
        pending.push(() => ref.set(doc))
      },
      commit: async () => {
        for (const run of pending) await run()
      },
    }
  }

  async runTransaction<T>(run: (tx: unknown) => Promise<T>): Promise<T> {
    const turn = this.lastTransaction.then(async () => {
      const batch = this.batch()
      const result = await run({ ...batch, get: (ref: { get: () => Promise<unknown> }) => ref.get() })
      await batch.commit()
      return result
    })
    // error-reporting: log-only — the caller gets the failure; the queue only waits its turn.
    this.lastTransaction = turn.catch(() => undefined)
    return turn
  }
}
