'use client'

import React from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { 
  ArrowLeft, 
  FileText
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { SimpleComposeForm } from '@/components/forms/posts/simple-compose-form'

export default function ComposePage() {
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string
  
  const { campaigns, currentWorkspace, refreshPosts } = useWorkspace()

  // Get workspace-specific campaigns
  const workspaceCampaigns = campaigns.filter(c => c.workspaceId === workspaceId)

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

          <div className="flex items-center gap-3 mb-6">
            <div className="p-2 rounded-lg bg-palette-navy/5">
              <FileText className="w-8 h-8 text-palette-navy" />
            </div>
            <div>
              <h1 className="text-4xl font-bold text-palette-navy tracking-tight">Compose</h1>
              <p className="text-palette-navy/60 text-lg">
                Create engaging content with AI assistance
              </p>
            </div>
          </div>
        </div>


        {/* Compose Form */}
        <SimpleComposeForm
          campaigns={workspaceCampaigns}
          onSuccess={async () => {
            // Refresh posts before redirecting
            await refreshPosts()
            // Redirect to posts page after successful creation
            router.push(`/workspace/${workspaceId}/posts`)
          }}
        />
      </div>
    </div>
  )
}