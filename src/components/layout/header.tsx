import React from 'react';
import { Button } from '@/components/ui/button';
import Image from 'next/image';
import { useAuth } from '@/components/auth/auth-context';
import { useRouter } from 'next/navigation';

interface HeaderProps {
  onGetStarted?: () => void;
  onSignIn?: () => void;
  onViewPricing?: () => void;
  onBackToLanding?: () => void;
  showPricing?: boolean;
}

export function Header({ 
  onGetStarted, 
  onSignIn, 
  onViewPricing, 
  onBackToLanding,
  showPricing = true 
}: HeaderProps) {
  const { user, logout } = useAuth();
  const router = useRouter();
  
  const handleLogoClick = () => {
    if (onBackToLanding) {
      onBackToLanding();
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleHomeClick = () => {
    if (user) {
      router.push('/home');
    }
  };

  const handleAuthClick = async () => {
    if (user) {
      try {
        await logout();
        router.push('/');
      } catch (error) {
        console.error('Logout error:', error);
        // Even if logout fails, redirect to home
        router.push('/');
      }
    } else if (onSignIn) {
      onSignIn();
    }
  };

  return (
    <header className="relative sticky top-0 z-50 shadow-sm backdrop-blur-sm">
      <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-palette-gold/30 to-transparent blur-[0.5px]"></div>
      <div className="container mx-auto px-6 py-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div 
              className="w-10 h-10 bg-palette-gold rounded-lg flex items-center justify-center shadow-sm cursor-pointer hover:shadow-md transition-shadow duration-200"
              onClick={handleLogoClick}
            >
              <Image src="/logo.png" alt={`${process.env.NEXT_PUBLIC_APP_NAME || 'Your SaaS Name'} Logo`} width={24} height={24} />
            </div>
            <span 
              className="text-2xl font-bold text-palette-navy cursor-pointer hover:opacity-80 transition-opacity duration-200"
              onClick={handleLogoClick}
            >
              {process.env.NEXT_PUBLIC_APP_NAME || 'Your SaaS Name'}
            </span>
          </div>
          <div className="flex items-center gap-4">
            {showPricing && onViewPricing && (
              <Button variant="ghost" onClick={onViewPricing} className="hover:bg-palette-gold/10 text-palette-navy">
                Pricing
              </Button>
            )}
            {user && (
              <Button variant="ghost" onClick={handleHomeClick} className="hover:bg-palette-gold/10 text-palette-navy">
                Dashboard
              </Button>
            )}
            {onSignIn && (
              <Button variant="ghost" onClick={handleAuthClick} className="hover:bg-palette-gold/10 text-palette-navy">
                {user ? 'Sign Out' : 'Sign In'}
              </Button>
            )}
            {onGetStarted && !user && (
              <Button 
                onClick={onGetStarted} 
                className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy font-semibold shadow-sm"
              >
                Get Started
              </Button>
            )}
          </div>
        </div>
      </div>
    </header>
  );
} 
