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
        <span className="w-full h-full rounded-full bg-[#E9DCCB] flex items-center justify-center font-sans text-[9px] font-bold text-lift">
          {initials}
        </span>
      )}
      {logo && (
        <span className="absolute -right-[3px] -bottom-[3px] w-[13px] h-[13px] rounded-full bg-white ring-[1.5px] ring-paper flex items-center justify-center">
          <Image src={logo} alt="" width={9} height={9} className="w-[9px] h-[9px] object-contain" />
        </span>
      )}
    </span>
  )
}
