'use client';

import React from 'react';
import { Link } from '@/i18n/routing';
import { trackRelatedToolClick, type ToolName } from '@/lib/tool-analytics';

/** The one interactive piece of `RelatedTools`: a link that records the hop. */
export function RelatedToolLink({
  fromTool,
  toTool,
  className,
  children,
}: {
  fromTool: string;
  toTool: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={`/tools/${toTool}`}
      onClick={() => trackRelatedToolClick(fromTool as ToolName, toTool as ToolName)}
      className={className}
    >
      {children}
    </Link>
  );
}
