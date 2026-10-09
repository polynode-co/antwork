import React from 'react'

/**
 * The "In the chat" band beside the chat proof: what to know at each stage,
 * each with a prompt to try.
 *
 * Replaces three one-line points ("You ask in plain words") that restated the
 * mock. These say what the reader would otherwise find out by trial: which
 * account to name, what Claude reads before writing, where a scheduled post
 * goes, and that the numbers come back. The prompts are the page's own
 * `promptGroups`, so the examples stay platform-specific.
 */
export interface InChatPoint {
  title: string
  body: string
  example?: string
}

export function InChatBand({
  proof,
  points,
  tryLabel,
}: {
  proof: React.ReactNode
  points: InChatPoint[]
  tryLabel: string
}) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-[400px_minmax(0,1fr)] gap-8 lg:gap-12 items-start">
      <div className="w-full max-w-[440px] mx-auto lg:mx-0 lg:sticky lg:top-24">{proof}</div>
      <ol className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {points.map((point, i) => (
          <li
            key={point.title}
            className="flex flex-col gap-3 p-5 md:p-6 bg-paper border border-[#D8D3C9] rounded-[6px]"
          >
            <span className="w-7 h-7 shrink-0 flex items-center justify-center rounded-full bg-ink font-mono text-[12px] font-bold text-white">
              {i + 1}
            </span>
            <span className="font-ibm-plex text-[19px] font-bold leading-snug text-ink">{point.title}</span>
            <span className="font-sans text-[14.5px] leading-[23px] text-ink-soft">{point.body}</span>
            {point.example ? (
              <span className="mt-auto flex flex-col gap-1 pt-1">
                <span className="font-mono text-[10px] font-semibold tracking-[0.12em] uppercase text-[#8C857D]">
                  {tryLabel}
                </span>
                <span className="px-3 py-2 bg-band border border-rule rounded-[4px] font-sans text-[13.5px] leading-[20px] text-ink">
                  &ldquo;{point.example}&rdquo;
                </span>
              </span>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  )
}
