'use client'

import { useAuth } from '@/components/auth/auth-context';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';

export function TrialBanner() {
  const { userProfile } = useAuth();
  const router = useRouter();
  const [daysRemaining, setDaysRemaining] = useState<number | null>(null);
  const [isInTrial, setIsInTrial] = useState(false);

  useEffect(() => {
    if (!userProfile) return;

    // DEVELOPMENT MODE: Just check trial end date
    // In production, you would check subscription status here
    if (userProfile.trialEndDate) {
      const trialEnd = typeof userProfile.trialEndDate === 'object' && 'toDate' in userProfile.trialEndDate
        ? (userProfile.trialEndDate as unknown as { toDate: () => Date }).toDate()
        : new Date(userProfile.trialEndDate);
      
      const now = new Date();
      const remaining = Math.ceil((trialEnd.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
      
      if (remaining > 0) {
        setDaysRemaining(remaining);
        setIsInTrial(true);
      } else {
        setIsInTrial(false);
      }
    }
  }, [userProfile]);

  if (!isInTrial || daysRemaining === null) {
    return null;
  }

  return (
    <Alert className="mb-4 bg-blue-50 border-blue-200">
      <Clock className="h-4 w-4 text-blue-600" />
      <AlertDescription className="flex items-center justify-between">
        <span className="text-sm text-blue-900">
          {daysRemaining === 1 
            ? 'Your trial ends tomorrow' 
            : `${daysRemaining} days left in your trial`}
        </span>
        <Button
          variant="outline"
          size="sm"
          onClick={() => router.push('/pricing')}
          className="ml-4 border-blue-300 text-blue-700 hover:bg-blue-100"
        >
          Upgrade Now
        </Button>
      </AlertDescription>
    </Alert>
  );
}

