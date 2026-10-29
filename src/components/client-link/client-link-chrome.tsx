import Image from 'next/image'
import { cn } from '@/lib/utils'

/**
 * The top bar every client-link page shares: the workspace's identity on the
 * left (its logo, or its initial on ink, and its name), and on the right the
 * page's tabs, or "Shared with Antwork" when there is nothing to switch to.
 *
 * No hooks and no translations of its own, so the server pages and the client
 * review view render the same bar from strings they already have.
 */
export function ClientLinkHeader({
  workspaceName,
  logoUrl,
  suffix,
  sharedWith,
  tabs,
}: {
  workspaceName: string
  logoUrl: string | null
  suffix: string
  sharedWith: string
  tabs?: Array<{ label: React.ReactNode; href: string; active: boolean }>
}) {
  return (
    <header className="border-b border-rule bg-paper">
      <div className="mx-auto flex w-full max-w-[1120px] items-center justify-between gap-4 px-4 py-4 md:px-12">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="relative flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-[3px] bg-ink">
            {logoUrl ? (
              <Image src={logoUrl} alt="" fill className="object-cover" unoptimized />
            ) : (
              <span className="font-ibm-plex text-[13px] font-bold text-paper">
                {workspaceName.charAt(0).toUpperCase()}
              </span>
            )}
          </span>
          <span className="truncate font-sans text-[15px] font-semibold text-ink">{workspaceName}</span>
          <span className="hidden truncate font-sans text-[14px] text-ink-muted sm:inline">· {suffix}</span>
        </div>
        {tabs && tabs.length > 1 ? (
          <nav className="flex shrink-0 items-center rounded-[4px] border-[1.5px] border-ink p-[3px]">
            {tabs.map((tab) => (
              <a
                key={tab.href}
                href={tab.href}
                aria-current={tab.active ? 'page' : undefined}
                className={cn(
                  'rounded-[2px] px-3 py-[5px] font-sans text-[13px] font-medium transition-colors',
                  tab.active ? 'bg-ink text-paper' : 'text-ink hover:bg-band'
                )}
              >
                {tab.label}
              </a>
            ))}
          </nav>
        ) : (
          <SharedWithAntwork label={sharedWith} />
        )}
      </div>
    </header>
  )
}

export function SharedWithAntwork({ label, className }: { label: string; className?: string }) {
  return (
    <span className={cn('flex shrink-0 items-center gap-1.5 font-sans text-[12.5px] text-ink-muted', className)}>
      {label}
      <Image src="/logo.svg" alt="" width={16} height={16} className="h-4 w-4" />
      <span className="font-ibm-plex font-bold text-ink">Antwork</span>
    </span>
  )
}

/** The bracketed mono eyebrow the designs use: `[REVIEW · SHARED BY …]`. */
export function Eyebrow({ children, tone = 'flame' }: { children: React.ReactNode; tone?: 'flame' | 'ink' }) {
  return (
    <p
      className={cn(
        'font-mono text-[11px] uppercase tracking-[0.14em]',
        tone === 'flame' ? 'text-[#C2410C]' : 'text-ink-soft'
      )}
    >
      [{children}]
    </p>
  )
}
