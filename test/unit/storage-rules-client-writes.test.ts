/**
 * Public prefixes grant `get`, never `read` or `list`: `read` includes `list`,
 * and one file's URL would then let anyone list and download the rest of the
 * folder. The emulator suite (test/rules/storage-rules.test.ts) checks the
 * same against the rules engine; this one runs in every `npm test`.
 *
 * #3641: no client writes Storage directly. Workspace uploads go through
 * signed URLs minted by the server, which checks type and size; every other
 * prefix is written by the server only. A rule that lets a client write again
 * would accept any type and any size, so every write rule is `if false`.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const rules = readFileSync(join(__dirname, '../../storage.rules'), 'utf8')
  .split('\n')
  .map((line) => line.replace(/\/\/.*$/, ''))
  .join('\n')

describe('storage.rules', () => {
  const allows = [...rules.matchAll(/allow\s+([a-z,\s]+?)\s*:\s*if\s+([^;]+);/g)].map((m) => ({
    methods: m[1].split(',').map((s) => s.trim()),
    condition: m[2].trim(),
  }))

  it('has rules to check', () => {
    expect(allows.length).toBeGreaterThan(5)
  })

  it('lets no client write, create, update or delete anything', () => {
    const writable = allows.filter(
      (a) =>
        a.methods.some((m) => ['write', 'create', 'update', 'delete'].includes(m)) &&
        a.condition !== 'false',
    )
    expect(writable).toEqual([])
  })

  it('lets nobody signed out list anything', () => {
    const publicListing = allows.filter(
      (a) => a.methods.some((m) => ['read', 'list'].includes(m)) && a.condition === 'true',
    )
    expect(publicListing).toEqual([])
  })

  it('keeps the public prefixes fetchable by path', () => {
    const publicGets = allows.filter((a) => a.methods.includes('get') && a.condition === 'true')
    expect(publicGets.length).toBe(4)
  })

  it('lets a signed-in user fetch only their own user-scoped files, never list them', () => {
    for (const prefix of ['/posts/{userId}/{fileName}', '/users/{userId}/profile/{fileName}']) {
      const opening = `match ${prefix} {`
      const start = rules.indexOf(opening)
      expect(start).toBeGreaterThanOrEqual(0)
      const body = rules.slice(start + opening.length, rules.indexOf('}', start + opening.length))
      expect(body).toMatch(/allow get: if isOwner\(userId\);/)
      expect(body).not.toMatch(/allow (read|list)/)
    }
  })

  it('keeps the legacy post and profile prefixes closed to client writes', () => {
    for (const prefix of ['/posts/{userId}/{fileName}', '/users/{userId}/profile/{fileName}']) {
      const opening = `match ${prefix} {`
      const start = rules.indexOf(opening)
      expect(start).toBeGreaterThanOrEqual(0)
      const body = rules.slice(start + opening.length, rules.indexOf('}', start + opening.length))
      expect(body).toMatch(/allow write, delete: if false;/)
    }
  })
})
