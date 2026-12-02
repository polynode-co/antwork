/**
 * Antwork's Terraform lives in a separate, private repository, not in this one
 * (#2853). A few tests check that the app and its infrastructure agree (Stripe
 * prices, cron metrics, the worker queue, publish deadlines). They find that
 * checkout beside this one (any sibling directory holding `apps/antwork/app`),
 * or at ANTWORK_INFRA_DIR, and skip where it isn't there (a public clone,
 * Cloud Build).
 */
import { existsSync, readdirSync, readFileSync } from 'fs'
import { dirname, join, resolve } from 'path'

function findInfraDir(): string | null {
  const fromEnv = process.env.ANTWORK_INFRA_DIR
  if (fromEnv) return existsSync(join(fromEnv, 'app')) ? fromEnv : null
  // Walk up from the checkout (worktrees sit a few levels below it).
  let dir = resolve(process.cwd())
  for (let i = 0; i < 6; i++) {
    const siblings = join(dir, '..')
    let names: string[] = []
    try {
      names = readdirSync(siblings)
    } catch {
      // error-reporting: log-only — an unreadable directory is just not where the checkout is.
      names = []
    }
    for (const name of names) {
      const candidate = join(siblings, name, 'apps', 'antwork')
      if (existsSync(join(candidate, 'app'))) return candidate
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return null
}

export const INFRA_DIR = findInfraDir()
export const HAS_INFRA = INFRA_DIR !== null

/** A file under the infrastructure checkout's `apps/antwork`, e.g. `app/stripe.tf`; '' when absent. */
export function readInfra(rel: string): string {
  return INFRA_DIR ? readFileSync(join(INFRA_DIR, rel), 'utf8') : ''
}

/** `it` when the infrastructure checkout is present, `it.skip` otherwise. */
export const itInfra: jest.It = HAS_INFRA ? it : it.skip
/** `describe` when the infrastructure checkout is present, `describe.skip` otherwise. */
export const describeInfra: jest.Describe = HAS_INFRA ? describe : describe.skip
