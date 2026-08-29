import { readFileSync } from 'fs'
import { join } from 'path'
import { CLI_VERSION } from '@/lib/cli-version'

const CLI_PACKAGE = JSON.parse(
  readFileSync(join(process.cwd(), 'packages/cli/package.json'), 'utf8')
) as { version: string }

const CLI_PAGE = readFileSync(
  join(process.cwd(), 'src/app/[locale]/(public)/docs/cli/page.tsx'),
  'utf8'
)

describe('the CLI version on the docs page', () => {
  it('matches what packages/cli actually publishes', () => {
    expect(CLI_VERSION).toBe(CLI_PACKAGE.version)
  })

  // The page imported `packages/cli/package.json` directly. `.dockerignore`
  // excludes `packages`, so it resolved everywhere except inside the image —
  // Turbopack failed to resolve it, `build-app` exited 1, and dev and prd both
  // stopped at the build with nothing deployed. Nothing under src/ may reach
  // outside the Docker build context for a value it needs at build time.
  it('is not read across the Docker build context boundary', () => {
    expect(CLI_PAGE).not.toContain('packages/cli/package.json')
  })
})
