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

  const handleSaveComplete = async () => {
    // Refresh project data to update available platforms
    await refreshCurrentProject();
    // Close the dialog
    setIsOpen(false);
  };

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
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
            onSaveComplete={handleSaveComplete}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
