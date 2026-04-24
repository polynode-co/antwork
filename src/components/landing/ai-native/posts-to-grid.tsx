import React from 'react'
import Image from 'next/image'

const platforms = [
  { name: 'LinkedIn', logo: '/linkedin-logo.svg' },
  { name: 'Instagram', logo: '/instagram-logo.svg' },
  { name: 'X', logo: '/x-logo.svg' },
  { name: 'Facebook', logo: '/facebook-logo.svg' },
  { name: 'TikTok', logo: '/tiktok-logo.svg' },
  { name: 'Threads', logo: '/threads-logo.webp' },
  { name: 'YouTube', logo: '/youtube-logo.svg' },
  { name: 'Pinterest', logo: '/pinterest-logo.svg' },
]

/**
 * Decorative grid of destination platforms — mirrors the install grid's shape
 * (2 cols × 4 rows) so the hero reads as INPUT (AI clients) → OUTPUT (socials).
 */
export function PostsToGrid() {
  return (
    <div className="grid grid-cols-2 gap-3 w-full">
      {platforms.map((p) => (
        <div
          key={p.name}
          className="flex items-center gap-3 px-5 py-4 bg-[#FDFCF9] border border-[#E5E2DC]"
        >
          <span className="relative w-7 h-7 flex items-center justify-center shrink-0">
            <Image
              src={p.logo}
              alt={p.name}
              width={28}
              height={28}
              className="object-contain w-full h-full"
              unoptimized
            />
          </span>
          <span className="font-sans text-[14px] font-semibold text-[#1A1A1A]">
            {p.name}
          </span>
        </div>
      ))}
    </div>
  )
}
