'use client';

import { usePathname } from 'next/navigation';
import { StartLink } from '@/components/marketing/start-link';
import { raisedButtonClass } from '@/components/ui/raised-button';
import { trackCTAClick, type ToolName } from '@/lib/tool-analytics';

const TOOL_PATHS: Array<[string, ToolName]> = [
  ['/engagement-calculator', 'engagement-calculator'],
  ['/character-counter', 'character-counter'],
  ['/font-generator', 'font-generator'],
  ['/image-size-guide', 'image-size-guide'],
  ['/username-checker', 'username-checker'],
  ['/best-time-to-post', 'best-time-to-post'],
  ['/linkedin-text-formatter', 'linkedin-text-formatter'],
  ['/post-ideas', 'post-ideas'],
  ['/instagram-grid-planner', 'instagram-grid-planner'],
  ['/thread-maker', 'thread-maker'],
  ['/hashtag-generator', 'hashtag-generator'],
];

/**
 * A tool page's closing button, rendered by the footer's CTA row.
 *
 * The tool pages used to end on their own CTA card right above the footer's,
 * so they asked twice (2026-10-09). The card's copy now goes to the footer
 * through `ToolLayout`'s `cta`, and this keeps the `bottom_cta` click event
 * the tool funnel counts.
 */
export function ToolFooterAction({ label }: { label: string }) {
  const pathname = usePathname();
  const tool = TOOL_PATHS.find(([path]) => pathname.includes(path))?.[1] ?? null;
  return (
    <StartLink
      label={label}
      onClick={() => tool && trackCTAClick(tool, 'bottom_cta')}
      className={raisedButtonClass('primary', 'lg', 'justify-center self-start md:self-end')}
    />
  );
}
