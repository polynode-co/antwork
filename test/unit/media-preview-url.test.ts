/**
 * Preview links of published posts (`media/preview-url.ts`): signed for one
 * workspace and one source, only for the networks' image hosts or that
 * workspace's own library files, in the format the agent verifies
 * (`test/fixtures/media-preview-contract.json`).
 */

import { readFileSync } from 'fs'
import { join } from 'path'
import {
  isPreviewHost,
  isWorkspaceLibraryFile,
  PREVIEW_HOSTS,
  PREVIEW_TTL_SECONDS,
  previewUrlFor,
  signPreviewToken,
} from '@/lib/media/preview-url'
import { isoDurationSeconds, wholeSeconds } from '@/lib/platforms/common/platform-post-media'

const contract = JSON.parse(readFileSync(join(process.cwd(), 'test/fixtures/media-preview-contract.json'), 'utf8')) as {
  secret: string
  hosts: string[]
  cases: Array<{ name: string; workspaceId: string; source: string; expiresAt: number; token: string }>
}

const lib = (wid: string, file = 'a.jpg') =>
  `https://firebasestorage.googleapis.com/v0/b/bucket/o/${encodeURIComponent(`workspaces/${wid}/media/${file}`)}?alt=media`

let previous: string | undefined
beforeEach(() => {
  previous = process.env.MCP_CONNECT_SECRET
  process.env.MCP_CONNECT_SECRET = contract.secret
})
afterEach(() => {
  if (previous === undefined) delete process.env.MCP_CONNECT_SECRET
  else process.env.MCP_CONNECT_SECRET = previous
})

describe('the token format', () => {
  it.each(contract.cases)('signs $name exactly as the agent does', ({ workspaceId, source, expiresAt, token }) => {
    expect(signPreviewToken(workspaceId, source, (expiresAt - PREVIEW_TTL_SECONDS) * 1000)).toBe(token)
  })

  it('holds the same host list as the agent', () => {
    expect([...PREVIEW_HOSTS]).toEqual(contract.hosts)
  })

  it('signs nothing without the shared secret', () => {
    delete process.env.MCP_CONNECT_SECRET
    expect(signPreviewToken('ws', 'https://i.ytimg.com/vi/x/mqdefault.jpg')).toBeNull()
    expect(previewUrlFor('ws', 'https://i.ytimg.com/vi/x/mqdefault.jpg')).toBeUndefined()
  })
})

describe('previewUrlFor', () => {
  it('links a network image to /previews/<token>.jpg on the agent host', () => {
    const url = previewUrlFor('ws1', 'https://p16-sign-va.tiktokcdn.com/cover.jpeg?x=1')
    expect(url).toMatch(/^https:\/\/api\.antwork\.io\/previews\/[\w-]+\.[\w-]+\.jpg$/)
  })

  it('names the workspace and the source in the token', () => {
    const url = previewUrlFor('ws1', 'https://i.ytimg.com/vi/x/mqdefault.jpg')!
    const payload = url.split('/previews/')[1].split('.')[0]
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    expect(claims).toMatchObject({ w: 'ws1', s: 'https://i.ytimg.com/vi/x/mqdefault.jpg' })
    expect(claims.e).toBeGreaterThan(Date.now() / 1000)
  })

  it('links the workspace own library file', () => {
    expect(previewUrlFor('ws1', lib('ws1'))).toBeDefined()
  })

  it("refuses another workspace's library file", () => {
    expect(isWorkspaceLibraryFile(lib('ws2'), 'ws1')).toBe(false)
    expect(previewUrlFor('ws1', lib('ws2'))).toBeUndefined()
    expect(previewUrlFor('ws1', lib('ws1', '../../ws2/media/a.jpg'))).toBeUndefined()
  })

  it('refuses hosts that are not a network image host', () => {
    for (const source of [
      'https://evil.example/a.jpg',
      'https://ytimg.com.evil.example/a.jpg',
      'http://i.ytimg.com/a.jpg',
      'https://i.ytimg.com:8443/a.jpg',
      'https://files.mastodon.social/a.jpg',
      'https://pbs.twimg.com/a.jpg',
      'not a url',
    ]) {
      expect(previewUrlFor('ws1', source)).toBeUndefined()
    }
    expect(isPreviewHost('https://scontent-mad1-1.cdninstagram.com/v/t51/x.jpg')).toBe(true)
    expect(isPreviewHost('https://i.pinimg.com/600x/a.jpg')).toBe(true)
  })
})

describe('lengths', () => {
  it('reads YouTube ISO 8601 durations', () => {
    expect(isoDurationSeconds('PT1M5S')).toBe(65)
    expect(isoDurationSeconds('PT1H')).toBe(3600)
    expect(isoDurationSeconds('P0D')).toBeUndefined()
    expect(isoDurationSeconds('PT')).toBeUndefined()
    expect(isoDurationSeconds('soon')).toBeUndefined()
  })

  it('keeps positive numbers as whole seconds', () => {
    expect(wholeSeconds(12.6)).toBe(13)
    expect(wholeSeconds(0.2)).toBe(1)
    expect(wholeSeconds('30')).toBe(30)
    expect(wholeSeconds(0)).toBeUndefined()
    expect(wholeSeconds(null)).toBeUndefined()
  })
})
