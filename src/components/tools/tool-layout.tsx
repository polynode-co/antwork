import React from 'react';

interface ToolLayoutProps {
  children: React.ReactNode;
}

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export default function ToolLayout({ children }: ToolLayoutProps) {
  return (
    <div className="min-h-screen bg-[#FDFCF9] text-[#1A1A1A]">
      {children}
    </div>
  );
}

export { Container };
