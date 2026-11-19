'use client';

import { useSyncExternalStore } from 'react';

/**
 * Time left until a time-limited offer ends, as whole days, hours and minutes,
 * re-read every 30 seconds. Client-only (the server snapshot is null), so a
 * cached page never carries a stale countdown; null once the offer has ended.
 */
export function useTimeLeft(endsAt: string): { days: number; hours: number; minutes: number } | null {
  const end = Date.parse(endsAt);
  const msLeft = useSyncExternalStore(subscribeEvery30s, () => readMsLeft(end), noSnapshot);
  if (msLeft === null || msLeft <= 0) return null;
  const totalMinutes = Math.floor(msLeft / 60_000);
  return {
    days: Math.floor(totalMinutes / (24 * 60)),
    hours: Math.floor((totalMinutes % (24 * 60)) / 60),
    minutes: totalMinutes % 60,
  };
}

/** Rounded to the minute so the snapshot is stable between ticks. */
function readMsLeft(end: number): number | null {
  if (!Number.isFinite(end)) return null;
  return Math.floor((end - Date.now()) / 60_000) * 60_000;
}

function subscribeEvery30s(onChange: () => void) {
  const timer = setInterval(onChange, 30_000);
  return () => clearInterval(timer);
}

const noSnapshot = () => null;

/** "Ends in 3d 4h 12m", in whatever words `format` gives it; nothing once ended. */
export function OfferCountdown({
  endsAt,
  format,
  className,
}: {
  endsAt: string;
  format: (left: { days: number; hours: number; minutes: number }) => string;
  className?: string;
}) {
  const left = useTimeLeft(endsAt);
  if (!left) return null;
  return (
    <span className={className} aria-live="off">
      {format(left)}
    </span>
  );
}
