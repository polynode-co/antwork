'use client';

import { useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { useWorkspace } from '@/contexts/workspace-context';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Share2, Network } from 'lucide-react';
import { SocialConnectionsSettings } from '@/components/forms/social/social-connections-settings';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { toast } from 'sonner';

export default function SocialsPage() {
  const { currentWorkspace, loading } = useWorkspace();
  const searchParams = useSearchParams();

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
      // Clear the success parameter from URL
      window.history.replaceState({}, '', window.location.pathname);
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
  }, [searchParams]);

  if (loading || !currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full w-full">
        <BrandedLoading />
      </div>
    );
  }

  return (
    <div className="flex justify-center w-full">
      <div className="w-full max-w-7xl">
        {/* Header Section */}
        <div className="mb-10">
          <div className="flex items-center gap-3 mb-3">
            <div className="p-2 rounded-lg bg-palette-navy/5">
              <Share2 className="w-8 h-8 text-palette-navy" />
            </div>
            <h1 className="text-4xl font-bold text-palette-navy tracking-tight">Social Connections</h1>
          </div>
          <p className="text-palette-navy/60 text-lg">
            Connect and manage your social media accounts for {currentWorkspace.name}
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Main Social Connections */}
          <div className="lg:col-span-2">
            <Card className="bg-white border-gray-300 shadow-sm">
              <CardHeader className="border-b border-gray-200 bg-gradient-to-r from-palette-cream/30 to-transparent pb-6">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-palette-navy/5">
                    <Network className="w-6 h-6 text-palette-navy" />
                  </div>
                  <div>
                    <CardTitle className="text-2xl text-palette-navy">Connected Accounts</CardTitle>
                    <CardDescription className="text-base mt-1">
                      Manage your social media connections and posting accounts
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="pt-8 pb-8">
                <SocialConnectionsSettings
                  workspaceId={currentWorkspace.id}
                  currentConnections={currentWorkspace.settings.socialMediaConnections}
                  selectedAccounts={currentWorkspace.settings.selectedSocialAccounts}
                />
              </CardContent>
            </Card>
          </div>

          {/* Sidebar Information */}
          <div className="lg:col-span-1 space-y-6">
            {/* Supported Platforms */}
            <Card className="bg-white border-gray-300 shadow-sm">
              <CardHeader className="pb-4">
                <CardTitle className="text-lg text-palette-navy">Supported Platforms</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-3">
                  <li className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-[#0A66C2] flex items-center justify-center">
                      <span className="text-white text-xs font-bold">in</span>
                    </div>
                    <div>
                      <p className="font-medium text-palette-navy">LinkedIn</p>
                      <p className="text-xs text-gray-500">Pages & Profiles</p>
                    </div>
                  </li>
                  <li className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-black flex items-center justify-center">
                      <span className="text-white text-xs font-bold">𝕏</span>
                    </div>
                    <div>
                      <p className="font-medium text-palette-navy">X (Twitter)</p>
                      <p className="text-xs text-gray-500">Personal accounts</p>
                    </div>
                  </li>
                  <li className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-[#1877F2] flex items-center justify-center">
                      <span className="text-white text-xs font-bold">f</span>
                    </div>
                    <div>
                      <p className="font-medium text-palette-navy">Facebook</p>
                      <p className="text-xs text-gray-500">Pages</p>
                    </div>
                  </li>
                  <li className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-black flex items-center justify-center">
                      <span className="text-white text-xs font-bold">@</span>
                    </div>
                    <div>
                      <p className="font-medium text-palette-navy">Threads</p>
                      <p className="text-xs text-gray-500">Personal accounts</p>
                    </div>
                  </li>
                </ul>
              </CardContent>
            </Card>

            {/* Connection Tips */}
            <Card className="bg-white border-gray-300 shadow-sm">
              <CardHeader className="pb-4">
                <CardTitle className="text-lg text-palette-navy">Connection Tips</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="text-sm text-gray-600 space-y-2.5">
                  <li className="flex items-start gap-2">
                    <span className="text-palette-navy mt-0.5">•</span>
                    <span>Connect multiple accounts per platform</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-palette-navy mt-0.5">•</span>
                    <span>Select which accounts to post to by default</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-palette-navy mt-0.5">•</span>
                    <span>Sync Facebook and LinkedIn pages to update available accounts</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-palette-navy mt-0.5">•</span>
                    <span>Disconnect accounts you no longer need</span>
                  </li>
                </ul>
              </CardContent>
            </Card>

            {/* Privacy Notice */}
            <Card className="bg-blue-50 border-blue-200 shadow-sm">
              <CardHeader className="pb-4">
                <CardTitle className="text-lg text-blue-900">Privacy & Security</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-blue-800 leading-relaxed">
                  Your social media credentials are securely stored and encrypted. We only request the minimum permissions needed to post on your behalf.
                </p>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}

