import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const DIR = join(__dirname, '../../integrations/power-platform')

describe('Power Platform connector', () => {
  it('is regenerated from public/openapi.json', () => {
    // Throws (exit 1) when an API change was not carried into the connector.
    execFileSync(process.execPath, [join(DIR, 'build.mjs'), '--check'], { stdio: 'pipe' })
  })

  it('meets the certification limits on titles, summaries and descriptions', () => {
    const def = JSON.parse(readFileSync(join(DIR, 'apiDefinition.swagger.json'), 'utf8'))
    expect(def.swagger).toBe('2.0')
    expect(def.info.title.length).toBeLessThanOrEqual(30)
    expect(def.info.description.length).toBeGreaterThan(30)
    expect(def.info.description.length).toBeLessThan(500)
    const banned = /\b(API|Connector|Power Apps|Power Automate|Copilot Studio|Logic Apps)\b/
    expect(def.info.title).not.toMatch(banned)
    for (const methods of Object.values(def.paths) as Record<string, any>[]) {
      for (const op of Object.values(methods)) {
        expect(op.summary).toMatch(/^[A-Za-z0-9 ()]{1,80}$/)
        expect(op.description).toMatch(/[.!?]$/)
        expect(op['x-ms-visibility']).toBeDefined()
        for (const p of op.parameters) {
          const s = p.in === 'body' ? null : p
          if (s) {
            expect(s['x-ms-summary']).toMatch(/^[A-Za-z0-9 ()]{1,80}$/)
            expect(s.description).toMatch(/[.!?]$/)
          }
        }
      }
    }
    const props = JSON.parse(readFileSync(join(DIR, 'apiProperties.json'), 'utf8')).properties
    expect(props.iconBrandColor).toMatch(/^#[0-9A-Fa-f]{6}$/)
    expect(props.iconBrandColor.toLowerCase()).not.toMatch(/^#(ffffff|007ee5)$/)
  })
})
