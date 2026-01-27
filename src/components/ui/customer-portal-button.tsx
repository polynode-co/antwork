'use client';

import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Settings, Loader2 } from 'lucide-react';
import { StripeService } from '@/services/stripe-service';
import { useAuth } from '@/components/auth/auth-context';

interface CustomerPortalButtonProps {
  customerId: string;
  children: React.ReactNode;
  className?: string;
  variant?: 'default' | 'outline' | 'secondary' | 'ghost' | 'link' | 'destructive';
  size?: 'default' | 'sm' | 'lg' | 'icon';
  disabled?: boolean;
  returnUrl?: string;
  onSuccess?: () => void;
  onError?: (error: string) => void;
}

export function CustomerPortalButton({
  customerId,
  children,
  className,
  variant = 'outline',
  size = 'default',
  disabled = false,
  returnUrl,
  onSuccess,
  onError,
}: CustomerPortalButtonProps) {
  const [isLoading, setIsLoading] = useState(false);
  const { user } = useAuth();

  const handlePortalRedirect = async () => {
    if (isLoading || disabled || !user) return;

    setIsLoading(true);

    try {
      const token = await user.getIdToken();
      const { url } = await StripeService.createCustomerPortalSession({
        customerId,
        returnUrl: returnUrl || `${window.location.origin}/home`,
      }, token);

      StripeService.redirectToCustomerPortal(url);
      onSuccess?.();
    } catch (error) {
      console.error('Customer portal error:', error);
      const errorMessage = error instanceof Error ? error.message : 'Failed to access customer portal';
      onError?.(errorMessage);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Button
      onClick={handlePortalRedirect}
      disabled={disabled || isLoading}
      className={className}
      variant={variant}
      size={size}
    >
      {isLoading ? (
        <>
          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
          Loading...
        </>
      ) : (
        <>
          <Settings className="w-4 h-4 mr-2" />
          {children}
        </>
      )}
    </Button>
  );
} 