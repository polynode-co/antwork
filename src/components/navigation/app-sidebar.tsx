"use client"

import * as React from "react"
import Image from "next/image"
import { useRouter } from "next/navigation"
// Removed unused useState, useEffect
import {
  ChevronDown,
  Check,
  MoreHorizontal,
  Plus,
  Settings,
  Zap,
  HelpCircleIcon,
  Bug,
  Folder,
  Megaphone,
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
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { FeatureRequestDialog } from "@/components/forms/feedback/feature-request-form"
import { SupportDialog } from "@/components/forms/feedback/support-form"
import { BugReportDialog } from "@/components/forms/feedback/bug-report-form"
import { CreateTeamDialog } from "@/components/forms/teams/create-team-form"
import { UpdateTeamDialog } from "@/components/forms/teams/update-team-form"
import { CreateProjectDialog } from "@/components/forms/projects/create-project-form"
import { UpdateProjectDialog } from "@/components/forms/projects/update-project-form"
import { CreateCampaignDialog } from "@/components/forms/campaigns/create-campaign-form"
import { UpdateCampaignDialog } from "@/components/forms/campaigns/update-campaign-form"
import { FeedbackService } from "@/services/feedback-service"
import { useAuth } from "@/components/auth/auth-context"
import { useProject } from "@/contexts/project-context"
import { toast } from "sonner"
import { Project } from "@/types/database"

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
    loading 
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
  }

  const handleCampaignClick = (campaignId: string) => {
    const campaign = campaigns.find(c => c.id === campaignId)
    if (campaign) {
      setCurrentCampaign(campaign)
    }
  }

  return (
    <Sidebar collapsible="icon" {...props}>
      <TooltipProvider delayDuration={0}>
        <SidebarContent className="p-4">
        {/* Logo and Branding */}
        <div className="mb-3">
          <button 
            onClick={() => router.push('/')}
            className={`flex items-center gap-3 w-full p-2 rounded-lg hover:bg-sidebar-accent transition-all ${isCollapsed ? 'justify-center' : ''}`}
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
                className={`flex items-center gap-3 w-full p-2 rounded-lg hover:bg-sidebar-accent hover:shadow-sm transition-all ${isCollapsed ? 'justify-center' : ''}`}
              >
                <div className="w-8 h-8 flex-shrink-0 rounded-lg bg-palette-gold flex items-center justify-center text-palette-navy font-bold text-sm">
                  {currentTeam?.name ? getIcon(currentTeam.name) : currentProject ? getIcon(currentProject.name) : user?.displayName ? getIcon(user.displayName) : 'U'}
                </div>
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
            <DropdownMenuContent align="start" className="w-64 bg-white border-gray-300">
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
                            <div className="w-6 h-6 rounded-full bg-palette-blue flex items-center justify-center text-white font-bold text-xs flex-shrink-0">
                              {getIcon(team.name)}
                            </div>
                            <span className="text-sm font-medium truncate flex-1">{team.name}</span>
                          </div>
                          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                            <UpdateTeamDialog
                              team={team}
                              onSuccess={handleTeamUpdated}
                              trigger={
                                <button className="hover:bg-sidebar-accent rounded p-0.5">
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
                                    <button className="hover:bg-sidebar-accent rounded p-0.5">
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
                              <DropdownMenuItem 
                                key={project.id} 
                                className="flex items-center gap-2 cursor-pointer"
                                onClick={() => handleProjectClick(project)}
                              >
                                <Folder className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                                <span className="text-sm truncate flex-1">{project.name}</span>
                                {currentProject?.id === project.id && (
                                  <Check className="h-3 w-3 flex-shrink-0 text-palette-gold" />
                                )}
                              </DropdownMenuItem>
                            ))}
                            {/* Add Project button when projects exist */}
                            <CreateProjectDialog
                              teamId={team.id}
                              onSuccess={handleProjectCreated}
                              trigger={
                                <div className="flex items-center gap-2 py-1 cursor-pointer hover:bg-sidebar-accent rounded px-2 -mx-2 text-muted-foreground hover:text-sidebar-foreground">
                                  <Plus className="h-3 w-3" />
                                  <span className="text-xs">Add project</span>
                                </div>
                              }
                            />
                          </div>
                        ) : (
                          /* Create new project for team - only shown when no projects exist */
                          <CreateProjectDialog
                            teamId={team.id}
                            onSuccess={handleProjectCreated}
                            trigger={
                              <div className="ml-8 flex items-center gap-2 py-1 cursor-pointer hover:bg-sidebar-accent rounded px-2 -mx-2 text-muted-foreground hover:text-sidebar-foreground">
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
                    <button className="w-full flex items-center gap-2 py-2 px-2 cursor-pointer hover:bg-sidebar-accent rounded text-muted-foreground hover:text-sidebar-foreground">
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
              {campaigns.length === 0 && !isCollapsed ? (
                <div className="text-center py-4 text-sm text-muted-foreground">No campaigns yet</div>
              ) : (
                campaigns.map((campaign) => (
                  isCollapsed ? (
                    <Tooltip key={campaign.id}>
                      <TooltipTrigger asChild>
                        <div
                          onClick={() => handleCampaignClick(campaign.id)}
                          className={`flex items-center gap-3 p-2 rounded-lg transition-all cursor-pointer justify-center hover:bg-sidebar-accent hover:shadow-sm`}
                        >
                          <Megaphone className={`h-4 w-4 flex-shrink-0 ${
                            currentCampaign?.id === campaign.id ? 'text-palette-gold' : 'text-sidebar-foreground/60'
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
                          ? 'bg-palette-gold/20 text-palette-navy' 
                          : 'hover:bg-sidebar-accent hover:shadow-sm'
                      }`}
                    >
                      <div 
                        onClick={() => handleCampaignClick(campaign.id)}
                        className="flex items-center gap-3 flex-1 min-w-0 cursor-pointer"
                      >
                        <Megaphone className={`h-4 w-4 flex-shrink-0 ${
                          currentCampaign?.id === campaign.id ? 'text-palette-gold' : 'text-sidebar-foreground/60'
                        }`} />
                        <span className="flex-1 text-sm font-medium truncate">
                          {campaign.name}
                        </span>
                      </div>
                      <UpdateCampaignDialog
                        campaign={campaign}
                        onSuccess={handleCampaignUpdated}
                        trigger={
                          <button 
                            className="p-1 hover:bg-sidebar-accent rounded"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <MoreHorizontal className="h-4 w-4 text-sidebar-foreground/60" />
                          </button>
                        }
                      />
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
                          className={`flex items-center gap-3 p-2 rounded-lg hover:bg-sidebar-accent hover:shadow-sm transition-all w-full text-sidebar-foreground/60 hover:text-sidebar-foreground justify-center`}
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
                      className={`flex items-center gap-3 p-2 rounded-lg hover:bg-sidebar-accent hover:shadow-sm transition-all w-full text-sidebar-foreground/60 hover:text-sidebar-foreground`}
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

        {/* Project Settings */}
        {currentProject && (
          <div className="mt-auto">
            {isCollapsed ? (
              <Tooltip>
                <UpdateProjectDialog
                  project={currentProject}
                  onSuccess={handleProjectUpdated}
                  trigger={
                    <TooltipTrigger asChild>
                      <button 
                        className={`flex items-center gap-3 p-2 rounded-lg hover:bg-sidebar-accent hover:shadow-sm transition-all w-full text-sidebar-foreground/60 hover:text-sidebar-foreground justify-center`}
                      >
                        <Settings className="h-4 w-4 flex-shrink-0" />
                      </button>
                    </TooltipTrigger>
                  }
                />
                <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                  <p>Project Settings</p>
                </TooltipContent>
              </Tooltip>
            ) : (
              <UpdateProjectDialog
                project={currentProject}
                onSuccess={handleProjectUpdated}
                trigger={
                  <button 
                    className={`flex items-center gap-3 p-2 rounded-lg hover:bg-sidebar-accent hover:shadow-sm transition-all w-full text-sidebar-foreground/60 hover:text-sidebar-foreground`}
                  >
                    <Settings className="h-4 w-4 flex-shrink-0" />
                    <span className="text-sm">Project Settings</span>
                  </button>
                }
              />
            )}
          </div>
        )}

        </SidebarContent>
      </TooltipProvider>
      
      <SidebarFooter className="p-4 pt-0">
        {/* Support Section */}
        <div className="space-y-1 mb-4">
          {isCollapsed ? (
            <Tooltip>
              <FeatureRequestDialog 
                onSubmit={handleFeatureRequest}
                trigger={
                  <TooltipTrigger asChild>
                    <button 
                      className={`flex items-center gap-3 p-2 rounded-lg hover:bg-sidebar-accent hover:shadow-sm transition-all w-full text-sidebar-foreground/60 hover:text-sidebar-foreground justify-center`}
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
                  className={`flex items-center gap-3 p-2 rounded-lg hover:bg-sidebar-accent hover:shadow-sm transition-all w-full text-sidebar-foreground/60 hover:text-sidebar-foreground`}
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
                      className={`flex items-center gap-3 p-2 rounded-lg hover:bg-sidebar-accent hover:shadow-sm transition-all w-full text-sidebar-foreground/60 hover:text-sidebar-foreground justify-center`}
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
                  className={`flex items-center gap-3 p-2 rounded-lg hover:bg-sidebar-accent hover:shadow-sm transition-all w-full text-sidebar-foreground/60 hover:text-sidebar-foreground`}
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
                      className={`flex items-center gap-3 p-2 rounded-lg hover:bg-sidebar-accent hover:shadow-sm transition-all w-full text-sidebar-foreground/60 hover:text-sidebar-foreground justify-center`}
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
                  className={`flex items-center gap-3 p-2 rounded-lg hover:bg-sidebar-accent hover:shadow-sm transition-all w-full text-sidebar-foreground/60 hover:text-sidebar-foreground`}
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
    </Sidebar>
  )
}