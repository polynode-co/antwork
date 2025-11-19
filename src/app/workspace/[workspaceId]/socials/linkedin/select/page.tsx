'use client';

import { useEffect, useState, useCallback } from 'react';
import { useSearchParams, useRouter, useParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { toast } from 'sonner';
import { Checkbox } from '@/components/ui/checkbox';
import { Building2, User } from 'lucide-react';
import Image from 'next/image';

interface LinkedInAccount {
  id: string;
  name: string;
  handle?: string;
  type: 'personal' | 'organization';
  profileImageUrl?: string;
}

export default function LinkedInAccountSelectPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const params = useParams();
  const workspaceId = params.workspaceId as string;

  const [accounts, setAccounts] = useState<LinkedInAccount[]>([]);
  const [selectedAccounts, setSelectedAccounts] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);

  const fetchAccountData = useCallback(async (sessionId: string) => {
    try {
      setLoading(true);
      const response = await fetch(`/api/socials/linkedin/accounts?sessionId=${sessionId}`);
      
      if (!response.ok) {
        throw new Error('Failed to fetch account data');
      }

      const data = await response.json();
      setAccounts(data.accounts || []);
      
      // Pre-select all accounts by default
      const allIds = new Set<string>((data.accounts || []).map((acc: LinkedInAccount) => acc.id));
      setSelectedAccounts(allIds);
    } catch (error) {
      console.error('Error fetching account data:', error);
      toast.error('Failed to load LinkedIn accounts. Please try connecting again.');
      router.push(`/workspace/${workspaceId}/socials`);
    } finally {
      setLoading(false);
    }
  }, [router, workspaceId]);

  useEffect(() => {
    const sessionIdParam = searchParams.get('sessionId');
    if (!sessionIdParam) {
      toast.error('Invalid session. Please try connecting again.');
      router.push(`/workspace/${workspaceId}/socials`);
      return;
    }
    setSessionId(sessionIdParam);
    fetchAccountData(sessionIdParam);
  }, [searchParams, workspaceId, router, fetchAccountData]);

  const handleToggleAccount = (accountId: string) => {
    const newSelected = new Set(selectedAccounts);
    if (newSelected.has(accountId)) {
      newSelected.delete(accountId);
    } else {
      newSelected.add(accountId);
    }
    setSelectedAccounts(newSelected);
  };

  const handleSave = async () => {
    if (selectedAccounts.size === 0) {
      toast.error('Please select at least one account to connect');
      return;
    }

    if (!sessionId) {
      toast.error('Invalid session. Please try connecting again.');
      return;
    }

    try {
      setSaving(true);
      const response = await fetch('/api/socials/linkedin/select', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sessionId,
          selectedAccountIds: Array.from(selectedAccounts),
        }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to connect accounts');
      }

      const responseData = await response.json();
      toast.success(`Successfully connected ${selectedAccounts.size} LinkedIn account(s)`);
      
      // Redirect based on onboarding flag
      if (responseData.onboarding) {
        router.push(`/onboarding?success=linkedin_connected`);
      } else {
        router.push(`/workspace/${workspaceId}/socials?success=linkedin_connected`);
      }
    } catch (error) {
      console.error('Error saving selected accounts:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to connect accounts');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <BrandedLoading message="Loading LinkedIn accounts..." />;
  }

  if (accounts.length === 0) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="mb-8">
          <h1 className="text-3xl font-bold">No Accounts Found</h1>
          <p className="text-gray-600 mt-2">We couldn&apos;t find any LinkedIn accounts associated with your email.</p>
        </div>
        <div className="mt-8 flex justify-center">
          <Button onClick={() => router.push(`/workspace/${workspaceId}/socials`)}>
            Back to Social Accounts
          </Button>
        </div>
      </div>
    );
  }

  const personalAccounts = accounts.filter(acc => acc.type === 'personal');
  const organizationAccounts = accounts.filter(acc => acc.type === 'organization');

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-8">
        <h1 className="text-3xl font-bold">Select LinkedIn Accounts</h1>
        <p className="text-gray-600 mt-2">Choose which LinkedIn accounts you&apos;d like to connect to your workspace. You can select your personal profile and/or business pages.</p>
      </div>

      <div className="mt-8 space-y-6">
        {/* Personal Accounts Section */}
        {personalAccounts.length > 0 && (
          <div>
            <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
              <User className="w-5 h-5" />
              Personal Account
            </h2>
            <div className="space-y-3">
              {personalAccounts.map((account) => (
                <Card
                  key={account.id}
                  className={`p-4 border-2 cursor-pointer transition-all ${
                    selectedAccounts.has(account.id)
                      ? 'border-palette-navy bg-palette-cream'
                      : 'border-gray-200 bg-white hover:border-gray-300'
                  }`}
                  onClick={() => handleToggleAccount(account.id)}
                >
                  <div className="flex items-center gap-4">
                    <Checkbox
                      checked={selectedAccounts.has(account.id)}
                      onCheckedChange={() => handleToggleAccount(account.id)}
                      onClick={(e) => e.stopPropagation()}
                    />
                    {account.profileImageUrl && (
                      <div className="relative w-12 h-12 rounded-full overflow-hidden border border-gray-200">
                        <Image
                          src={account.profileImageUrl}
                          alt={account.name}
                          fill
                          className="object-cover"
                        />
                      </div>
                    )}
                    <div className="flex-1">
                      <div className="font-medium">{account.name}</div>
                      {account.handle && (
                        <div className="text-sm text-gray-500">{account.handle}</div>
                      )}
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </div>
        )}

        {/* Organization Accounts Section */}
        {organizationAccounts.length > 0 && (
          <div>
            <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
              <Building2 className="w-5 h-5" />
              Business Accounts ({organizationAccounts.length})
            </h2>
            <div className="space-y-3">
              {organizationAccounts.map((account) => (
                <Card
                  key={account.id}
                  className={`p-4 border-2 cursor-pointer transition-all ${
                    selectedAccounts.has(account.id)
                      ? 'border-palette-navy bg-palette-cream'
                      : 'border-gray-200 bg-white hover:border-gray-300'
                  }`}
                  onClick={() => handleToggleAccount(account.id)}
                >
                  <div className="flex items-center gap-4">
                    <Checkbox
                      checked={selectedAccounts.has(account.id)}
                      onCheckedChange={() => handleToggleAccount(account.id)}
                      onClick={(e) => e.stopPropagation()}
                    />
                    {account.profileImageUrl && (
                      <div className="relative w-12 h-12 rounded-full overflow-hidden border border-gray-200">
                        <Image
                          src={account.profileImageUrl}
                          alt={account.name}
                          fill
                          className="object-cover"
                        />
                      </div>
                    )}
                    <div className="flex-1">
                      <div className="font-medium">{account.name}</div>
                      {account.handle && (
                        <div className="text-sm text-gray-500">{account.handle}</div>
                      )}
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex gap-4 justify-end pt-6 border-t">
          <Button
            variant="outline"
            onClick={() => router.push(`/workspace/${workspaceId}/socials`)}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button
            onClick={handleSave}
            disabled={saving || selectedAccounts.size === 0}
          >
            {saving ? 'Connecting...' : `Connect ${selectedAccounts.size} Account(s)`}
          </Button>
        </div>
      </div>
    </div>
  );
}

