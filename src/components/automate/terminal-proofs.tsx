import React from 'react'

/**
 * The hero proof for terminal clients, drawn in each client's own UI.
 *
 * One generic terminal read as a mock: a Claude Code user knows the welcome
 * box and the ⏺ / ⎿ marks, a Codex user knows `>_ OpenAI Codex` and
 * `• Called`. The glyphs, layouts and colours below come from the clients
 * themselves (2026-10-09):
 *
 * - Codex: openai/codex `codex-rs/tui` snapshots: the session header, the
 *   `› ` composer with "? for shortcuts" / "100% context left", and MCP calls
 *   rendered as `• Called server.tool({json})` + `└ result`.
 * - OpenClaw: openclaw/openclaw `src/tui`: header
 *   `openclaw tui - <gateway url> - agent <id> - session <key>` in bold
 *   accent, user turns on `userBg`, tool cards on `toolSuccessBg` with an
 *   accent title, a status line, and a `|`-joined footer. Hex values are its
 *   dark palette (`theme/theme.ts`).
 * - Claude Code: the welcome box, `>` user turns, `⏺` tool calls named
 *   `server - tool (MCP)(args)` with `⎿` results, the rounded input box.
 * - Gemini CLI: `✦` replies, bordered `✓ tool (server MCP Server)` boxes, the
 *   input box and the cwd / sandbox footer (model left out: it changes).
 *
 * The conversation is the same in all four, so only the chrome differs.
 */

export interface TerminalScript {
  ask: string
  drafted: string
  lines: readonly (readonly [string, string])[]
  confirm: string
}

export type TerminalClient = 'claude-code' | 'codex' | 'openclaw' | 'gemini-cli'

export function isTerminalClient(client: string): client is TerminalClient {
  return client === 'claude-code' || client === 'codex' || client === 'openclaw' || client === 'gemini-cli'
}

const CWD = '~/fennel-street'
const ARGS = '{"platforms":["instagram","linkedin","x"]}'

export function TerminalProof({ client, script }: { client: TerminalClient; script: TerminalScript }) {
  switch (client) {
    case 'claude-code':
      return <ClaudeCodeTerminal script={script} />
    case 'codex':
      return <CodexTerminal script={script} />
    case 'openclaw':
      return <OpenClawTerminal script={script} />
    case 'gemini-cli':
      return <GeminiTerminal script={script} />
  }
}

/** Window frame shared by all four: the terminal app, not the client. */
function Window({ title, bg, children }: { title: string; bg: string; children: React.ReactNode }) {
  return (
    <div
      className="flex flex-col border-[1.5px] border-ink rounded-[10px] shadow-[0_6px_0_0_theme(colors.lift)] overflow-hidden"
      style={{ background: bg }}
      aria-hidden="true"
    >
      <div className="relative flex items-center gap-2 px-4 py-2.5 bg-[#2A2A2A] border-b border-black/40">
        {['#FF5F57', '#FEBC2E', '#28C840'].map((c) => (
          <span key={c} className="w-[10px] h-[10px] rounded-full" style={{ background: c }} />
        ))}
        <span className="absolute inset-x-0 text-center font-mono text-[11px] text-[#9A9A9A] pointer-events-none">
          {title}
        </span>
      </div>
      <div className="flex flex-col gap-2.5 px-4 py-4 font-mono text-[12px] leading-[18px] break-words">{children}</div>
    </div>
  )
}

/* ------------------------------------------------------------- Claude Code */

