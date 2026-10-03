/**
 * The published tool lists have to match what the MCP server registers.
 *
 * Two lists name the tools: the docs catalogue (`docsMcp.tools` in the
 * messages, which `/docs/mcp/tools` renders and `MCP_TOOL_COUNT` counts) and
 * `chatgpt-app-submission.json`, the ChatGPT app's listing. Either can drift
 * unnoticed: a catalogue missing registered tools or listing a field that no
 * longer exists, a listing behind the server it describes.
 *
 * The server is the source. A tool carrying `_APP_ONLY_META` is hidden from
 * the model, so it is left out of the catalogue (a reader cannot ask for it)
 * but kept in the submission (a directory reading `tools/list` still sees it).
 */
import fs from 'fs'
import path from 'path'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

const ROOT = path.join(__dirname, '..', '..')

function registeredTools(): { all: Set<string>; modelFacing: Set<string> } {
  const src = fs.readFileSync(path.join(ROOT, 'agent-service/app/mcp/server.py'), 'utf8')
  const all = new Set<string>()
  const modelFacing = new Set<string>()
  const lines = src.split('\n')
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('@mcp.tool(')) continue
    let block = ''
    let j = i
    for (; j < lines.length && !lines[j].startsWith('async def '); j++) block += lines[j] + '\n'
    const explicit = block.match(/\bname="([a-z_]+)"/)
    const fn = lines[j]?.match(/^async def ([a-z_]+)\(/)
    const name = explicit?.[1] ?? fn?.[1]
    if (!name) throw new Error(`could not name the tool registered at server.py:${i + 1}`)
    all.add(name)
    if (!block.includes('_APP_ONLY_META')) modelFacing.add(name)
  }
  return { all, modelFacing }
}

type Catalogue = { docsMcp: { tools: { categories: Record<string, { rows: { name: string }[] }> } } }

function catalogueNames(messages: Catalogue): string[] {
  return Object.values(messages.docsMcp.tools.categories).flatMap((c) => c.rows.map((r) => r.name))
}

const { all, modelFacing } = registeredTools()

describe('MCP tool catalogue', () => {
  it('finds the registrations at all', () => {
    // A parser that matches nothing would make every assertion below vacuous.
    expect(all.size).toBeGreaterThan(20)
  })

  it.each([
    ['en', en],
    ['es', es],
  ])('the %s docs list exactly the model-facing tools, once each', (_locale, messages) => {
    const names = catalogueNames(messages as unknown as Catalogue)
    expect(new Set(names).size).toBe(names.length)
    expect([...names].sort()).toEqual([...modelFacing].sort())
  })

  it('the ChatGPT submission covers every registered tool', () => {
    const submission = JSON.parse(fs.readFileSync(path.join(ROOT, 'chatgpt-app-submission.json'), 'utf8'))
    expect(Object.keys(submission.tools).sort()).toEqual([...all].sort())
  })
})
