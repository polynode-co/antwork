import { readFileSync } from 'fs'
import { join } from 'path'
import { isPinterestLink, PINTEREST_LINK_MAX } from '@/lib/platforms/pinterest/link'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

/**
 * A pin's destination link, set in the composer or over MCP. Without one, a
 * published pin links nowhere.
 */
describe('isPinterestLink', () => {
  it('takes full http(s) addresses', () => {
    expect(isPinterestLink('https://example.com/recipe?x=1')).toBe(true)
    expect(isPinterestLink('http://shop.example.co.uk')).toBe(true)
  })

  it('refuses what Pinterest would refuse', () => {
    for (const bad of ['example.com', 'ftp://example.com', 'https://localhost/x', 'javascript:alert(1)', '']) {
      expect(isPinterestLink(bad)).toBe(false)
    }
    expect(isPinterestLink(`https://example.com/${'a'.repeat(PINTEREST_LINK_MAX)}`)).toBe(false)
  })

  it('matches the MCP option cap', () => {
    expect(read('agent-service/app/mcp/platform_options.py')).toContain(`PINTEREST_LINK_MAX = ${PINTEREST_LINK_MAX}`)
  })
})

describe('the link reaches the pin', () => {
  it('the composer writes it to platformMetadata only when valid', () => {
    expect(read('src/hooks/use-post-editor.ts')).toContain('if (link && isPinterestLink(link)) metadata.link = link')
  })

  it('the composer reads it back when a post is reopened', () => {
    expect(read('src/hooks/use-post-editor.ts')).toContain('newPinterestLinks[accountId] = m.link')
  })

  it('the publisher sends it as the pin link, and refuses a bad one up front', () => {
    const publisher = read('src/lib/platforms/pinterest/publisher.ts')
    expect(publisher).toContain('pinData.link = pinLink')
    expect(publisher).toMatch(/if \(pinLink && !isPinterestLink\(pinLink\)\) \{\s*throw new PreflightRejectionError/)
  })
})
