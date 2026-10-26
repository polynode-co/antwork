/**
 * The MCP tools `agent-service/app/mcp/server.py` registers, read from source.
 *
 * Shared by every test that holds a published list to the server: the docs
 * catalogue and ChatGPT submission (`mcp-tool-catalogue-sync.test.ts`) and the
 * surface capability table (`surface-capabilities.test.ts`). The server is the
 * source; a tool's name is its `name="…"` or else its function name.
 */
import fs from 'fs'
import path from 'path'

const ROOT = path.join(__dirname, '..', '..')

export function registeredMcpTools(): Set<string> {
  const src = fs.readFileSync(path.join(ROOT, 'agent-service/app/mcp/server.py'), 'utf8')
  const all = new Set<string>()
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
  }
  return all
}
