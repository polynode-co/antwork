/* eslint-disable @next/next/no-img-element -- a 16px static SVG; next/image adds nothing here. */
import { cn } from '@/lib/utils'

/**
 * Slack's own mark (`public/slack-logo.svg`), shaped like a lucide icon so it
 * can sit in the sidebar's nav rows. `strokeWidth` is accepted and ignored.
 */
export function SlackMark({ className }: { className?: string; strokeWidth?: number }) {
  return <img src="/slack-logo.svg" alt="" aria-hidden className={cn('object-contain', className)} />
}
