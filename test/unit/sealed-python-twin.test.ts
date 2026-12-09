/**
 * The agent service seals a self-hosted instance's API key in Python
 * (`agent-service/app/relay/sealed.py`), and the re-seal here
 * (`crypto/reseal.ts`) moves those values like every other. Both only work if
 * the two modules agree on the format, so this opens, with `sealed.ts`, values
 * the Python module sealed (`test/fixtures/sealed-python-twin.json`; the Python
 * suite opens the same fixture).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { openLabelled } from '@/lib/crypto/sealed'

const fixture = JSON.parse(readFileSync(join(process.cwd(), 'test/fixtures/sealed-python-twin.json'), 'utf8')) as {
  label: string
  plain: string
  dataEncryptionKeys: string
  mcpConnectSecret: string
  dataKeySealed: string
  legacySealed: string
}

const saved = { ...process.env }
afterAll(() => {
  process.env = saved
})

describe('sealed.py and sealed.ts', () => {
  it('open the same values', () => {
    process.env.DATA_ENCRYPTION_KEYS = fixture.dataEncryptionKeys
    process.env.MCP_CONNECT_SECRET = fixture.mcpConnectSecret
    expect(openLabelled(fixture.label, fixture.dataKeySealed)).toBe(fixture.plain)
    expect(openLabelled(fixture.label, fixture.legacySealed)).toBe(fixture.plain)
  })

  it('refuse the value under another label', () => {
    process.env.DATA_ENCRYPTION_KEYS = fixture.dataEncryptionKeys
    process.env.MCP_CONNECT_SECRET = fixture.mcpConnectSecret
    expect(openLabelled('slack-secret', fixture.dataKeySealed)).toBeNull()
    expect(openLabelled('slack-secret', fixture.legacySealed)).toBeNull()
  })
})
