'use client'

import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

interface SocialIconButtonProps {
  platform: 'linkedin' | 'x' | 'facebook' | 'threads'
  onConnect: () => void
  disabled?: boolean
}

const platformConfig = {
  linkedin: {
    name: 'LinkedIn',
    icon: 'in',
    color: 'bg-[#0A66C2] hover:bg-[#004182]',
    description: 'Connect your LinkedIn personal profile or company page',
  },
  x: {
    name: 'X (Twitter)',
    icon: '𝕏',
    color: 'bg-black hover:bg-gray-800',
    description: 'Connect your X (Twitter) account',
  },
  facebook: {
    name: 'Facebook',
    icon: 'f',
    color: 'bg-[#1877F2] hover:bg-[#0C5DBD]',
    description: 'Connect your Facebook business page',
  },
  threads: {
    name: 'Threads',
    icon: '@',
    color: 'bg-black hover:bg-gray-800',
    description: 'Connect your Threads account',
  },
}

export function SocialIconButton({ platform, onConnect, disabled }: SocialIconButtonProps) {
  const config = platformConfig[platform]

  return (
    <TooltipProvider delayDuration={100}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            onClick={onConnect}
            disabled={disabled}
            className={`w-16 h-16 rounded-2xl ${config.color} text-white text-2xl font-bold shadow-lg transition-all hover:scale-105 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100`}
          >
            {config.icon}
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="bg-gray-900 text-white px-4 py-2 max-w-xs">
          <p className="font-semibold mb-1">{config.name}</p>
          <p className="text-xs text-gray-300">{config.description}</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

