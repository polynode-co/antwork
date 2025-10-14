'use client'

import React from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { SocialConnectionsSettings } from '@/components/forms/social/social-connections-settings';
import { useProject } from '@/contexts/project-context';
import { Share2 } from 'lucide-react';
import type { Project } from '@/types/database';

interface SocialsDialogProps {
  trigger: React.ReactNode;
  project: Project;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function SocialsDialog({ trigger, project, open: controlledOpen, onOpenChange }: SocialsDialogProps) {
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const { refreshCurrentProject } = useProject();
  
  const isOpen = controlledOpen !== undefined ? controlledOpen : dialogOpen;
  const setIsOpen = onOpenChange || setDialogOpen;

  // Refresh project when dialog closes
  const handleOpenChange = async (open: boolean) => {
    if (!open) {
      // Dialog is closing - refresh project data
      await refreshCurrentProject();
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
            Social Connections - {project.name}
          </DialogTitle>
        </DialogHeader>
        
        <div className="space-y-6">
          <SocialConnectionsSettings
            projectId={project.id}
            currentConnections={project.settings.socialMediaConnections}
            selectedAccounts={project.settings.selectedSocialAccounts}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
