import React from 'react'
import { Check, Info } from 'lucide-react'
import { CopyButton } from '@/components/docs/copy-button'
import { cn } from '@/lib/utils'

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
  return <p className="font-sans text-[15px] leading-[26px] text-ink-soft">{children}</p>
}

/** Subsection heading */
export function Sub({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="pt-2 font-sans text-[16px] font-semibold text-ink">{children}</h3>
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
    <div className="flex items-start gap-[11px] px-4 py-3.5 bg-flame-tint border-l-[3px] border-flame rounded-[4px]">
      <Info aria-hidden="true" className="w-[15px] h-[15px] shrink-0 mt-[3px] text-flame" strokeWidth={2} />
      <span className="flex-1 min-w-0 font-sans text-[13.5px] leading-[22px] text-ink-soft">
        {children}
      </span>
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
 * Block-level code (config snippets, URLs).
 *
 * `label` turns on the band header strip; passing it with `copyLabel` adds the
 * copy control. Without either it is just the ink slab, which is what the
 * per-client install blocks want.
 */
export function Pre({
  children,
  label,
  copyValue,
  copyLabel,
  copiedLabel,
}: {
  children: React.ReactNode
  label?: string
  copyValue?: string
  copyLabel?: string
  copiedLabel?: string
}) {
  const body = (
    <pre className="px-4 py-3.5 bg-ink font-mono text-[12.5px] leading-[21px] text-paper whitespace-pre-wrap break-words">
      {children}
    </pre>
  )

  if (!label) {
    return <div className="border-[1.5px] border-ink rounded-[4px] overflow-hidden">{body}</div>
  }

  return (
    <div className="border-[1.5px] border-ink rounded-[4px] overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-3.5 py-2 bg-band border-b border-[#D8D3C9]">
        <span className="font-mono text-[9px] font-semibold tracking-[0.12em] uppercase text-[#8C857D]">
          {label}
        </span>
        {copyValue && copyLabel && copiedLabel && (
          <CopyButton
            value={copyValue}
            label={copyLabel}
            copiedLabel={copiedLabel}
            className="text-ink-soft hover:text-ink"
          />
        )}
      </div>
      {body}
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
    <div className="border-[1.5px] border-ink rounded-[4px] overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-left border-collapse">
          <thead>
            <tr className="bg-band border-b-[1.5px] border-ink">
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
