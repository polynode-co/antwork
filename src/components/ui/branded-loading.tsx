import Image from 'next/image';

interface BrandedLoadingProps {
  message?: string;
  size?: 'sm' | 'md' | 'lg';
}

export function BrandedLoading({ message = 'Loading...', size = 'md' }: BrandedLoadingProps) {
  const sizeClasses = {
    sm: 'w-8 h-8',
    md: 'w-10 h-10',
    lg: 'w-16 h-16'
  };

  const textSizeClasses = {
    sm: 'text-sm',
    md: 'text-base',
    lg: 'text-lg'
  };

  return (
    <div className="min-h-screen bg-palette-cream flex items-center justify-center">
      <div className="text-center space-y-6">
        <Image 
          src="/logo.svg" 
          alt="antwork" 
          width={size === 'lg' ? 64 : size === 'md' ? 48 : 32} 
          height={size === 'lg' ? 64 : size === 'md' ? 48 : 32} 
          className={`${sizeClasses[size]} mx-auto opacity-90`} 
        />
        <div className="space-y-3">
          <div className="w-10 h-10 border-3 border-palette-gold border-t-transparent rounded-full animate-spin mx-auto"></div>
          <p className={`text-palette-navy font-medium ${textSizeClasses[size]}`}>{message}</p>
        </div>
      </div>
    </div>
  );
}

interface InlineLoadingProps {
  message?: string;
  size?: 'sm' | 'md' | 'lg';
}

export function InlineLoading({ message = 'Loading...', size = 'md' }: InlineLoadingProps) {
  const sizeClasses = {
    sm: 'w-6 h-6 border-2',
    md: 'w-8 h-8 border-2',
    lg: 'w-10 h-10 border-3'
  };

  const textSizeClasses = {
    sm: 'text-xs',
    md: 'text-sm',
    lg: 'text-base'
  };

  return (
    <div className="flex flex-col items-center justify-center space-y-2 py-8">
      <div className={`${sizeClasses[size]} border-palette-gold border-t-transparent rounded-full animate-spin`}></div>
      <p className={`text-palette-navy ${textSizeClasses[size]}`}>{message}</p>
    </div>
  );
}

