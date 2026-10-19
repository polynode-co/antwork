'use client'

import React from 'react'
import Image from 'next/image'
import { getPlatformLogo } from '@/lib/platform-utils'
import type { SocialAccount } from '@/types/database'

export function accountDisplayName(account: SocialAccount): string {
  return account.accountName || account.accountHandle || account.platform
}

/** The account's own picture, with the platform it belongs to in the corner. */
export function AccountAvatar({ account, size }: { account: SocialAccount; size: number }) {
  const logo = getPlatformLogo(account.platform)
  const initials = accountDisplayName(account)
    .replace(/^@/, '')
    .split(/\s+/)
    .map(part => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
  // The badge grows with the picture past ~34px, so a 40px avatar in the
  // compose picker keeps a readable platform mark; small avatars are unchanged.
  const badge = Math.max(13, Math.round(size * 0.38))
  const mark = Math.round(badge * 0.7)
  return (
    <span className="relative shrink-0" style={{ width: size, height: size }}>
      {account.profileImageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={account.profileImageUrl}
          alt=""
          className="w-full h-full rounded-full object-cover bg-band"
        />
      ) : (
        <span
          className="w-full h-full rounded-full bg-[#E9DCCB] flex items-center justify-center font-sans font-bold text-lift"
          style={{ fontSize: Math.max(9, Math.round(size * 0.32)) }}
        >
          {initials}
        </span>
      )}
      {logo && (
        <span
          className="absolute -right-[3px] -bottom-[3px] rounded-full bg-white ring-[1.5px] ring-paper flex items-center justify-center"
          style={{ width: badge, height: badge }}
        >
          <Image src={logo} alt="" width={mark} height={mark} className="object-contain" style={{ width: mark, height: mark }} />
        </span>
      )}
    </span>
  )
}
