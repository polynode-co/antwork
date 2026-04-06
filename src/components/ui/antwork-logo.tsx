import { cn } from '@/lib/utils'

interface AntworkLogoProps {
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

const sizeClasses = {
  sm: { prompt: 'text-sm', text: 'text-xs' },
  md: { prompt: 'text-xl', text: 'text-lg' },
  lg: { prompt: 'text-2xl', text: 'text-xl' },
}

export function AntworkLogo({ size = 'md', className }: AntworkLogoProps) {
  const s = sizeClasses[size]
  return (
    <div className={cn('flex items-center gap-1.5', className)}>
      <span className={cn('font-jetbrains font-bold text-palette-orange', s.prompt)}>&gt;</span>
      <span className={cn('font-jetbrains font-medium text-[#FAFAFA]', s.text)}>antwork</span>
    </div>
  )
}