function ClaudeCodeTerminal({ script }: { script: TerminalScript }) {
  const orange = '#D77757'
  const dim = '#8A8A8A'
  return (
    <Window title="claude — fennel-street" bg="#1E1E1E">
      <div className="flex flex-col gap-1 px-3 py-2.5 rounded-[6px] border" style={{ borderColor: orange }}>
        <span className="text-[#F5F5F5]">
          <span style={{ color: orange }}>✻</span> Welcome to Claude Code!
        </span>
        <span style={{ color: dim }}>  cwd: {CWD}</span>
      </div>
      <p style={{ color: dim }}>&gt; {script.ask}</p>
      <ToolLine mark="⏺" markColor="#4EBA65" name="antwork - get_post_context (MCP)" args={ARGS} result="Read 15 recent posts on each of 3 accounts" />
      <ToolLine mark="⏺" markColor="#4EBA65" name="antwork - create_campaign (MCP)" args='{"variants":[…3]}' result="Created 3 drafts" />
      <div className="flex gap-2 text-[#F5F5F5]">
        <span className="shrink-0">⏺</span>
        <span className="flex flex-col gap-1 min-w-0">
          <span>{script.drafted}</span>
          {script.lines.map(([p, line]) => (
            <span key={p}>
              <span style={{ color: dim }}>- {p}: </span>
              {line}
            </span>
          ))}
          <span className="mt-1">{script.confirm}</span>
        </span>
      </div>
      <div className="mt-1 px-3 py-1.5 rounded-[6px] border border-[#555555] text-[#F5F5F5]">&gt; </div>
      <span className="-mt-1.5 pl-1 text-[11px]" style={{ color: dim }}>
        ? for shortcuts
      </span>
    </Window>
  )
}

function ToolLine({
  mark,
  markColor,
  name,
  args,
  result,
}: {
  mark: string
  markColor: string
  name: string
  args: string
  result: string
}) {
  return (
    <div className="flex flex-col">
      <span className="flex gap-2 text-[#F5F5F5]">
        <span className="shrink-0" style={{ color: markColor }}>
          {mark}
        </span>
        <span className="min-w-0">
          <span className="font-semibold">{name}</span>
          <span className="text-[#8A8A8A]">({args})</span>
        </span>
      </span>
      <span className="pl-[18px] text-[#8A8A8A]">⎿  {result}</span>
    </div>
  )
}

/* ------------------------------------------------------------------- Codex */

function CodexTerminal({ script }: { script: TerminalScript }) {
  const dim = '#8B8B8B'
  return (
    <Window title="codex — fennel-street" bg="#111111">
      <div className="flex flex-col gap-0.5 px-3 py-2.5 rounded-[4px] border border-[#3A3A3A]">
        <span className="text-[#EDEDED]">
          <span className="font-bold">&gt;_</span> OpenAI Codex
        </span>
        <span style={{ color: dim }}>directory: {CWD}</span>
      </div>
      <p className="-mx-4 px-4 py-1.5 bg-[#262626] text-[#EDEDED]">› {script.ask}</p>
      <CodexCall name="antwork.get_post_context" args={ARGS} result="15 recent posts per account, 3 accounts" />
      <CodexCall name="antwork.create_campaign" args='{"variants":[…3]}' result="3 drafts created" />
      <div className="flex gap-2 text-[#EDEDED]">
        <span className="shrink-0">•</span>
        <span className="flex flex-col gap-1 min-w-0">
          <span>{script.drafted}</span>
          {script.lines.map(([p, line]) => (
            <span key={p}>
              <span style={{ color: dim }}>- {p}: </span>
              {line}
            </span>
          ))}
          <span className="mt-1">{script.confirm}</span>
        </span>
      </div>
      <p className="mt-1 text-[#EDEDED]">
        › <span style={{ color: dim }}>Ask Codex to do anything</span>
      </p>
      <p className="flex justify-between gap-3 pl-2 text-[11px]" style={{ color: dim }}>
        <span>? for shortcuts</span>
        <span>100% context left</span>
      </p>
    </Window>
  )
}

function CodexCall({ name, args, result }: { name: string; args: string; result: string }) {
  return (
    <div className="flex flex-col text-[#EDEDED]">
      <span>
        • <span className="font-bold">Called</span> <span className="text-[#5FD7FF]">{name}</span>
        <span className="text-[#8B8B8B]">({args})</span>
      </span>
      <span className="pl-2 text-[#8B8B8B]">└ {result}</span>
    </div>
  )
}

/* ---------------------------------------------------------------- OpenClaw */

