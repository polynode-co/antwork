/**
 * Holds `src/lib/surfaces/capabilities.ts` to the code it describes.
 *
 * The table is only worth having if it cannot drift: a tool registered on the
 * MCP server or a route added under `/api/v1` with no row fails here, and so
 * does a row whose `supported` entry names a tool, route or file that does not
 * exist. A gap has to be written down as `deliberately_absent` (with where it
 * was decided) or `missing` (with a note); it cannot be an accident.
 */
import fs from 'fs'
import path from 'path'
import { CAPABILITIES, CLI_SURFACE, type Surface, type SurfaceState } from '@/lib/surfaces/capabilities'
import { registeredMcpTools } from '../utils/mcp-registered-tools'

const ROOT = path.join(__dirname, '..', '..')
const SURFACES: Surface[] = ['web', 'mcp', 'api']
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const

const tools = registeredMcpTools()

function supportedEntries(surface: Surface): string[] {
  return CAPABILITIES.flatMap((c) => {
    const s: SurfaceState = c[surface]
    return s.state === 'supported' ? [...s.entry] : []
  })
}

/** `"POST /api/posts/create"` → its route file and method, or null when it is not a route entry. */
function parseRouteEntry(entry: string): { method: string; file: string } | null {
  const m = entry.match(/^(GET|POST|PUT|PATCH|DELETE) (\/api\/\S+)$/)
  if (!m) return null
  return { method: m[1], file: path.join(ROOT, 'src/app', m[2], 'route.ts') }
}

function exportsMethod(file: string, method: string): boolean {
  const src = fs.readFileSync(file, 'utf8')
  return new RegExp(`export\\s+(async\\s+function|const)\\s+${method}\\b`).test(src)
}

function routeEntryProblem(entry: string): string | null {
  const route = parseRouteEntry(entry)
  if (!route) return `"${entry}" is not "<METHOD> /api/…"`
  if (!fs.existsSync(route.file)) return `"${entry}": no ${path.relative(ROOT, route.file)}`
  if (!exportsMethod(route.file, route.method)) return `"${entry}": the route does not export ${route.method}`
  return null
}

/** Every `<METHOD> /api/v1/…` the public API serves, read from disk. */
function v1Routes(): string[] {
  const out: string[] = []
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name)
      if (e.isDirectory()) walk(full)
      else if (e.name === 'route.ts') {
        const urlPath = '/' + path.relative(path.join(ROOT, 'src/app'), dir).split(path.sep).join('/')
        for (const method of METHODS) if (exportsMethod(full, method)) out.push(`${method} ${urlPath}`)
      }
    }
  }
  walk(path.join(ROOT, 'src/app/api/v1'))
  return out
}

describe('surface capability table', () => {
  it('has unique ids', () => {
    const ids = CAPABILITIES.map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('finds the MCP registrations and v1 routes at all', () => {
    // A reader that matches nothing would make the coverage checks vacuous.
    expect(tools.size).toBeGreaterThan(20)
    expect(v1Routes().length).toBeGreaterThanOrEqual(4)
  })

  it('maps every registered MCP tool to at least one row', () => {
    const covered = new Set(supportedEntries('mcp'))
    const unmapped = [...tools].filter((t) => !covered.has(t))
    expect(unmapped).toEqual([])
  })

  it('names only registered tools in supported MCP entries', () => {
    const unknown = supportedEntries('mcp').filter((t) => !tools.has(t))
    expect(unknown).toEqual([])
  })

  it('maps every v1 route and method to at least one row', () => {
    const covered = new Set(supportedEntries('api'))
    const unmapped = v1Routes().filter((r) => !covered.has(r))
    expect(unmapped).toEqual([])
  })

  it('names only existing v1 routes and methods in supported API entries', () => {
    const problems = supportedEntries('api').flatMap((e) => {
      if (!e.includes(' /api/v1/')) return [`"${e}" is not a /api/v1 route`]
      const p = routeEntryProblem(e)
      return p ? [p] : []
    })
    expect(problems).toEqual([])
  })

  it('names only existing routes or files in supported web entries', () => {
    const problems = supportedEntries('web').flatMap((e) => {
      if (/^[A-Z]+ \//.test(e)) {
        const p = routeEntryProblem(e)
        return p ? [p] : []
      }
      if (e.includes('/api/v1/')) return [`"${e}" is the public API, not the web app`]
      return fs.existsSync(path.join(ROOT, e)) ? [] : [`"${e}" does not exist`]
    })
    expect(problems).toEqual([])
  })

  it('explains every gap', () => {
    const problems: string[] = []
    for (const c of CAPABILITIES) {
      for (const surface of SURFACES) {
        const s = c[surface]
        if (s.state === 'missing' && !s.note.trim()) problems.push(`${c.id}.${surface}: missing without a note`)
        if (s.state === 'deliberately_absent' && (!s.reason.trim() || !s.decision.trim()))
          problems.push(`${c.id}.${surface}: deliberately_absent needs a reason and a decision`)
      }
    }
    expect(problems).toEqual([])
  })

  it('keeps the CLI a pure MCP client, so the MCP column is its parity', () => {
    expect(CLI_SURFACE.mirrors).toBe('mcp')
    const dir = path.join(ROOT, 'packages/cli/src')
    const sources = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
      .map((f) => fs.readFileSync(path.join(dir, f), 'utf8'))
    expect(fs.readFileSync(path.join(ROOT, CLI_SURFACE.source), 'utf8')).toContain("'tools/call'")
    // A CLI verb that called the REST API or a web route directly would be a
    // fifth surface with its own parity, and would need its own column.
    expect(sources.filter((s) => s.includes('/api/'))).toEqual([])
  })
})
