'use client';

import { useSyncExternalStore } from 'react';

/** Whole days, hours, minutes and seconds left. */
export interface TimeLeft {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

/**
 * Split milliseconds into whole days, hours, minutes and seconds; null once
 * nothing is left. Pure, so the hook and the tests share it.
 */
export function splitTimeLeft(msLeft: number | null): TimeLeft | null {
  if (msLeft === null || !Number.isFinite(msLeft) || msLeft < 1000) return null;
  const totalSeconds = Math.floor(msLeft / 1000);
  return {
    days: Math.floor(totalSeconds / 86_400),
    hours: Math.floor((totalSeconds % 86_400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
  };
}

/**
 * Time left until a time-limited offer ends, to the second, re-read every
 * second. Client-only (the server snapshot is null), so a cached page never
 * carries a stale countdown; null once the offer has ended.
 */
export function useTimeLeft(endsAt: string): TimeLeft | null {
  const end = Date.parse(endsAt);
  const msLeft = useSyncExternalStore(subscribeEverySecond, () => readMsLeft(end), noSnapshot);
  return splitTimeLeft(msLeft);
}

/** Rounded to the second so the snapshot is stable between ticks. */
function readMsLeft(end: number): number | null {
  if (!Number.isFinite(end)) return null;
  return Math.floor((end - Date.now()) / 1000) * 1000;
}

function subscribeEverySecond(onChange: () => void) {
  const timer = setInterval(onChange, 1000);
  return () => clearInterval(timer);
}

const noSnapshot = () => null;

/** "Ends in 3d 4h 12m 9s", in whatever words `format` gives it; nothing once ended. */
export function OfferCountdown({
  endsAt,
  format,
  className,
}: {
  endsAt: string;
  format: (left: TimeLeft) => string;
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
