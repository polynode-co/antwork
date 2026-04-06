import React from 'react';

interface ToolLayoutProps {
  children: React.ReactNode;
}

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export default function ToolLayout({ children }: ToolLayoutProps) {
  return (
    <div className="min-h-screen bg-[#0A0A0A]">
      {children}
    </div>
  );
}

export { Container };
