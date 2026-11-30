/**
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
