import { ButtonHTMLAttributes, forwardRef } from 'react';
import { cn } from '@/lib/utils';

interface CorporateButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: React.ReactNode;
  loading?: boolean;
}

export const CorporateButton = forwardRef<HTMLButtonElement, CorporateButtonProps>(
  ({ children, className, disabled, loading, ...props }, ref) => {
    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        className={cn(
          'inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg',
          'bg-palette-navy hover:bg-palette-navy/90',
          'dark:bg-palette-orange dark:hover:bg-palette-orange/90',
          'text-white font-semibold',
          'transition-colors duration-200',
          'disabled:opacity-50 disabled:cursor-not-allowed',
          className
        )}
        {...props}
      >
        {loading ? (
          <>
            {children}
            <span className="animate-spin">⏳</span>
          </>
        ) : (
          children
        )}
      </button>
    );
  }
);

CorporateButton.displayName = 'CorporateButton';

