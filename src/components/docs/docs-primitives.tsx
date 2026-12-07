import React from 'react'
import { Check, Info } from 'lucide-react'
import { DocsCopy } from '@/components/docs/docs-copy'
import { cn } from '@/lib/utils'
import type { DocsMethod } from '@/lib/docs-surfaces'

/**
 * The docs cluster's content primitives.
 *
 * Split out of `docs-page-layout.tsx` so a client component (the tool
 * catalog's filter) can reuse `Sub` and `ToolTable` without dragging the
 * landing header and footer into its bundle. The layout re-exports every
 * name here, so nothing that already imports from it had to change.
 */

/** Body paragraph */
export function P({ children }: { children: React.ReactNode }) {
  return <p className="font-sans text-[15.5px] leading-[26px] text-[#333333]">{children}</p>
}

/** Subsection heading, under a section's H2. */
export function Sub({ children, id }: { children: React.ReactNode; id?: string }) {
  return (
    <h3 id={id} className="scroll-mt-24 lg:scroll-mt-[140px] pt-2 font-ibm-plex text-[18px] font-semibold text-ink">
      {children}
    </h3>
  )
}

/**
 * Item list.
 *
 * `marker="check"` is for a capability list only — things the reader gets.
 * A tick is an assertion, so on a list of endpoints it means nothing and on
 * the CLI's "what this is not" it means the opposite of the sentence. The
 * default chevron makes no claim, which is right for everything else.
 */
