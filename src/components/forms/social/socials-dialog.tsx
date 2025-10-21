'use client'

import React from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { SocialConnectionsSettings } from '@/components/forms/social/social-connections-settings';
import { useWorkspace } from '@/contexts/workspace-context';
import { Share2 } from 'lucide-react';
import type { Workspace } from '@/types/database';

interface SocialsDialogProps {
  trigger: React.ReactNode;
  workspace: Workspace;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function SocialsDialog({ trigger, workspace, open: controlledOpen, onOpenChange }: SocialsDialogProps) {
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const { refreshData } = useWorkspace();
  
  const isOpen = controlledOpen !== undefined ? controlledOpen : dialogOpen;
  const setIsOpen = onOpenChange || setDialogOpen;

  // Refresh workspace when dialog closes
  const handleOpenChange = async (open: boolean) => {
    if (!open) {
      // Dialog is closing - refresh workspace data
      await refreshData();
    }
    setIsOpen(open);
  };

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        {trigger}
      </DialogTrigger>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Share2 className="h-5 w-5" />
            Social Connections - {workspace.name}
          </DialogTitle>
        </DialogHeader>
        
        <div className="space-y-6">
          <SocialConnectionsSettings
            workspaceId={workspace.id}
            currentConnections={workspace.settings.socialMediaConnections}
            selectedAccounts={workspace.settings.selectedSocialAccounts}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
