import React from 'react'
import { ArrowUpRight, BookOpen } from 'lucide-react'

/**
 * The pieces of the chat proof on the Claude and ChatGPT pages of `/automate`.
 *
 * What it draws is what the reader will actually see. Since #1843 Antwork
 * renders nothing inside the chat: the assistant answers in text, and every
 * draft comes back with links into the web composer (`editUrl`, and
 * `mediaUrl` for the media picker). So the proof is a user turn, the tool
 * call, the reply with the draft as plain quoted text, and the links. No post
 * card and no photos: drawing either would promise a preview the chat does
 * not show.
 */

export function ChatWindow({ host, children }: { host: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col bg-white border-[1.5px] border-ink rounded-[10px] shadow-[0_6px_0_0_theme(colors.lift)] overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-2.5 bg-[#F4F1EA] border-b border-rule">
        {['#E8695C', '#E9B949', '#6FB76A'].map((c) => (
          <span key={c} className="w-[9px] h-[9px] rounded-full" style={{ background: c }} aria-hidden="true" />
        ))}
        <span className="ml-1 font-mono text-[11px] text-ink-muted">{host}</span>
      </div>
      <div className="flex flex-col gap-3.5 p-5">{children}</div>
    </div>
  )
}

/** The user's turn, right-aligned like both hosts draw it. */
export function UserTurn({ children }: { children: React.ReactNode }) {
  return (
    <p className="self-end max-w-[85%] px-3.5 py-3 bg-[#F0EEE6] rounded-[12px] font-sans text-[13.5px] leading-[20px] text-ink">
      {children}
    </p>
  )
}

/** The collapsed tool call the host shows above the reply. */
export function ToolChip({ children }: { children: React.ReactNode }) {
  return (
    <span className="self-start inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-band border border-rule rounded-[6px] font-mono text-[11px] text-ink-soft">
      <BookOpen aria-hidden="true" className="w-3 h-3 text-ink-muted" strokeWidth={2} />
      {children}
    </span>
  )
}

/** The assistant's prose. */
export function ReplyText({ children }: { children: React.ReactNode }) {
  return <p className="font-sans text-[13.5px] leading-[20px] text-ink">{children}</p>
}

/**
 * One drafted post, as the assistant writes it out: a small label naming the
 * account, then the text under a quote rule. Text, not a card.
 */
export function DraftQuote({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="font-mono text-[10px] font-semibold tracking-[0.1em] uppercase text-ink-muted">{label}</span>
      <p className="pl-3 border-l-2 border-[#D8D3C9] font-sans text-[13px] leading-[19px] text-ink whitespace-pre-line">
        {children}
      </p>
    </div>
  )
}

/** The links the tool result carries, as the assistant passes them on. */
export function AntworkLinks({ links }: { links: string[] }) {
  return (
    <span className="flex flex-col gap-1.5">
      {links.map((label) => (
        <span
          key={label}
          className="self-start inline-flex items-center gap-1 font-sans text-[13px] font-semibold text-flame underline underline-offset-2"
        >
          {label}
          <ArrowUpRight aria-hidden="true" className="w-3.5 h-3.5" strokeWidth={2.5} />
        </span>
      ))}
    </span>
  )
}
