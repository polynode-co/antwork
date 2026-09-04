import fs from 'node:fs'
import path from 'node:path'

/**
 * `/demo.mp4` and the landing page's own `<video>` must point at the same cut.
 *
 * The redirect lives in next.config.mjs, which cannot import the TypeScript
 * module the player reads, so the storage object's name is written twice. This
 * is what stops the two from drifting: re-cut the video, change one, and this
 * fails until the other follows.
 *
 * It matters because the failure is otherwise silent and public. The alias is
 * the URL handed to press kits and directories, and it would keep serving last
 * month's video from someone else's page while the site itself played the new
 * one.
 */
const root = path.resolve(__dirname, '../..')

function read(file: string): string {
  return fs.readFileSync(path.join(root, file), 'utf8')
}

/** The `landing%2F...mp4` object name, however the file spells the URL. */
function objectName(source: string, label: string): string {
  const match = source.match(/landing%2F[\w.-]+\.mp4/)
  if (!match) throw new Error(`no landing video object found in ${label}`)
  return match[0]
}

describe('the public demo video link', () => {
  const config = read('next.config.mjs')
  const module_ = read('src/components/landing/ai-native/demo-video.ts')

  it('redirects /demo.mp4 at the same object the player plays', () => {
    expect(objectName(config, 'next.config.mjs')).toBe(objectName(module_, 'demo-video.ts'))
  })

  it('serves the alias as a temporary redirect', () => {
    // A 301 would be cached past the next re-cut, in the one layer we cannot
    // clear, which defeats the whole point of having an alias.
    const redirect = config.slice(config.indexOf("source: '/demo.mp4'"))
    expect(redirect.slice(0, 200)).toContain('permanent: false')
  })

  it('points each environment at its own bucket', () => {
    expect(config).toContain('antwork-app-prd-01.firebasestorage.app')
    expect(config).toContain('antwork-app-dev-01.firebasestorage.app')
  })
})
