import Image from 'next/image'
import { cn } from '@/lib/utils'

interface AntworkLogoProps {
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

const sizeMap = {
  sm: { px: 28, mark: 'w-7 h-7', text: 'text-[18px]' },
  md: { px: 36, mark: 'w-9 h-9', text: 'text-[22px]' },
  lg: { px: 44, mark: 'w-11 h-11', text: 'text-[26px]' },
}

export function AntworkLogo({ size = 'md', className }: AntworkLogoProps) {
  const s = sizeMap[size]
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <Image
        src="/logo.svg"
        alt="Antwork"
        width={s.px}
        height={s.px}
        className={s.mark}
        priority
      />
      <span
        className={cn(
          'font-playfair font-bold text-[#1A1A1A] tracking-tight',
          s.text
        )}
      >
        Antwork
      </span>
    </div>
  )
}
