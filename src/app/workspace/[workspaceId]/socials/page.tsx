'use client';

import { useEffect, useState, useCallback } from 'react';
import { useSearchParams, useRouter, useParams } from 'next/navigation';
import { useWorkspace } from '@/contexts/workspace-context';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Share2, Trash2, RefreshCw, ArrowLeft } from 'lucide-react';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth/auth-context';
import { db } from '@/lib/firebase';
import { collection, query, where, getDocs, doc, updateDoc } from 'firebase/firestore';
import type { SocialAccount } from '@/types/database';
import Image from 'next/image';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { SocialIconButton } from '@/components/socials/social-icon-button';

export default function SocialsPage() {
  const { currentWorkspace, loading } = useWorkspace();
  const { user } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const params = useParams();
  const workspaceId = params.workspaceId as string;
  
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(true);
  const [disconnectDialogOpen, setDisconnectDialogOpen] = useState(false);
  const [pendingDisconnect, setPendingDisconnect] = useState<{
    accountId: string;
    accountName: string;
    platform: string;
  } | null>(null);
  const [syncing, setSyncing] = useState<'facebook' | 'linkedin' | null>(null);

  // Handle success and error messages from OAuth callbacks
  useEffect(() => {
    const success = searchParams.get('success');
    const error = searchParams.get('error');

    if (success) {
      switch (success) {
        case 'x_connected':
          toast.success('X (Twitter) account connected successfully!');
          break;
        case 'linkedin_connected':
          toast.success('LinkedIn account connected successfully!');
          break;
        case 'facebook_connected':
          toast.success('Facebook account connected successfully!');
          break;
        case 'threads_connected':
          toast.success('Threads account connected successfully!');
          break;
        default:
          toast.success('Social account connected successfully!');
      }
      // Clear the success parameter from URL and reload accounts
      window.history.replaceState({}, '', window.location.pathname);
      loadSocialAccounts();
    } else if (error) {
      switch (error) {
        case 'x_auth_failed':
          toast.error('Failed to connect X (Twitter) account. Please try again.');
          break;
        case 'linkedin_auth_failed':
          toast.error('Failed to connect LinkedIn account. Please try again.');
          break;
        case 'facebook_connection_failed':
          toast.error('Failed to connect Facebook account. Please try again.');
          break;
        case 'threads_auth_failed':
          toast.error('Failed to connect Threads account. Please try again.');
          break;
        case 'connection_failed':
          toast.error('Failed to connect social account. Please try again.');
          break;
        case 'token_exchange_failed':
          toast.error('Authentication failed. Please try connecting again.');
          break;
        case 'profile_fetch_failed':
          toast.error('Failed to fetch profile information. Please try again.');
          break;
        default:
          toast.error('An error occurred while connecting your account.');
      }
      // Clear the error parameter from URL
      window.history.replaceState({}, '', window.location.pathname);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const loadSocialAccounts = useCallback(async () => {
    if (!user?.uid || !currentWorkspace?.id) return;

    try {
      setAccountsLoading(true);
      const accountsRef = collection(db, 'social_accounts');
      const q = query(
        accountsRef,
        where('workspaceId', '==', currentWorkspace.id),
        where('ownerId', '==', user.uid),
        where('isActive', '==', true)
      );
      const snapshot = await getDocs(q);

      const accountsData: SocialAccount[] = [];
      snapshot.docs.forEach((docSnap) => {
        const data = docSnap.data();
        const account = {
          id: docSnap.id,
          ...data,
          connectedAt: data.connectedAt?.toDate(),
          lastSyncAt: data.lastSyncAt?.toDate(),
          expiresAt: data.expiresAt?.toDate(),
        } as SocialAccount;
        accountsData.push(account);
      });

      setAccounts(accountsData);
    } catch (error) {
      console.error('Error loading social accounts:', error);
      toast.error('Failed to load social accounts');
    } finally {
      setAccountsLoading(false);
    }
  }, [user?.uid, currentWorkspace?.id]);

  useEffect(() => {
    if (currentWorkspace?.id && user?.uid) {
      loadSocialAccounts();
    }
  }, [currentWorkspace?.id, user?.uid, loadSocialAccounts]);

  const handleDisconnectAccount = (accountId: string, accountName: string, platform: string) => {
    setPendingDisconnect({ accountId, accountName, platform });
    setDisconnectDialogOpen(true);
  };

  const confirmDisconnect = async () => {
    if (!pendingDisconnect) return;

    const { accountId } = pendingDisconnect;

    try {
      // Mark account as inactive
      const accountRef = doc(db, 'social_accounts', accountId);
      await updateDoc(accountRef, {
        isActive: false,
        updatedAt: new Date(),
      });

      // Remove from local state
      setAccounts(prev => prev.filter(acc => acc.id !== accountId));

      toast.success(`${pendingDisconnect.accountName} disconnected successfully`);
    } catch (error) {
      console.error('Error disconnecting account:', error);
      toast.error('Failed to disconnect account');
    } finally {
      setDisconnectDialogOpen(false);
      setPendingDisconnect(null);
    }
  };

  const handleSync = async (platform: 'facebook' | 'linkedin') => {
    if (!user?.uid || !currentWorkspace?.id) {
      toast.error('You must be logged in to sync accounts');
      return;
    }

    setSyncing(platform);
    
    try {
      const response = await fetch(`/api/socials/${platform}/sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          userId: user.uid,
          workspaceId: currentWorkspace.id,
        }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to sync accounts');
      }

      await loadSocialAccounts();
      toast.success(`${platform === 'facebook' ? 'Facebook' : 'LinkedIn'} accounts synced successfully!`);
    } catch (error) {
      console.error(`Error syncing ${platform}:`, error);
      toast.error(error instanceof Error ? error.message : `Failed to sync ${platform} accounts`);
    } finally {
      setSyncing(null);
    }
  };

  const getPlatformIcon = (platform: string) => {
    switch (platform) {
      case 'linkedin':
        return { icon: 'in', color: 'bg-[#0A66C2]' };
      case 'x':
        return { icon: '𝕏', color: 'bg-black' };
      case 'facebook':
        return { icon: 'f', color: 'bg-[#1877F2]' };
      case 'threads':
        return { icon: '@', color: 'bg-black' };
      default:
        return { icon: '?', color: 'bg-gray-500' };
    }
  };

  const getPlatformName = (platform: string) => {
    switch (platform) {
      case 'linkedin':
        return 'LinkedIn';
      case 'x':
        return 'X (Twitter)';
      case 'facebook':
        return 'Facebook';
      case 'threads':
        return 'Threads';
      default:
        return platform;
    }
  };

  const handleConnect = async (platform: 'linkedin' | 'x' | 'facebook' | 'threads') => {
    if (!user?.uid) {
      toast.error('You must be logged in to connect social accounts');
      return;
    }

    if (platform === 'linkedin') {
      const url = new URL('/api/socials/linkedin', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      window.location.href = url.toString();
    } else if (platform === 'x') {
      const url = new URL('/api/socials/x', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      window.location.href = url.toString();
    } else if (platform === 'facebook') {
      const url = new URL('/api/socials/facebook', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      window.location.href = url.toString();
    } else if (platform === 'threads') {
      const token = await user.getIdToken();
      const url = new URL('/api/socials/threads', window.location.origin);
      url.searchParams.set('token', token);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      window.location.href = url.toString();
    }
  };

  if (loading || !currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full w-full">
        <BrandedLoading />
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-auto bg-palette-cream">
      <div className="max-w-7xl mx-auto p-6 md:p-8">
        {/* Header */}
        <div className="mb-8">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push(`/workspace/${workspaceId}/dashboard`)}
            className="mb-4 text-palette-navy hover:bg-palette-gold/10"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Dashboard
          </Button>

          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-palette-navy/5">
              <Share2 className="w-8 h-8 text-palette-navy" />
            </div>
            <div>
              <h1 className="text-4xl font-bold text-palette-navy tracking-tight">Social Connections</h1>
              <p className="text-palette-navy/60 text-lg">
                Connect and manage your social media accounts for {currentWorkspace.name}
              </p>
            </div>
          </div>
        </div>

        {/* Connect New Accounts Section */}
        <div className="mb-8">
          <div className="mb-4">
            <h2 className="text-xl font-semibold text-palette-navy mb-1">Connect Accounts</h2>
            <p className="text-gray-600 text-sm">
              Click on a platform to connect your account
            </p>
          </div>
          <div className="flex items-center gap-4 flex-wrap">
            <SocialIconButton
              platform="linkedin"
              onConnect={() => handleConnect('linkedin')}
            />
            <SocialIconButton
              platform="x"
              onConnect={() => handleConnect('x')}
            />
            <SocialIconButton
              platform="facebook"
              onConnect={() => handleConnect('facebook')}
            />
            <SocialIconButton
              platform="threads"
              onConnect={() => handleConnect('threads')}
            />
          </div>
        </div>

        {/* Connected Accounts */}
        {accountsLoading ? (
          <div className="flex items-center justify-center py-12">
            <BrandedLoading />
          </div>
        ) : accounts.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {accounts.map((account) => {
              const platformIcon = getPlatformIcon(account.platform);
              const platformName = getPlatformName(account.platform);
              
              return (
                <Card key={account.id} className="bg-white border-gray-300 shadow-sm hover:shadow-md transition-shadow">
                  <CardHeader className="pb-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-lg ${platformIcon.color} flex items-center justify-center`}>
                          <span className="text-white text-sm font-bold">{platformIcon.icon}</span>
                        </div>
                        <div>
                          <CardTitle className="text-lg text-palette-navy">{platformName}</CardTitle>
                          <CardDescription className="text-sm text-gray-500">
                            {account.accountType === 'organization' ? 'Company Page' : 
                             account.accountType === 'page' ? 'Business Account' : 'Personal Account'}
                          </CardDescription>
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDisconnectAccount(account.id, account.accountName, account.platform)}
                        className="text-red-600 hover:text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <div className="flex items-center gap-3 mb-4">
                      {account.profileImageUrl && (
                        <Image
                          src={account.profileImageUrl}
                          alt={account.accountName}
                          width={40}
                          height={40}
                          className="w-10 h-10 rounded-full"
                        />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="font-medium text-gray-900 truncate">{account.accountName}</p>
                          {account.platform === 'facebook' && account.accountType === 'page' && (
                            <Badge variant="secondary" className="text-xs">Business Account</Badge>
                          )}
                        </div>
                        <p className="text-sm text-gray-500 truncate">{account.accountHandle}</p>
                      </div>
                    </div>
                    
                    <div className="flex items-center justify-between">
                      <div className="text-xs text-gray-500">
                        Connected {account.connectedAt?.toLocaleDateString()}
                      </div>
                      {(account.platform === 'facebook' || account.platform === 'linkedin') && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleSync(account.platform as 'facebook' | 'linkedin')}
                          disabled={syncing === account.platform}
                          className="text-xs"
                        >
                          <RefreshCw className={`h-3 w-3 mr-1 ${syncing === account.platform ? 'animate-spin' : ''}`} />
                          Sync
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}

        {/* Disconnect Confirmation Dialog */}
        <AlertDialog open={disconnectDialogOpen} onOpenChange={setDisconnectDialogOpen}>
          <AlertDialogContent className="bg-white border-gray-300">
            <AlertDialogHeader>
              <AlertDialogTitle className="text-palette-navy font-bold">Disconnect Account</AlertDialogTitle>
              <AlertDialogDescription className="text-gray-600">
                Are you sure you want to disconnect {pendingDisconnect?.accountName}? 
                This will remove the connection and you&apos;ll need to reconnect to use it again.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="bg-palette-cream border-gray-300 text-gray-700 hover:bg-palette-cream/80">
                Cancel
              </AlertDialogCancel>
              <AlertDialogAction 
                onClick={confirmDisconnect} 
                className="bg-red-600 hover:bg-red-700 text-white"
              >
                Disconnect
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}