function OpenClawTerminal({ script }: { script: TerminalScript }) {
  // openclaw/openclaw src/tui/theme/theme.ts, dark palette.
  const p = {
    text: '#E8E3D5',
    dim: '#7B7F87',
    accent: '#F6C453',
    userBg: '#2B2F36',
    userText: '#F3EEE0',
    toolSuccessBg: '#1E2D23',
    toolOutput: '#E1DACB',
  }
  return (
    <Window title="openclaw tui" bg="#16181C">
      <p className="font-bold" style={{ color: p.accent }}>
        openclaw tui - ws://127.0.0.1:18789 - agent main - session main
      </p>
      <p className="-mx-4 px-4 py-1.5" style={{ background: p.userBg, color: p.userText }}>
        {script.ask}
      </p>
      {[
        ['antwork.get_post_context', ARGS, '15 recent posts per account, 3 accounts'],
        ['antwork.create_campaign', '{"variants":[…3]}', '3 drafts created'],
      ].map(([name, args, result]) => (
        <div key={name} className="flex flex-col gap-0.5 px-3 py-2 rounded-[3px]" style={{ background: p.toolSuccessBg }}>
          <span className="font-bold" style={{ color: p.accent }}>
            {name}
          </span>
          <span style={{ color: p.dim }}>{args}</span>
          <span style={{ color: p.toolOutput }}>{result}</span>
        </div>
      ))}
      <div className="flex flex-col gap-1" style={{ color: p.text }}>
        <span>{script.drafted}</span>
        {script.lines.map(([pl, line]) => (
          <span key={pl}>
            <span style={{ color: p.dim }}>- {pl}: </span>
            {line}
          </span>
        ))}
        <span className="mt-1">{script.confirm}</span>
      </div>
      <p style={{ color: p.dim }}>idle</p>
      <p className="-mt-1.5 text-[11px]" style={{ color: p.dim }}>
        agent main | session main | deliver:off
      </p>
      <p className="px-2 py-1.5 border-t" style={{ borderColor: '#3C414B', color: p.text }}>
        &gt;
      </p>
    </Window>
  )
}

/* -------------------------------------------------------------- Gemini CLI */

function GeminiTerminal({ script }: { script: TerminalScript }) {
  const dim = '#7D8590'
  const blue = '#4796E4'
  const purple = '#847ACE'
  return (
    <Window title="gemini — fennel-street" bg="#0D1117">
      <p className="text-[#E6EDF3]">
        <span style={{ color: dim }}>&gt;</span> {script.ask}
      </p>
      {[
        ['get_post_context (antwork MCP Server)', ARGS],
        ['create_campaign (antwork MCP Server)', '{"variants":[…3]}'],
      ].map(([name, args]) => (
        <div key={name} className="px-3 py-1.5 rounded-[6px] border border-[#3D444D] text-[#E6EDF3]">
          <span className="text-[#3FB950]">✓</span> <span className="font-bold">{name}</span>{' '}
          <span style={{ color: dim }}>{args}</span>
        </div>
      ))}
      <div className="flex gap-2 text-[#E6EDF3]">
        <span className="shrink-0" style={{ color: purple }}>
          ✦
        </span>
        <span className="flex flex-col gap-1 min-w-0">
          <span>{script.drafted}</span>
          {script.lines.map(([pl, line]) => (
            <span key={pl}>
              <span style={{ color: dim }}>- {pl}: </span>
              {line}
            </span>
          ))}
          <span className="mt-1">{script.confirm}</span>
        </span>
      </div>
      <div className="mt-1 px-3 py-1.5 rounded-[6px] border" style={{ borderColor: blue, color: dim }}>
        <span style={{ color: blue }}>&gt;</span>   Type your message or @path/to/file
      </div>
      <p className="-mt-1 flex flex-wrap justify-between gap-x-3 text-[11px]" style={{ color: dim }}>
        <span style={{ color: blue }}>{CWD}</span>
        <span style={{ color: purple }}>no sandbox</span>
      </p>
    </Window>
  )
}
