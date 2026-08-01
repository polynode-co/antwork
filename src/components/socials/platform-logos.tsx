import Image from 'next/image'

/**
 * Platform brand marks.
 *
 * These replace `Linkedin`, `Twitter`, `Instagram`, `Facebook` and `Youtube`
 * from lucide-react, which removed every brand icon in v1 for trademark
 * reasons. Nothing equivalent is coming back, so there is no version to wait for.
 *
 * They render the same `/public/*-logo.svg` files the rest of the product
 * already uses (see `platform-data.ts` and `social-icon-button.tsx`) — lucide
 * was only ever a second, less accurate source of brand marks in three
 * marketing surfaces. Consolidating on the real logos is the correct end state
 * regardless of the upgrade that forced it.
 *
 * The signature deliberately mirrors a lucide icon — a single `className`
 * controlling size — so call sites read unchanged.
 *
 * One behavioural difference worth knowing: lucide icons were monochrome and
 * inherited `color`. These are full-colour brand SVGs and ignore it. That is
 * usually an improvement (LinkedIn blue is LinkedIn blue), but a caller relying
 * on tinting will not get it.
 */

interface PlatformLogoProps {
  className?: string
  /** Intrinsic pixel size. `className` still governs rendered size. */
  size?: number
}

function makeLogo(src: string, alt: string) {
  const Logo = ({ className, size = 24 }: PlatformLogoProps) => (
    <Image src={src} alt={alt} width={size} height={size} className={className} />
  )
  Logo.displayName = `${alt}Logo`
  return Logo
}

export const LinkedinLogo = makeLogo('/linkedin-logo.svg', 'LinkedIn')
export const XLogo = makeLogo('/x-logo.svg', 'X')
export const InstagramLogo = makeLogo('/instagram-logo.svg', 'Instagram')
export const FacebookLogo = makeLogo('/facebook-logo.svg', 'Facebook')
export const YoutubeLogo = makeLogo('/youtube-logo.svg', 'YouTube')
export const TiktokLogo = makeLogo('/tiktok-logo.svg', 'TikTok')
export const PinterestLogo = makeLogo('/pinterest-logo.svg', 'Pinterest')
