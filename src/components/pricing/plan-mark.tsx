import Image from 'next/image';
import { cn } from '@/lib/utils';
import type { CardPlan } from './plan-prices';

/**
 * Each plan's small decorative mark: the Antwork ant cut from a metal, stone
 * for Free up to gold for Scale, and the real full-colour ant for Agency.
 * Purely decorative (`aria-hidden`); the plan name beside it says everything.
 */
const METAL: Record<Exclude<CardPlan, 'agency'>, string> = {
  free: 'linear-gradient(135deg, #CFC9C0 0%, #A39C92 55%, #8C857D 100%)',
  builder: 'linear-gradient(135deg, #E2A877 0%, #B87845 50%, #8A5530 100%)',
  business: 'linear-gradient(135deg, #EEF0F2 0%, #B9BEC5 50%, #8E949C 100%)',
  scale: 'linear-gradient(135deg, #F8DE7E 0%, #D9A92B 50%, #A9780E 100%)',
};

export function PlanMark({ plan, size = 18, className }: { plan: CardPlan; size?: number; className?: string }) {
  if (plan === 'agency') {
    return (
      <Image src="/logo.svg" alt="" aria-hidden width={size} height={size} className={cn('shrink-0', className)} />
    );
  }
  return (
    <span
      aria-hidden
      className={cn('inline-block shrink-0', className)}
      style={{
        width: size,
        height: size,
        backgroundImage: METAL[plan],
        WebkitMaskImage: 'url(/logo.svg)',
        maskImage: 'url(/logo.svg)',
        WebkitMaskSize: 'contain',
        maskSize: 'contain',
        WebkitMaskRepeat: 'no-repeat',
        maskRepeat: 'no-repeat',
      }}
    />
  );
}
