import React from 'react';
import Image from 'next/image';
import Link from 'next/link';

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
              name={process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'} 
              className="text-white"
              icon={<Image src="/logo.png" alt={`${process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'} Logo`} width={40} height={40} className="filter brightness-0 invert object-contain" />}
            />
          </div>
          <div className="text-center flex-1">
            <p className="text-white mb-2">© 2025 {process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'}. All rights reserved.</p>
            <div className="flex justify-center space-x-4 text-sm">
              <Link href="/privacy" className="text-white hover:text-palette-gold transition-colors">
                Privacy Policy
              </Link>
              <span className="text-white">•</span>
              <Link href="/terms" className="text-white hover:text-palette-gold transition-colors">
                Terms of Service
              </Link>
            </div>
          </div>
          <div className="w-24"></div> {/* Spacer to balance the layout */}
        </div>
      </div>
    </footer>
  );
}