export function List({
  items,
  marker = 'chevron',
}: {
  items: React.ReactNode[]
  marker?: 'chevron' | 'check'
}) {
  return (
    <ul className="flex flex-col gap-2.5">
      {items.map((item, i) => (
        <li key={i} className="flex items-start gap-[11px]">
          {marker === 'check' ? (
            <Check
              aria-hidden="true"
              className="w-3.5 h-3.5 shrink-0 mt-[5px] text-flame"
              strokeWidth={2.5}
            />
          ) : (
            <span
              aria-hidden="true"
              className="shrink-0 font-mono text-[13px] leading-[23px] text-flame"
            >
              ›
            </span>
          )}
          <span className="flex-1 min-w-0 font-sans text-[14.5px] leading-[23px] text-ink-soft">
            {item}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Heads-up callout. */
export function Callout({ children }: { children: React.ReactNode }) {
  return (
    <div
      data-md="callout"
      className="flex items-start gap-3 px-4 py-3.5 bg-[#FFF1E8] border-l-[3px] border-flame rounded-[4px]"
    >
      <Info aria-hidden="true" className="w-4 h-4 shrink-0 mt-[3px] text-flame" strokeWidth={2} />
      <span className="flex-1 min-w-0 font-sans text-[14.5px] leading-[22px] text-ink">{children}</span>
    </div>
  )
}

/** Inline code (e.g. for tool names, paths). */
export function Code({ children }: { children: React.ReactNode }) {
  return (
    <code className="font-mono text-[12.5px] px-1.5 py-0.5 bg-band text-ink border border-rule rounded-[3px]">
      {children}
    </code>
  )
}

/**
 * Block-level code: the dark slab, with a label and a copy control in its
 * header strip.
 *
 * `label` is the strip's text — `202 Accepted`, `Headers` — and is code, not
 * copy. A string child is copied as-is; `copyValue` overrides that for a block
 * whose children are not a plain string.
 */
export function Pre({
  children,
  label,
  copyValue,
}: {
  children: React.ReactNode
  label?: string
  copyValue?: string
  /** @deprecated Labels come from `docsChrome` now; kept so old call sites compile. */
  copyLabel?: string
  /** @deprecated As above. */
  copiedLabel?: string
}) {
  const value = copyValue ?? (typeof children === 'string' ? children : undefined)
  return (
    <div className="w-full rounded-[6px] overflow-hidden bg-[#171614]">
      {(label || value) && (
        <div className="flex items-center gap-3 px-3.5 border-b border-white/[0.12]">
          <span className="py-[11px] font-mono text-[12px] text-white">{label}</span>
          <span className="flex-1" />
          {value && <DocsCopy value={value} />}
        </div>
      )}
      <pre className="px-[18px] py-4 overflow-x-auto font-mono text-[13px] leading-[21px] text-[#E8E4DC]">
        <code>{children}</code>
      </pre>
    </div>
  )
}

const METHOD_TONE: Record<DocsMethod, { solid: string; soft: string }> = {
  POST: { solid: 'bg-flame text-ink', soft: 'bg-[#FFF1E8] text-flame' },
  GET: { solid: 'bg-[#2E7D4F] text-white', soft: 'bg-[#E8F0E9] text-[#2E7D4F]' },
  PUT: { solid: 'bg-[#1F5FA8] text-white', soft: 'bg-[#E8EEF7] text-[#1F5FA8]' },
  DEL: { solid: 'bg-[#B3261E] text-white', soft: 'bg-[#FBE9E7] text-[#B3261E]' },
  PAT: { solid: 'bg-[#1F5FA8] text-white', soft: 'bg-[#E8EEF7] text-[#1F5FA8]' },
}

const METHOD_LABEL: Partial<Record<DocsMethod, string>> = { DEL: 'DELETE', PAT: 'PATCH' }

/** The small method tag. `solid` on the endpoint bar, `soft` in the sidebar. */
export function MethodBadge({ method, variant = 'soft' }: { method: DocsMethod; variant?: 'solid' | 'soft' }) {
  return (
    <span
      className={cn(
        'shrink-0 font-mono font-bold whitespace-nowrap',
        variant === 'solid'
          ? 'px-2 py-[3px] rounded-[3px] text-[12px]'
          : 'px-[5px] py-px rounded-[2px] text-[9px]',
        METHOD_TONE[method][variant]
      )}
    >
      {variant === 'solid' ? (METHOD_LABEL[method] ?? method) : method}
    </span>
  )
}

/**
 * The endpoint a page documents: method, full URL, and the scope a key needs.
 *
 * `scopeLabel` is translated; the scope values are code.
 */
export function EndpointBar({
  method,
  url,
  scopes,
  scopeLabel,
}: {
  method?: DocsMethod
  url: string
  scopes?: string
  scopeLabel?: string
}) {
  return (
    <div
      data-md-text={`\`${method ? `${method === 'DEL' ? 'DELETE' : method} ` : ''}${url}\``}
      className="w-full flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 bg-white border-[1.5px] border-ink rounded-[4px]"
    >
      {method && <MethodBadge method={method} variant="solid" />}
      <code className="flex-1 min-w-[12rem] font-mono text-[14px] text-ink break-all">{url}</code>
      {scopes && (
        <span className="inline-flex items-center gap-1.5">
          <span className="font-mono text-[10px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
            {scopeLabel}
          </span>
          <span className="px-1.5 py-0.5 bg-band border border-[#D8D3C9] rounded-[3px] font-mono text-[11.5px] text-ink whitespace-nowrap">
            {scopes}
          </span>
        </span>
      )}
      {!method && <DocsCopy value={url} className="text-ink-muted hover:text-ink" />}
    </div>
  )
}

export interface FieldRow {
  name: string
  /** Code: `string[]`, `ISO 8601`. Never translated. */
  type?: string
  required?: boolean
  desc: React.ReactNode
}

/** A request's fields: name, type and whether it is required, then what it does. */
export function FieldTable({ rows, requiredLabel }: { rows: FieldRow[]; requiredLabel: string }) {
  return (
    <div data-md="fields" className="w-full bg-white border border-[#D8D3C9] rounded-[4px] overflow-hidden">
      {rows.map((row) => (
        <div
          key={row.name}
          data-md-field={row.name}
          className="flex flex-col sm:flex-row gap-2 sm:gap-5 px-4 py-[13px] border-b border-rule last:border-b-0"
        >
          <div className="sm:w-[190px] shrink-0 flex flex-col gap-1">
            <code className="font-mono text-[13.5px] font-semibold text-ink">{row.name}</code>
            {(row.type || row.required) && (
              <span className="flex gap-1.5 font-mono text-[11px]">
                {row.type && <span className="text-ink-muted">{row.type}</span>}
                {row.required && <span className="text-flame">{requiredLabel}</span>}
              </span>
            )}
          </div>
          <div className="flex-1 min-w-0 font-sans text-[14px] leading-[22px] text-ink-soft">{row.desc}</div>
        </div>
      ))}
    </div>
  )
}

/** Splits a description on backticks so `tool_name` style fragments render
 *  as <Code> while keeping plain prose around them. */
function renderDesc(text: string): React.ReactNode {
  const parts = text.split(/(`[^`]+`)/g)
  return parts.map((part, i) =>
    part.startsWith('`') && part.endsWith('`') && part.length > 1 ? (
      <Code key={i}>{part.slice(1, -1)}</Code>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    ),
  )
}

export type ToolKind = 'read' | 'write' | 'destructive'

/**
 * Access badge.
 *
 * Three weights on purpose: read is the quiet band chip, write is flame-tint,
 * and destructive is the only outlined one — a red hairline is the loudest
 * thing on a page with no other red, which is right for a tool that publishes.
 */
const KIND_TONE: Record<ToolKind, string> = {
  read: 'bg-band text-ink-soft border-transparent',
  write: 'bg-flame-tint text-ink border-transparent',
  destructive: 'bg-paper text-[#B3261E] border-[#B3261E]',
}

const KIND_LABEL: Record<ToolKind, string> = {
  read: 'Read',
  write: 'Write',
  destructive: 'Destructive',
}

export function KindBadge({ kind }: { kind: ToolKind }) {
  return (
    <span
      className={cn(
        'inline-block px-[7px] py-[3px] border rounded-[3px] font-mono text-[8.5px] font-semibold tracking-[0.09em] uppercase whitespace-nowrap',
        KIND_TONE[kind]
      )}
    >
      {KIND_LABEL[kind]}
    </span>
  )
}

export interface ToolTableRow {
  name: string
  kind?: ToolKind
  desc: string
}

/**
 * Tool catalog table — one row per MCP tool or scope.
 *
 * Ink-edged with a band header rather than the old bare ruled list: a page
 * with seven of these needs each one to read as a bounded object, or the
 * whole reference looks like one 35-row list.
 */
export function ToolTable({
  rows,
  headers,
}: {
  rows: ToolTableRow[]
  /** `kind` may be omitted for a table whose rows carry no access level. */
  headers?: { name: string; kind?: string; desc: string }
}) {
  const head = headers ?? { name: 'Tool', kind: 'Access', desc: 'What it does' }
  // An environment-variable table has no access level, and a blank column
  // under an "ACCESS" header reads as missing data rather than absent data.
  const showKind = rows.some((r) => r.kind)
  const columns = showKind
    ? [head.name, head.kind ?? 'Access', head.desc]
    : [head.name, head.desc]
  return (
    <div className="w-full bg-white border border-[#D8D3C9] rounded-[4px] overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-left border-collapse">
          <thead>
            <tr className="bg-band border-b border-[#D8D3C9]">
              {columns.map((label, i) => (
                <th
                  key={label}
                  className={cn(
                    'px-4 py-2.5 font-mono text-[9px] font-semibold tracking-[0.12em] uppercase text-[#8C857D]',
                    i === 0 && 'w-[214px]',
                    showKind && i === 1 && 'w-[118px]'
                  )}
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.name} className="border-b border-rule last:border-b-0">
                <td className="px-4 py-3 align-top font-mono text-[12.5px] text-ink whitespace-nowrap">
                  {row.name}
                </td>
                {showKind && (
                  <td className="px-4 py-3 align-top">
                    {row.kind ? <KindBadge kind={row.kind} /> : null}
                  </td>
                )}
                <td className="px-4 py-3 align-top font-sans text-[13.5px] leading-[22px] text-ink-soft">
                  {renderDesc(row.desc)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/**
 * Renders `backticked` fragments of a translated string as <Code>.
 *
 * Copied into four page files before this, each with a comment saying it
 * mirrors the others deliberately. That held at four pages; the MCP split takes
 * it to seven, which is where "deliberately duplicated" stops being a decision
 * and starts being a chore.
 */
export function renderInlineCode(text: string): React.ReactNode {
  const parts = text.split(/(`[^`]+`)/g)
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith('`') && part.endsWith('`') && part.length > 1 ? (
          <Code key={i}>{part.slice(1, -1)}</Code>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        ),
      )}
    </>
  )
}
