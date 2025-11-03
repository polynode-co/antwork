'use client';

import React, { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { Loader2, ExternalLink } from 'lucide-react';
import type { SocialAccount } from '@/types/database';

interface DiscordWebhookDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  account: SocialAccount | null;
  onUpdate?: () => void;
}

export function DiscordWebhookDialog({
  open,
  onOpenChange,
  account,
  onUpdate,
}: DiscordWebhookDialogProps) {
  const [webhookUrl, setWebhookUrl] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isValidating, setIsValidating] = useState(false);

  React.useEffect(() => {
    if (open && account) {
      // Pre-fill with existing webhook URL if available
      setWebhookUrl(account.webhookUrl || '');
    }
  }, [open, account]);

  const validateWebhookUrl = (url: string): string | null => {
    if (!url.trim()) {
      return 'Webhook URL is required';
    }
    const pattern = /^https:\/\/discord\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/;
    if (!pattern.test(url.trim())) {
      return 'Invalid webhook URL format. Must be: https://discord.com/api/webhooks/{id}/{token}';
    }
    return null;
  };

  const handleSave = async () => {
    if (!account) return;

    const validationError = validateWebhookUrl(webhookUrl);
    if (validationError) {
      toast.error(validationError);
      return;
    }

    setIsLoading(true);
    try {
      const response = await fetch('/api/socials/discord/webhook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          accountId: account.id,
          webhookUrl: webhookUrl.trim(),
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to update webhook URL');
      }

      toast.success('Webhook URL configured successfully!');
      onOpenChange(false);
      if (onUpdate) {
        onUpdate();
      }
    } catch (error) {
      console.error('Error updating webhook URL:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to update webhook URL');
    } finally {
      setIsLoading(false);
    }
  };

  const handleTestWebhook = async () => {
    if (!webhookUrl.trim()) {
      toast.error('Please enter a webhook URL first');
      return;
    }

    const validationError = validateWebhookUrl(webhookUrl);
    if (validationError) {
      toast.error(validationError);
      return;
    }

    setIsValidating(true);
    try {
      // Test the webhook by sending a test message
      const response = await fetch(webhookUrl.trim(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          content: '✅ Test message from Antwork - Your Discord webhook is working correctly!',
          username: 'Antwork',
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Webhook test failed: ${response.status} ${errorText}`);
      }

      toast.success('Webhook test successful! Check your Discord channel.');
    } catch (error) {
      console.error('Webhook test error:', error);
      toast.error(error instanceof Error ? error.message : 'Webhook test failed');
    } finally {
      setIsValidating(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-white border-gray-300 max-w-md">
        <DialogHeader>
          <DialogTitle className="text-palette-navy font-bold">
            Configure Discord Webhook
          </DialogTitle>
          <DialogDescription className="text-gray-600">
            To post to Discord, you need to configure a webhook URL for your channel.
            {account && (
              <span className="block mt-1 text-sm">
                Account: <strong>{account.accountName}</strong>
              </span>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <Label htmlFor="webhook-url" className="text-sm font-medium text-palette-navy">
              Webhook URL <span className="text-destructive">*</span>
            </Label>
            <Input
              id="webhook-url"
              type="url"
              placeholder="https://discord.com/api/webhooks/..."
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              className="bg-palette-cream border-gray-300 focus:border-palette-navy/20"
              disabled={isLoading || isValidating}
            />
            <p className="text-xs text-gray-500">
              Get your webhook URL from Discord: Server Settings → Integrations → Webhooks → New Webhook
            </p>
            <a
              href="https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks"
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-palette-navy hover:underline inline-flex items-center gap-1"
            >
              Learn more about Discord webhooks <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 space-y-3">
            <p className="text-sm text-blue-900 font-semibold mb-2">📋 Step-by-Step Guide:</p>
            <div className="space-y-2 text-xs text-blue-800">
              <div className="flex gap-2">
                <span className="font-bold text-blue-900">1.</span>
                <span>Open your Discord app (desktop or web browser)</span>
              </div>
              <div className="flex gap-2">
                <span className="font-bold text-blue-900">2.</span>
                <span>Navigate to the Discord server where you want to post</span>
              </div>
              <div className="flex gap-2">
                <span className="font-bold text-blue-900">3.</span>
                <span>Right-click on the server name (top left) → <strong>&quot;Server Settings&quot;</strong></span>
              </div>
              <div className="flex gap-2">
                <span className="font-bold text-blue-900">4.</span>
                <span>In the left sidebar, click <strong>&quot;Integrations&quot;</strong></span>
              </div>
              <div className="flex gap-2">
                <span className="font-bold text-blue-900">5.</span>
                <span>Click <strong>&quot;New Webhook&quot;</strong> button (or &quot;Create Webhook&quot;)</span>
              </div>
              <div className="flex gap-2">
                <span className="font-bold text-blue-900">6.</span>
                <span>Select the <strong>channel</strong> where you want posts to appear</span>
              </div>
              <div className="flex gap-2">
                <span className="font-bold text-blue-900">7.</span>
                <span>Give it a name (e.g., &quot;Antwork Posts&quot;) and optionally upload an avatar</span>
              </div>
              <div className="flex gap-2">
                <span className="font-bold text-blue-900">8.</span>
                <span>Click <strong>&quot;Copy Webhook URL&quot;</strong> button</span>
              </div>
              <div className="flex gap-2">
                <span className="font-bold text-blue-900">9.</span>
                <span>Paste the URL in the field above and click <strong>&quot;Save&quot;</strong></span>
              </div>
            </div>
            <div className="mt-3 pt-3 border-t border-blue-300">
              <p className="text-xs text-blue-700">
                <strong>💡 Tip:</strong> Each channel needs its own webhook URL. You can create multiple webhooks for different channels.
              </p>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-3 pt-4 border-t border-gray-200">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="bg-palette-cream border-gray-300 text-gray-700 hover:bg-palette-cream/80"
            disabled={isLoading || isValidating}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={handleTestWebhook}
            className="bg-white border-gray-300 text-gray-700 hover:bg-gray-50"
            disabled={isLoading || isValidating || !webhookUrl.trim()}
          >
            {isValidating ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Testing...
              </>
            ) : (
              'Test Webhook'
            )}
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            className="bg-palette-gold text-palette-navy hover:bg-palette-gold/90"
            disabled={isLoading || isValidating || !webhookUrl.trim()}
          >
            {isLoading ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Saving...
              </>
            ) : (
              'Save'
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

