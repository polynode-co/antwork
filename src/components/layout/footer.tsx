import React from 'react';
import Image from 'next/image';

interface FooterProps {
  className?: string;
}

const Logo = ({ name, icon, className }: { name: string, icon: React.ReactNode, className?: string }) => (
  <div className={`flex items-center space-x-2 ${className || ''}`}>
    {icon}
    <span className="font-bold text-xl">{name}</span>
  </div>
);

export function Footer({ className }: FooterProps) {
  return (
    <footer className={`py-4 !bg-palette-navy border-t-0 text-white ${className || ''}`}>
      <div className="container mx-auto px-6">
        <div className="flex items-center justify-between">
          <div>
            <Logo 
              name="PostPilot" 
              className="text-white"
              icon={<Image src="/logo.png" alt="PostPilot Logo" width={40} height={40} className="filter brightness-0 invert" />}
            />
          </div>
          <div className="text-center flex-1">
            <p className="text-white">© 2025 PostPilot. All rights reserved.</p>
          </div>
          <div className="w-24"></div> {/* Spacer to balance the layout */}
        </div>
      </div>
    </footer>
  );
}
