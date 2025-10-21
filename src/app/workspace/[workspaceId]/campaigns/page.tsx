"use client"

import React from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { Plus, Megaphone, Edit, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { CreateCampaignDialog } from '@/components/forms/campaigns/create-campaign-form'
import { UpdateCampaignDialog } from '@/components/forms/campaigns/update-campaign-form'
import { DatabaseService } from '@/services/database-service'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Campaign } from '@/types/database'
import { BrandedLoading } from '@/components/ui/branded-loading'

export default function CampaignsPage() {
  const { currentWorkspace, campaigns, campaignsLoading, refreshData } = useWorkspace()
  const [updateDialogOpen, setUpdateDialogOpen] = React.useState(false)
  const [selectedCampaign, setSelectedCampaign] = React.useState<Campaign | null>(null)
  const [deletingCampaign, setDeletingCampaign] = React.useState<{ id: string; name: string } | null>(null)

  const handleCampaignCreated = async () => {
    await refreshData()
  }

  const handleCampaignUpdated = async () => {
    await refreshData()
    setUpdateDialogOpen(false)
    setSelectedCampaign(null)
  }

  const handleDeleteCampaign = async () => {
    if (!deletingCampaign) return

    try {
      // Delete all posts associated with the campaign
      const posts = await DatabaseService.getScheduledPostsByCampaign(deletingCampaign.id)
      
      // Delete each post
      for (const post of posts) {
        await DatabaseService.deleteScheduledPost(post.id)
      }

      // Delete the campaign
      await DatabaseService.deleteCampaign(deletingCampaign.id)

      await refreshData()
      setDeletingCampaign(null)
      toast.success("Campaign and all associated posts deleted successfully!")
    } catch (error) {
      console.error('Error deleting campaign:', error)
      toast.error("Failed to delete campaign")
    }
  }

  const handleEditClick = (campaign: Campaign) => {
    setSelectedCampaign(campaign)
    setUpdateDialogOpen(true)
  }

  if (!currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading />
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-auto bg-palette-cream">
      <div className="max-w-7xl mx-auto p-6 md:p-8">
        {/* Action Bar */}
        <div className="flex items-center justify-end mb-6">
          <CreateCampaignDialog
            workspaceId={currentWorkspace.id}
            onSuccess={handleCampaignCreated}
            trigger={
              <Button className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy">
                <Plus className="h-4 w-4 mr-2" />
                Create Campaign
              </Button>
            }
          />
        </div>

        {/* Campaigns Grid */}
        {campaignsLoading ? (
          <div className="flex items-center justify-center py-12">
            <BrandedLoading />
          </div>
        ) : campaigns.length === 0 ? (
          <Card className="border-gray-300 bg-white">
            <CardContent className="flex flex-col items-center justify-center py-12">
              <div className="w-16 h-16 bg-palette-gold/10 rounded-full flex items-center justify-center mb-4">
                <Megaphone className="h-8 w-8 text-palette-gold" />
              </div>
              <h3 className="text-lg font-semibold text-palette-navy mb-2">No campaigns yet</h3>
              <p className="text-palette-navy/60 text-sm text-center max-w-sm mb-6">
                Create your first campaign to start organizing your social media content
              </p>
              <CreateCampaignDialog
                workspaceId={currentWorkspace.id}
                onSuccess={handleCampaignCreated}
                trigger={
                  <Button className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy">
                    <Plus className="h-4 w-4 mr-2" />
                    Create Your First Campaign
                  </Button>
                }
              />
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {campaigns.map((campaign) => (
              <Card key={campaign.id} className="border-gray-300 bg-white hover:shadow-lg transition-shadow">
                <CardHeader>
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      <div className="w-10 h-10 bg-palette-blue/10 rounded-lg flex items-center justify-center flex-shrink-0">
                        <Megaphone className="h-5 w-5 text-palette-blue" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <CardTitle className="text-lg truncate text-palette-navy">
                          {campaign.name}
                        </CardTitle>
                        <CardDescription className="text-xs text-palette-navy/60">
                          {campaign.status.charAt(0).toUpperCase() + campaign.status.slice(1)}
                        </CardDescription>
                      </div>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  {campaign.description && (
                    <p className="text-sm text-palette-navy/70 mb-4 line-clamp-2">
                      {campaign.description}
                    </p>
                  )}
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleEditClick(campaign)}
                      className="flex-1 border-gray-300 hover:bg-black/5"
                    >
                      <Edit className="h-3.5 w-3.5 mr-1.5" />
                      Edit
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setDeletingCampaign({ id: campaign.id, name: campaign.name })}
                      className="border-red-300 text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Update Campaign Dialog */}
      {selectedCampaign && (
        <UpdateCampaignDialog
          campaign={selectedCampaign}
          onSuccess={handleCampaignUpdated}
          open={updateDialogOpen}
          onOpenChange={(open) => {
            setUpdateDialogOpen(open)
            if (!open) {
              setSelectedCampaign(null)
            }
          }}
          trigger={<div />}
        />
      )}

      {/* Delete Campaign Confirmation Dialog */}
      <AlertDialog open={!!deletingCampaign} onOpenChange={(open) => !open && setDeletingCampaign(null)}>
        <AlertDialogContent className="bg-white border-gray-200">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Campaign</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete <span className="font-semibold">{deletingCampaign?.name}</span>? 
              All associated posts will be permanently deleted. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="bg-palette-cream border-palette-navy/20 text-palette-navy hover:bg-palette-cream/80">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction 
              onClick={handleDeleteCampaign}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              Delete Campaign
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

