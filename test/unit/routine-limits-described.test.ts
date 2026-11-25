/**
 * #3313: `manage_routine` refused long briefs (`brief` must be 1-2000
 * characters) while its description never named the limit, so the AI learned
 * it by being refused. The description states both limits, pinned here to the
 * constants the check uses, and the refusal says how long the sent text was.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { MAX_ROUTINE_BRIEF, MAX_ROUTINE_NAME, validateRoutineFields } from '@/lib/routines/cadence'

const server = readFileSync(join(process.cwd(), 'agent-service/app/mcp/server.py'), 'utf8')
const docstring = (() => {
  const start = server.indexOf('def manage_routine(')
  const open = server.indexOf('"""', start)
  return server.slice(open, server.indexOf('"""', open + 3)).replace(/\s+/g, ' ')
})()

describe('manage_routine states its length limits', () => {
  it('names the brief and name limits the check enforces', () => {
    expect(docstring).toContain(`brief (what each run posts, 1-${MAX_ROUTINE_BRIEF} characters`)
    expect(docstring).toContain(`name (1-${MAX_ROUTINE_NAME} characters)`)
  })

  it('says how long a refused brief was', () => {
    const out = validateRoutineFields({ brief: 'x'.repeat(MAX_ROUTINE_BRIEF + 15) }, true)
    expect(out).toMatchObject({ ok: false })
    expect((out as { message: string }).message).toContain(`(this one is ${MAX_ROUTINE_BRIEF + 15})`)
  })

  it('says how long a refused name was', () => {
    const out = validateRoutineFields({ name: 'n'.repeat(MAX_ROUTINE_NAME + 1) }, true)
    expect((out as { message: string }).message).toContain(`(this one is ${MAX_ROUTINE_NAME + 1})`)
  })
})
