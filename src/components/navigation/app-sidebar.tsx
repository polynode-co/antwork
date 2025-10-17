"use client"

import * as React from "react"
import Image from "next/image"
import { useRouter } from "next/navigation"
// Removed unused useState, useEffect
import {
  ChevronDown,
  MoreHorizontal,
  Plus,
  Settings,
  Zap,
  HelpCircleIcon,
  Bug,
  Folder,
  Megaphone,
  Edit,
  Trash2,
  Share2,
} from "lucide-react"

import { NavUser } from "./nav-user"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  useSidebar,
} from "@/components/ui/sidebar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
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
import { Input } from "@/components/ui/input"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { FeatureRequestDialog } from "@/components/forms/feedback/feature-request-form"
import { SupportDialog } from "@/components/forms/feedback/support-form"
import { BugReportDialog } from "@/components/forms/feedback/bug-report-form"
import { CreateTeamDialog } from "@/components/forms/teams/create-team-form"
import { UpdateTeamDialog } from "@/components/forms/teams/update-team-form"
import { CreateProjectDialog } from "@/components/forms/projects/create-project-form"
import { UpdateProjectDialog } from "@/components/forms/projects/update-project-form"
import { CreateCampaignDialog } from "@/components/forms/campaigns/create-campaign-form"
import { UpdateCampaignDialog } from "@/components/forms/campaigns/update-campaign-form"
import { CreatePostDialog } from "@/components/forms/posts/create-post-form"
import { SocialsDialog } from "@/components/forms/social/socials-dialog"
import { FeedbackService } from "@/services/feedback-service"
import { DatabaseService } from "@/services/database-service"
import { useAuth } from "@/components/auth/auth-context"
import { useProject } from "@/contexts/project-context"
import { toast } from "sonner"
import { Project, Campaign } from "@/types/database"

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const { user } = useAuth()
  const { state } = useSidebar()
  const router = useRouter()
  const { 
    currentProject, 
    currentCampaign, 
    teams, 
    projects, 
    campaigns, 
    setCurrentProject,
    setCurrentCampaign,
    refreshData,
    loading,
    campaignsLoading
  } = useProject()
  
  const isCollapsed = state === "collapsed"

  // Resolve the team for the currently selected project
  const currentTeam = React.useMemo(() => {
    if (!currentProject) return null
    return teams.find(t => t.id === currentProject.teamId) ?? null
  }, [teams, currentProject])

  // Get icon from name (first letter or first two letters)
  const getIcon = (name: string) => {
    if (name.length <= 2) return name.toUpperCase()
    return name.substring(0, 1).toUpperCase()
  }

  // Group projects by team
  const getProjectsByTeam = (teamId: string) => {
    return projects.filter(p => p.teamId === teamId)
  }

  // Handlers for dialogs with refresh
  const handleFeatureRequest = async (formData: Record<string, string>) => {
    if (!user?.uid || !user?.email) {
      toast.error("You must be logged in to submit a feature request.")
      return
    }
    try {
      const id = await FeedbackService.submitFeatureRequest(formData, user.uid, user.email)
      toast.success("Feature request submitted. Thank you!")
      return id
    } catch {
      toast.error("Failed to submit feature request.")
    }
  }

  const handleSupport = async (formData: Record<string, string>) => {
    if (!user?.uid || !user?.email) {
      toast.error("You must be logged in to request support.")
      return
    }
    try {
      const id = await FeedbackService.submitSupportRequest(formData, user.uid, user.email)
      toast.success("Support request sent. We'll get back to you soon.")
      return id
    } catch {
      toast.error("Failed to submit support request.")
    }
  }

  const handleBugReport = async (formData: Record<string, string>) => {
    if (!user?.uid || !user?.email) {
      toast.error("You must be logged in to report a bug.")
      return
    }
    try {
      const id = await FeedbackService.submitBugReport(formData, user.uid, user.email)
      toast.success("Bug report submitted. Thanks for the heads-up!")
      return id
    } catch {
      toast.error("Failed to submit bug report.")
    }
  }

  const handleProjectCreated = async () => {
    await refreshData()
  }

  const handleTeamCreated = async () => {
    await refreshData()
  }

  // Campaign rename and delete state
  const [renamingCampaignId, setRenamingCampaignId] = React.useState<string | null>(null)
  const [renameCampaignValue, setRenameCampaignValue] = React.useState("")
  const [deletingCampaign, setDeletingCampaign] = React.useState<{ id: string; name: string } | null>(null)
  const [updateCampaignOpen, setUpdateCampaignOpen] = React.useState(false)
  const [selectedCampaignForUpdate, setSelectedCampaignForUpdate] = React.useState<Campaign | null>(null)
  const [createPostOpen, setCreatePostOpen] = React.useState(false)
  const [selectedCampaignForPost, setSelectedCampaignForPost] = React.useState<Campaign | null>(null)

  const handleCancelRename = () => {
    setRenamingCampaignId(null)
    setRenameCampaignValue("")
  }

  const handleSaveRename = async (campaignId: string) => {
    if (!renameCampaignValue.trim()) {
      toast.error("Campaign name cannot be empty")
      return
    }

    try {
      await DatabaseService.updateCampaign(campaignId, {
        name: renameCampaignValue.trim()
      })
      await refreshData()
      setRenamingCampaignId(null)
      setRenameCampaignValue("")
      toast.success("Campaign renamed successfully!")
    } catch (error) {
      console.error('Error renaming campaign:', error)
      toast.error("Failed to rename campaign")
    }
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
      
      // Clear current campaign if it was the deleted one
      if (currentCampaign?.id === deletingCampaign.id) {
        setCurrentCampaign(null)
      }

      await refreshData()
      setDeletingCampaign(null)
      toast.success("Campaign and all associated posts deleted successfully!")
    } catch (error) {
      console.error('Error deleting campaign:', error)
      toast.error("Failed to delete campaign")
    }
  }

  const handleCampaignCreated = async () => {
    await refreshData()
  }

  const handleTeamUpdated = async () => {
    await refreshData()
  }

  const handleProjectUpdated = async () => {
    await refreshData()
  }

  const handleCampaignUpdated = async () => {
    await refreshData()
  }

  const handleProjectClick = (project: Project) => {
    setCurrentProject(project)
    // Navigate to project-specific URL
    // Projects must always be accessed through their team context
    const team = teams.find(t => t.id === project.teamId)
    if (team) {
      router.push(`/home/team/${team.id}/project/${project.id}`)
    } else {
      // Fallback to home if team not found
      console.warn('Project team not found, redirecting to home')
      router.push(`/home`)
    }
  }

  const handleCampaignClick = (campaignId: string) => {
    const campaign = campaigns.find(c => c.id === campaignId)
    if (campaign && currentProject) {
      setCurrentCampaign(campaign)
      // Navigate to campaign-specific URL
      // Campaigns must be accessed through their team and project context
      const team = teams.find(t => t.id === currentProject.teamId)
      if (team) {
        router.push(`/home/team/${team.id}/project/${currentProject.id}/campaign/${campaignId}`)
      } else {
        // If no team found, try project/campaign route
        router.push(`/home/project/${currentProject.id}/campaign/${campaignId}`)
      }
    }
  }

  return (
    <Sidebar collapsible="icon" {...props}>
      <TooltipProvider delayDuration={0}>
        <SidebarContent className="p-4">
        {/* Logo and Branding */}
        <div className="mb-3">
          <button 
            onClick={() => {
              // Navigate to the appropriate context-aware URL
              if (currentTeam && currentProject && currentCampaign) {
                router.push(`/home/team/${currentTeam.id}/project/${currentProject.id}/campaign/${currentCampaign.id}`)
              } else if (currentTeam && currentProject) {
                router.push(`/home/team/${currentTeam.id}/project/${currentProject.id}`)
              } else if (currentProject && currentCampaign) {
                router.push(`/home/project/${currentProject.id}/campaign/${currentCampaign.id}`)
              } else if (currentTeam) {
                // Go to team page if we only have team context
                router.push(`/home/team/${currentTeam.id}`)
              } else {
                // If no context, go to root which should redirect to onboarding/auth
                router.push('/')
              }
            }}
            className={`flex items-center gap-3 w-full p-2 rounded-lg hover:bg-black/5 transition-all ${isCollapsed ? 'justify-center' : ''}`}
          >
            <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0">
              <Image 
                src="/logo.png" 
                alt={`${process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'} Logo`} 
                width={32} 
                height={32}
                className="object-contain"
                onError={(e) => {
                  console.log('Sidebar logo failed to load, using fallback');
                  e.currentTarget.style.display = 'none';
                }}
              />
              <span className="logo-fallback hidden text-palette-navy font-bold text-sm">A</span>
            </div>
            {!isCollapsed && (
              <span className="text-lg font-bold text-sidebar-foreground">
                {process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'}
              </span>
            )}
          </button>
        </div>

        {/* Project Selector */}
        <div className="mb-6">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button 
                data-tour="project-dropdown"
                className={`flex items-center gap-3 w-full p-2 rounded-lg hover:bg-black/5 hover:shadow-sm transition-all ${isCollapsed ? 'justify-center' : ''}`}
              >
                <Avatar className="w-8 h-8 flex-shrink-0">
                  {currentTeam?.logoUrl ? (
                    <AvatarImage src={currentTeam.logoUrl} alt={currentTeam.name} />
                  ) : null}
                  <AvatarFallback className="bg-palette-gold text-palette-navy font-bold text-sm">
                    {currentTeam?.name ? getIcon(currentTeam.name) : currentProject ? getIcon(currentProject.name) : user?.displayName ? getIcon(user.displayName) : 'U'}
                  </AvatarFallback>
                </Avatar>
                {!isCollapsed && (
                  <>
                    <div className="flex-1 text-left min-w-0">
                      <div className="font-semibold text-sidebar-foreground truncate">
                        {currentTeam?.name || 'Select a project'}
                      </div>
                      <div className="text-sm text-sidebar-foreground/60 truncate">
                        {currentProject?.name || 'No project selected'}
                      </div>
                    </div>
                    <ChevronDown className="h-4 w-4 text-sidebar-foreground/60" />
                  </>
                )}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64 bg-palette-cream border-gray-300">
              <div className="p-2 space-y-2">
                {loading ? (
                  <div className="text-center py-4 text-sm text-muted-foreground">Loading...</div>
                ) : teams.length === 0 ? (
                  <div className="text-center py-4 text-sm text-muted-foreground">No teams yet</div>
                ) : (
                  teams.map((team) => {
                    const teamProjects = getProjectsByTeam(team.id)
                    return (
                      <div key={team.id}>
                        <div className="flex items-center justify-between py-1 min-w-0 group">
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <Avatar className="w-6 h-6 flex-shrink-0">
                              {team.logoUrl ? (
                                <AvatarImage src={team.logoUrl} alt={team.name} />
                              ) : null}
                              <AvatarFallback className="bg-palette-blue text-white font-bold text-xs">
                                {getIcon(team.name)}
                              </AvatarFallback>
                            </Avatar>
                            <span className="text-sm font-medium truncate flex-1">{team.name}</span>
                          </div>
                          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                            <UpdateTeamDialog
                              team={team}
                              onSuccess={handleTeamUpdated}
                              trigger={
                                <button className="hover:bg-black/5 rounded p-0.5">
                                  <Settings className="h-3.5 w-3.5 text-muted-foreground hover:text-sidebar-foreground flex-shrink-0" />
                                </button>
                              }
                            />
                            <Tooltip>
                              <CreateProjectDialog
                                teamId={team.id}
                                onSuccess={handleProjectCreated}
                                trigger={
                                  <TooltipTrigger asChild>
                                    <button className="hover:bg-black/5 rounded p-0.5">
                                      <Plus className="h-3.5 w-3.5 text-muted-foreground hover:text-sidebar-foreground flex-shrink-0" />
                                    </button>
                                  </TooltipTrigger>
                                }
                              />
                              <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                                <p>Create new project</p>
                              </TooltipContent>
                            </Tooltip>
                          </div>
                        </div>
                        
                        {/* Projects under team */}
                        {teamProjects.length > 0 ? (
                          <div className="ml-8 space-y-1 mb-2">
                            {teamProjects.map((project) => (
                              <div 
                                key={project.id} 
                                className={`flex items-center gap-2 group rounded px-2 -mx-2 py-1 transition-all ${
                                  currentProject?.id === project.id
                                    ? 'bg-palette-gold/20 text-palette-navy' 
                                    : 'hover:bg-black/5 hover:shadow-sm'
                                }`}
                              >
                                <DropdownMenuItem 
                                  className="flex items-center gap-2 cursor-pointer flex-1 p-0 hover:bg-transparent focus:bg-transparent data-[highlighted]:bg-transparent"
                                  onClick={() => handleProjectClick(project)}
                                >
                                  <Folder className={`h-4 w-4 flex-shrink-0 ${
                                    currentProject?.id === project.id ? 'text-palette-gold' : 'text-muted-foreground'
                                  }`} />
                                  <span className="text-sm truncate flex-1">{project.name}</span>
                                </DropdownMenuItem>
                                <UpdateProjectDialog
                                  project={project}
                                  onSuccess={handleProjectUpdated}
                                  trigger={
                                    <button 
                                      className="opacity-0 group-hover:opacity-100 rounded p-0.5 transition-opacity"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <Settings className="h-3.5 w-3.5 text-muted-foreground flex-shrink-0" />
                                    </button>
                                  }
                                />
                              </div>
                            ))}
                          </div>
                        ) : (
                          /* Create new project for team - only shown when no projects exist */
                          <CreateProjectDialog
                            teamId={team.id}
                            onSuccess={handleProjectCreated}
                            trigger={
                              <div className="ml-8 flex items-center gap-2 py-1 cursor-pointer hover:bg-black/5 rounded px-2 -mx-2 text-muted-foreground hover:text-sidebar-foreground">
                                <Plus className="h-3 w-3" />
                                <span className="text-xs">Create new project</span>
                              </div>
                            }
                          />
                        )}
                      </div>
                    )
                  })
                )}
              </div>
              
              {/* Create Team Button */}
              <div className="border-t border-gray-300 p-2">
                <CreateTeamDialog
                  onSuccess={handleTeamCreated}
                  trigger={
                    <button className="w-full flex items-center gap-2 py-2 px-2 cursor-pointer hover:bg-black/5 rounded text-muted-foreground hover:text-sidebar-foreground">
                      <Plus className="h-4 w-4" />
                      <span className="text-sm">Create new team</span>
                    </button>
                  }
                />
              </div>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Campaigns Section */}
        {currentProject && (
          <div className="mb-6">
            {!isCollapsed && <h3 className="text-sm font-medium text-sidebar-foreground mb-3">Campaigns</h3>}
            <div className="space-y-1">
              {campaignsLoading ? (
                <div className="flex items-center justify-center py-4">
                  <div className="w-5 h-5 border-2 border-palette-gold border-t-transparent rounded-full animate-spin"></div>
                </div>
              ) : campaigns.length === 0 && !isCollapsed ? (
                <div className="text-center py-4 text-sm text-muted-foreground">No campaigns yet</div>
              ) : (
                campaigns.map((campaign) => (
                  isCollapsed ? (
                    <Tooltip key={campaign.id}>
                      <TooltipTrigger asChild>
                        <div
                          onClick={() => handleCampaignClick(campaign.id)}
                          className={`flex items-center gap-3 p-2 rounded-lg transition-all cursor-pointer justify-center hover:bg-black/5 hover:shadow-sm`}
                        >
                          <Megaphone className={`h-4 w-4 flex-shrink-0 ${
                            currentCampaign?.id === campaign.id ? 'text-sidebar-foreground' : 'text-sidebar-foreground/60'
                          }`} />
                        </div>
                      </TooltipTrigger>
                      <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                        <p>{campaign.name}</p>
                      </TooltipContent>
                    </Tooltip>
                  ) : (
                    <div
                      key={campaign.id}
                      className={`flex items-center gap-3 p-2 rounded-lg transition-all ${
                        currentCampaign?.id === campaign.id
                          ? 'bg-black/10 text-sidebar-foreground' 
                          : 'hover:bg-black/5 hover:shadow-sm'
                      }`}
                    >
                      {renamingCampaignId === campaign.id ? (
                        // Rename mode
                        <div className="flex items-center gap-2 flex-1">
                          <Megaphone className={`h-4 w-4 flex-shrink-0 ${
                            currentCampaign?.id === campaign.id ? 'text-sidebar-foreground' : 'text-sidebar-foreground/60'
                          }`} />
                          <Input
                            value={renameCampaignValue}
                            onChange={(e) => setRenameCampaignValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                handleSaveRename(campaign.id)
                              } else if (e.key === 'Escape') {
                                handleCancelRename()
                              }
                            }}
                            onBlur={() => handleSaveRename(campaign.id)}
                            className="h-7 text-sm flex-1"
                            autoFocus
                          />
                        </div>
                      ) : (
                        <>
                        <div
                          onClick={() => handleCampaignClick(campaign.id)}
                          className="flex items-center gap-3 flex-1 min-w-0 cursor-pointer"
                        >
                          <Megaphone className={`h-4 w-4 flex-shrink-0 ${
                            currentCampaign?.id === campaign.id ? 'text-sidebar-foreground' : 'text-sidebar-foreground/60'
                          }`} />
                            <span className="flex-1 text-sm font-medium truncate">
                              {campaign.name}
                            </span>
                          </div>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button 
                                className="p-1 hover:bg-black/5 rounded"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <MoreHorizontal className="h-4 w-4 text-sidebar-foreground/60" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent 
                              align="start" 
                              side="right" 
                              className="w-48 bg-palette-cream border-gray-300"
                            >
                              <DropdownMenuItem 
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setSelectedCampaignForPost(campaign)
                                  setCreatePostOpen(true)
                                }}
                                className="cursor-pointer"
                              >
                                <Plus className="h-4 w-4 mr-2" />
                                Create Post
                              </DropdownMenuItem>
                              <DropdownMenuItem 
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setSelectedCampaignForUpdate(campaign)
                                  setUpdateCampaignOpen(true)
                                }}
                                className="cursor-pointer"
                              >
                                <Edit className="h-4 w-4 mr-2" />
                                Manage Campaign
                              </DropdownMenuItem>
                              <DropdownMenuItem 
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setDeletingCampaign({ id: campaign.id, name: campaign.name })
                                }}
                                className="cursor-pointer text-red-600 focus:text-red-600"
                              >
                                <Trash2 className="h-4 w-4 mr-2" />
                                Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </>
                      )}
                    </div>
                  )
                ))
              )}
              
              {/* Create Campaign Button */}
              {isCollapsed ? (
                <Tooltip>
                  <CreateCampaignDialog
                    projectId={currentProject.id}
                    onSuccess={handleCampaignCreated}
                    trigger={
                      <TooltipTrigger asChild>
                        <button 
                          data-tour="create-campaign"
                          className={`flex items-center gap-3 p-2 rounded-lg hover:bg-black/5 hover:shadow-sm transition-all w-full text-sidebar-foreground/60 hover:text-sidebar-foreground justify-center`}
                        >
                          <Plus className="h-4 w-4 flex-shrink-0" />
                        </button>
                      </TooltipTrigger>
                    }
                  />
                  <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                    <p>Create Campaign</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <CreateCampaignDialog
                  projectId={currentProject.id}
                  onSuccess={handleCampaignCreated}
                  trigger={
                    <button 
                      data-tour="create-campaign"
                      className={`flex items-center gap-3 p-2 rounded-lg hover:bg-black/5 hover:shadow-sm transition-all w-full text-sidebar-foreground/60 hover:text-sidebar-foreground`}
                    >
                      <Plus className="h-4 w-4 flex-shrink-0" />
                      <span className="text-sm">Create Campaign</span>
                    </button>
                  }
                />
              )}
            </div>
          </div>
        )}

        {/* Socials */}
        {currentProject && (
          <div className="mt-auto">
            {isCollapsed ? (
              <Tooltip>
                <SocialsDialog
                  project={currentProject}
                  trigger={
                    <TooltipTrigger asChild>
                      <button 
                        data-tour="socials"
                        className={`flex items-center gap-3 p-2 rounded-lg hover:bg-black/5 hover:shadow-sm transition-all w-full text-sidebar-foreground/60 hover:text-sidebar-foreground justify-center`}
                      >
                        <Share2 className="h-4 w-4 flex-shrink-0" />
                      </button>
                    </TooltipTrigger>
                  }
                />
                <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                  <p>Socials</p>
                </TooltipContent>
              </Tooltip>
            ) : (
              <SocialsDialog
                project={currentProject}
                trigger={
                  <button 
                    data-tour="socials"
                    className={`flex items-center gap-3 p-2 rounded-lg hover:bg-black/5 hover:shadow-sm transition-all w-full text-sidebar-foreground/60 hover:text-sidebar-foreground`}
                  >
                    <Share2 className="h-4 w-4 flex-shrink-0" />
                    <span className="text-sm">Socials</span>
                  </button>
                }
              />
            )}
          </div>
        )}

        </SidebarContent>
      </TooltipProvider>
      
      <SidebarFooter className="p-4 pt-0">
        {/* Horizontal separator */}
        <div className="border-t border-gray-400 mb-4" style={{ borderTopWidth: '0.5px' }}></div>
        
        {/* Support Section */}
        <div className="space-y-1 mb-4">
          {isCollapsed ? (
            <Tooltip>
              <FeatureRequestDialog 
                onSubmit={handleFeatureRequest}
                trigger={
                  <TooltipTrigger asChild>
                    <button 
                      className={`flex items-center gap-3 p-2 rounded-lg hover:bg-black/5 hover:shadow-sm transition-all w-full text-sidebar-foreground/60 hover:text-sidebar-foreground justify-center`}
                    >
                      <Zap className="h-4 w-4 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                }
              />
              <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                <p>Feature Request</p>
              </TooltipContent>
            </Tooltip>
          ) : (
            <FeatureRequestDialog 
              onSubmit={handleFeatureRequest}
              trigger={
                <button 
                  className={`flex items-center gap-3 p-2 rounded-lg hover:bg-black/5 hover:shadow-sm transition-all w-full text-sidebar-foreground/60 hover:text-sidebar-foreground`}
                >
                  <Zap className="h-4 w-4 flex-shrink-0" />
                  <span className="text-sm">Feature Request</span>
                </button>
              }
            />
          )}
          {isCollapsed ? (
            <Tooltip>
              <SupportDialog 
                onSubmit={handleSupport}
                trigger={
                  <TooltipTrigger asChild>
                    <button 
                      className={`flex items-center gap-3 p-2 rounded-lg hover:bg-black/5 hover:shadow-sm transition-all w-full text-sidebar-foreground/60 hover:text-sidebar-foreground justify-center`}
                    >
                      <HelpCircleIcon className="h-4 w-4 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                }
              />
              <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                <p>Get Support</p>
              </TooltipContent>
            </Tooltip>
          ) : (
            <SupportDialog 
              onSubmit={handleSupport}
              trigger={
                <button 
                  className={`flex items-center gap-3 p-2 rounded-lg hover:bg-black/5 hover:shadow-sm transition-all w-full text-sidebar-foreground/60 hover:text-sidebar-foreground`}
                >
                  <HelpCircleIcon className="h-4 w-4 flex-shrink-0" />
                  <span className="text-sm">Get Support</span>
                </button>
              }
            />
          )}
          {isCollapsed ? (
            <Tooltip>
              <BugReportDialog 
                onSubmit={handleBugReport}
                trigger={
                  <TooltipTrigger asChild>
                    <button 
                      className={`flex items-center gap-3 p-2 rounded-lg hover:bg-black/5 hover:shadow-sm transition-all w-full text-sidebar-foreground/60 hover:text-sidebar-foreground justify-center`}
                    >
                      <Bug className="h-4 w-4 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                }
              />
              <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                <p>Report a Bug</p>
              </TooltipContent>
            </Tooltip>
          ) : (
            <BugReportDialog 
              onSubmit={handleBugReport}
              trigger={
                <button 
                  className={`flex items-center gap-3 p-2 rounded-lg hover:bg-black/5 hover:shadow-sm transition-all w-full text-sidebar-foreground/60 hover:text-sidebar-foreground`}
                >
                  <Bug className="h-4 w-4 flex-shrink-0" />
                  <span className="text-sm">Report a Bug</span>
                </button>
              }
            />
          )}
        </div>
        <NavUser />
      </SidebarFooter>

      {/* Update Campaign Dialog */}
      {selectedCampaignForUpdate && (
        <UpdateCampaignDialog
          campaign={selectedCampaignForUpdate}
          onSuccess={() => {
            handleCampaignUpdated()
            setUpdateCampaignOpen(false)
            setSelectedCampaignForUpdate(null)
          }}
          open={updateCampaignOpen}
          onOpenChange={(open) => {
            setUpdateCampaignOpen(open)
            if (!open) {
              setSelectedCampaignForUpdate(null)
            }
          }}
          trigger={<div />}
        />
      )}

      {/* Create Post Dialog */}
      {selectedCampaignForPost && (
        <CreatePostDialog
          campaignId={selectedCampaignForPost.id}
          campaigns={campaigns}
          onSuccess={() => {
            refreshData()
            setCreatePostOpen(false)
            setSelectedCampaignForPost(null)
          }}
          open={createPostOpen}
          onOpenChange={(open) => {
            setCreatePostOpen(open)
            if (!open) {
              setSelectedCampaignForPost(null)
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
    </Sidebar>
  )
}