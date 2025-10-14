'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

export default function SettingsPage() {
  const router = useRouter();

  useEffect(() => {
    // Redirect to profile settings by default
    router.replace('/settings/profile');
  }, [router]);

  return (
    <div className="flex items-center justify-center min-h-screen bg-palette-cream">
      <div className="text-center space-y-4">
        <div className="w-8 h-8 border-2 border-palette-gold border-t-transparent rounded-full animate-spin mx-auto"></div>
        <p className="text-palette-navy">Redirecting to settings...</p>
      </div>
    </div>
  );
}
