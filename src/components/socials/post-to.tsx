import Image from 'next/image'
import { Check } from 'lucide-react'
import { getPlatformLogo } from '@/lib/platform-utils'
import { CARD } from './social-page-template'
import { SOCIAL_COMMON, type L } from './socials-content'
import { HUB, type PostToAccount } from './socials-hub-content'

/**
 * The "Post to" card: a made-up founder and her studio, each account on its
 * own platform and picked on its own. Shared by the homepage, /socials and
 * the per-platform pages, which pass the accounts their section talks about.
 */
export function PostTo({ t, accounts = HUB.fanout.accounts }: { t: (l: L) => string; accounts?: PostToAccount[] }) {
  return (
    <div className={`${CARD} flex flex-col gap-2.5 p-[22px]`}>
      <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">{t(SOCIAL_COMMON.postTo)}</span>
      {accounts.map((a, i) => (
        <div key={i} className={`flex items-center gap-3.5 rounded-[12px] px-3.5 py-3 border ${a.on ? 'border-flame bg-flame-tint' : 'border-transparent bg-band'}`}>
          {/* Avatar, with the platform's own mark in the corner: a person is
              round, a company is square, the way the platforms draw them. */}
          <span className="relative h-[38px] w-[38px] shrink-0">
            <Image
              src={a.avatar}
              alt=""
              width={76}
              height={76}
              className={`h-full w-full object-cover ${a.kind === 'person' ? 'rounded-full' : 'rounded-[9px]'}`}
            />
            <span className="absolute -bottom-1 -right-1 flex h-[18px] w-[18px] items-center justify-center rounded-full bg-white ring-2 ring-white">
              <Image src={getPlatformLogo(a.platform) ?? ''} alt="" width={16} height={16} unoptimized className="h-4 w-4 object-contain" />
            </span>
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-[15px] font-semibold">{a.name}</span>
            <span className="truncate text-[12.5px] text-ink-muted">{t(a.sub)}</span>
          </span>
          <span className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[6px] ${a.on ? 'bg-flame' : 'border border-rule-strong bg-white'}`}>
            {a.on ? <Check className="h-3.5 w-3.5 text-white" /> : null}
          </span>
        </div>
      ))}
    </div>
  )
}
