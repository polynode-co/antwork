import React from 'react';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';

interface ToolLayoutProps {
  children: React.ReactNode;
  /** The page's closing line and button, shown in the footer's CTA row. */
  cta?: { title: string; description?: string; action?: React.ReactNode };
}

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export default function ToolLayout({ children, cta }: ToolLayoutProps) {
  return (
    <div className="min-h-screen bg-[#FDFCF9] text-[#1A1A1A] flex flex-col">
      <LandingHeader />
      <main className="flex-1">{children}</main>
      <LandingFooter cta={cta} />
    </div>
  );
}

export { Container };
