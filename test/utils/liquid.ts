/**
 * Just enough Liquid to render the lifecycle email templates: `{{ a.b }}` with
 * the `default` and `replace` filters (any other filter is ignored), and
 * `{% if %}/{% elsif %}/{% else %}/{% endif %}` over `and`/`or` and the
 * comparisons they use. PostHog's renderer is the real one; this checks the
 * branches read as sentences.
 */
export function renderLiquid(
  template: string,
  props: Record<string, unknown>,
  locale: 'en' | 'es' = 'en',
  person: Record<string, unknown> = {}
): string {
  const vars: Record<string, unknown> = {}
  const scope: Record<string, unknown> = { event: { properties: props }, person: { properties: { ...person, locale } } }
  const literal = (s: string): string | undefined => (/^'.*'$|^".*"$/.test(s.trim()) ? s.trim().slice(1, -1) : undefined)
  const blank = (v: unknown) => v === undefined || v === null || v === ''
  const filter = (v: unknown, f: string): unknown => {
    const m = f.trim().match(/^(\w+)\s*(?::\s*(.*))?$/)
    if (!m) return v
    const args = (m[2] ?? '').split(/\s*,\s*/).map(literal)
    if (m[1] === 'default') return blank(v) ? args[0] : v
    if (m[1] === 'replace' && args[0] !== undefined) return String(v ?? '').split(args[0]).join(args[1] ?? '')
    return v
  }
  const value = (expr: string): unknown => {
    const [head, ...filters] = expr.split('|')
    const e = head.trim()
    let v: unknown
    if (/^-?\d+(\.\d+)?$/.test(e)) v = Number(e)
    else if (literal(e) !== undefined) v = literal(e)
    else if (e === 'true' || e === 'false') v = e === 'true'
    else if (e === 'blank' || e === 'nil') v = undefined
    else if (e in vars) v = vars[e]
    // A loop variable's field (`r.routine_name`).
    else if (e.split('.')[0] in vars)
      v = e
        .split('.')
        .slice(1)
        .reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], vars[e.split('.')[0]])
    // PostHog's own variables (`unsubscribe_url`), left as a marker.
    else if (/^\w+$/.test(e)) v = `[${e}]`
    else if (!/^(event|person)\./.test(e)) throw new Error(`unknown expression ${e}`)
    else v = e.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], scope)
    return filters.reduce(filter, v)
  }
  const truthy = (cond: string): boolean =>
    cond.split(/\s+or\s+/).some((alt) =>
      alt.split(/\s+and\s+/).every((part) => {
        const m = part.match(/^(.+?)\s*(==|!=|>=|<=|>|<)\s*(.+)$/)
        if (!m) {
          const v = value(part)
          return v !== undefined && v !== null && v !== false
        }
        const [a, b] = [value(m[1]), value(m[3])]
        const isBlank = m[3].trim() === 'blank'
        switch (m[2]) {
          case '==':
            return isBlank ? blank(a) : a === b
          case '!=':
            return isBlank ? !blank(a) : a !== b
          case '>=':
            return (a as number) >= (b as number)
          case '<=':
            return (a as number) <= (b as number)
          case '>':
            return (a as number) > (b as number)
          default:
            return (a as number) < (b as number)
        }
      })
    )
  const tokens = template.split(/({%[\s\S]*?%})/)
  let i = 0
  const block = (): { out: string; end: string } => {
    let out = ''
    while (i < tokens.length) {
      const t = tokens[i++]
      const tag = t.match(/^{%\s*(\w+)\s*([\s\S]*?)\s*%}$/)
      if (!tag) {
        out += t.replace(/{{\s*(.*?)\s*}}/g, (_, e) => String(value(e) ?? ''))
        continue
      }
      const [, name, arg] = tag
      if (name === 'assign') {
        const [target, ...rest] = arg.split('=')
        // The greeting's first name these renders leave out; anything else is evaluated.
        vars[target.trim()] = target.trim() === 'first_name' ? undefined : value(rest.join('='))
        continue
      }
      if (name === 'for') {
        // `{% for r in list %}…{% endfor %}`: the body once per item, and once
        // (output dropped) over an empty item to move past it when the list is empty.
        const m = arg.match(/^(\w+)\s+in\s+(.+)$/)
        if (!m) throw new Error(`unsupported for: ${arg}`)
        const list = value(m[2])
        const items = Array.isArray(list) ? list : []
        const start = i
        const saved = vars[m[1]]
        for (const item of items.length ? items : [{}]) {
          i = start
          vars[m[1]] = item
          const r = block()
          if (items.length) out += r.out
        }
        vars[m[1]] = saved
        continue
      }
      if (name === 'case') {
        // `{% case x %}{% when 'a', 'b' %}…{% else %}…{% endcase %}`.
        const subject = value(arg)
        // Each branch head comes back as the `end` of the block before it.
        let r = block()
        let chosen: string | null = null
        while (r.end && r.end !== 'endcase') {
          const kind = r.end.split(' ')[0]
          const take =
            chosen === null &&
            (kind === 'else' ||
              r.end
                .slice(kind.length + 1)
                .split(',')
                .some((alt) => value(alt) === subject))
          r = block()
          if (take) chosen = r.out
        }
        out += chosen ?? ''
        continue
      }
      if (name === 'if') {
        let chosen: string | null = null
        let take = truthy(arg)
        let r = block()
        if (take) chosen = r.out
        while (r.end !== 'endif') {
          const kind = r.end.split(' ')[0]
          take = chosen === null && (kind === 'else' || truthy(r.end.slice(kind.length + 1)))
          r = block()
          if (take) chosen = r.out
        }
        out += chosen ?? ''
        continue
      }
      return { out, end: arg ? `${name} ${arg}` : name }
    }
    return { out, end: '' }
  }
  return block().out
}

/** What a reader sees: inline tags vanish, block tags break words apart. */
export const visibleText = (html: string) =>
  html
    .replace(/<\/?(strong|a)\b[^>]*>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
