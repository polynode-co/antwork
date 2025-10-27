'use client';

import { useParams, useRouter } from 'next/navigation';
import { useWorkspace } from '@/contexts/workspace-context';
import { useAuth } from '@/components/auth/auth-context';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ArrowLeft, Share2 } from 'lucide-react';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { toast } from 'sonner';
import { SocialConnectionCard } from '@/components/ui/social-connection-card';
import { Button } from '@/components/ui/button';

export default function AddSocialPage() {
  const { currentWorkspace, loading } = useWorkspace();
  const { user } = useAuth();
  const router = useRouter();
  const params = useParams();
  const workspaceId = params.workspaceId as string;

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
        {/* Header Section */}
        <div className="mb-8">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push(`/workspace/${workspaceId}/socials`)}
            className="mb-4 text-palette-navy hover:bg-palette-gold/10"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Social Connections
          </Button>

          <div className="flex items-center gap-3 mb-3">
            <div className="p-2 rounded-lg bg-palette-navy/5">
              <Share2 className="w-8 h-8 text-palette-navy" />
            </div>
            <h1 className="text-4xl font-bold text-palette-navy tracking-tight">Add Social Account</h1>
          </div>
          <p className="text-palette-navy/60 text-lg">
            Connect a new social media account to {currentWorkspace.name}
          </p>
        </div>

        {/* Social Connections */}
        <Card className="bg-white border-gray-300 shadow-sm">
          <CardHeader className="border-b border-gray-200 bg-gradient-to-r from-palette-cream/30 to-transparent pb-6">
            <CardTitle className="text-2xl text-palette-navy">Available Platforms</CardTitle>
          </CardHeader>
          <CardContent className="pt-8 pb-8">
            <div className="space-y-4">
              {/* LinkedIn */}
              <SocialConnectionCard
                platform="linkedin"
                isConnected={false}
                onConnect={() => handleConnect('linkedin')}
              />

              {/* X */}
              <SocialConnectionCard
                platform="x"
                isConnected={false}
                onConnect={() => handleConnect('x')}
              />

              {/* Facebook */}
              <SocialConnectionCard
                platform="facebook"
                isConnected={false}
                onConnect={() => handleConnect('facebook')}
              />

              {/* Threads */}
              <SocialConnectionCard
                platform="threads"
                isConnected={false}
                onConnect={() => handleConnect('threads')}
              />
            </div>
          </CardContent>
        </Card>

        {/* Information Section */}
        <div className="mt-8">
          <Card className="bg-blue-50 border-blue-200 shadow-sm">
            <CardHeader className="pb-4">
              <CardTitle className="text-lg text-blue-900">What happens when you connect?</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3 text-sm text-blue-800">
                <div className="flex items-start gap-2">
                  <span className="text-blue-600 mt-0.5">•</span>
                  <span>You&apos;ll be redirected to the platform&apos;s secure login page</span>
                </div>
                <div className="flex items-start gap-2">
                  <span className="text-blue-600 mt-0.5">•</span>
                  <span>We&apos;ll request only the minimum permissions needed to post content</span>
                </div>
                <div className="flex items-start gap-2">
                  <span className="text-blue-600 mt-0.5">•</span>
                  <span>Your credentials are encrypted and securely stored</span>
                </div>
                <div className="flex items-start gap-2">
                  <span className="text-blue-600 mt-0.5">•</span>
                  <span>You can disconnect or manage accounts anytime from the main socials page</span>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
