/**
 * Every `accountType` a connect writes has a label on the account page in
 * every locale (#3016: Telegram groups showed the raw key
 * `socials.accountDetail.accountType.group`).
 */
import { readFileSync, readdirSync, statSync } from 'fs'
import { join } from 'path'

const ROOT = join(__dirname, '../..')

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : []
  })
}

/** The literal types the connect routes and platform libs store. */
function writtenTypes(): Set<string> {
  const types = new Set<string>()
  for (const file of [...files(join(ROOT, 'src/app/api/socials')), ...files(join(ROOT, 'src/lib/platforms'))]) {
    const source = readFileSync(file, 'utf8')
    for (const m of source.matchAll(/accountType:\s*'([a-z_]+)'/g)) types.add(m[1])
    // `accountType: cond ? 'group' : 'channel'`
    for (const m of source.matchAll(/accountType:[^,\n]*\?\s*'([a-z_]+)'\s*:\s*'([a-z_]+)'/g)) {
      types.add(m[1])
      types.add(m[2])
    }
  }
  return types
}

describe('account type labels', () => {
  const types = [...writtenTypes()]

  it('finds the types the connects write', () => {
    expect(types).toEqual(expect.arrayContaining(['personal', 'page', 'organization', 'business', 'channel', 'group']))
  })

  it.each(['en', 'es'])('labels each of them in %s', (locale) => {
    const messages = JSON.parse(readFileSync(join(ROOT, `src/messages/${locale}.json`), 'utf8'))
    const labels = messages.socials.accountDetail.accountType as Record<string, string>
    for (const type of types) expect([type, labels[type]]).toEqual([type, expect.any(String)])
  })
})
