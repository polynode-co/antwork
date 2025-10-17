"use client"

import React, { createContext, useContext, useState, useEffect, ReactNode, useCallback } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { DatabaseService } from '@/services/database-service';
import { Team, Project, Campaign, ScheduledPost } from '@/types/database';
import { useParams } from 'next/navigation';

interface ProjectContextType {
  currentProject: Project | null;
  currentCampaign: Campaign | null;
  teams: Team[];
  projects: Project[];
  campaigns: Campaign[];
  scheduledPosts: ScheduledPost[];
  setCurrentProject: (project: Project | null) => void;
  setCurrentCampaign: (campaign: Campaign | null) => void;
  refreshData: () => Promise<void>;
  refreshCurrentProject: () => Promise<void>;
  refreshPosts: () => Promise<void>;
  loading: boolean;
  campaignsLoading: boolean;
}

const ProjectContext = createContext<ProjectContextType | undefined>(undefined);

export function ProjectProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const params = useParams();
  const [currentProject, setCurrentProjectState] = useState<Project | null>(null);
  const [currentCampaign, setCurrentCampaignState] = useState<Campaign | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [scheduledPosts, setScheduledPosts] = useState<ScheduledPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [campaignsLoading, setCampaignsLoading] = useState(false);
  const [isFetchingCampaigns, setIsFetchingCampaigns] = useState(false);

  const refreshData = useCallback(async () => {
    if (!user?.uid) {
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      
      // Fetch all teams for the user
      const userTeams = await DatabaseService.getTeamsByUser(user.uid);
      setTeams(userTeams);

      // Fetch all projects for all teams
      const allProjects: Project[] = [];
      for (const team of userTeams) {
        const teamProjects = await DatabaseService.getProjectsByTeam(team.id, user.uid);
        allProjects.push(...teamProjects);
      }
      setProjects(allProjects);

      // If we have a current project, fetch its campaigns
      if (currentProject) {
        const projectCampaigns = await DatabaseService.getCampaignsByProject(currentProject.id, user.uid);
        setCampaigns(projectCampaigns);
        
        // If we have a current campaign, also refresh its posts
        if (currentCampaign) {
          const posts = await DatabaseService.getScheduledPostsByCampaign(currentCampaign.id);
          setScheduledPosts(posts);
        }
      } else if (allProjects.length > 0) {
        // Auto-select first project if none selected
        const firstProject = allProjects[0];
        setCurrentProjectState(firstProject);
        const projectCampaigns = await DatabaseService.getCampaignsByProject(firstProject.id, user.uid);
        setCampaigns(projectCampaigns);
        
        // Auto-select first campaign if available
        if (projectCampaigns.length > 0) {
          setCurrentCampaignState(projectCampaigns[0]);
          const posts = await DatabaseService.getScheduledPostsByCampaign(projectCampaigns[0].id);
          setScheduledPosts(posts);
        }
      }
    } catch (error) {
      console.error('Error fetching data:', error);
    } finally {
      setLoading(false);
    }
  }, [user?.uid, currentProject, currentCampaign]);

  const refreshCurrentProject = useCallback(async () => {
    if (!currentProject?.id || !user?.uid) return;
    
    try {
      // Fetch updated project data
      const updatedProject = await DatabaseService.getProject(currentProject.id);
      if (updatedProject) {
        setCurrentProjectState(updatedProject);
        
        // Also update in the projects list
        setProjects(prev => 
          prev.map(p => p.id === updatedProject.id ? updatedProject : p)
        );
      }
    } catch (error) {
      console.error('Error refreshing current project:', error);
    }
  }, [currentProject?.id, user?.uid]);

  const refreshPosts = async () => {
    if (!currentCampaign) return;
    
    try {
      const posts = await DatabaseService.getScheduledPostsByCampaign(currentCampaign.id);
      setScheduledPosts(posts);
    } catch (error) {
      console.error('Error fetching posts:', error);
    }
  };

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  // Handle URL parameters to set current project and campaign
  useEffect(() => {
    if (!user?.uid || loading || projects.length === 0 || isFetchingCampaigns) return;

    const projectId = params.projectId as string;
    const campaignId = params.campaignId as string;

    // Set project based on URL parameter
    if (projectId && projectId !== currentProject?.id) {
      const project = projects.find(p => p.id === projectId);
      if (project) {
        setCurrentProject(project);
      }
    }
    
    // Set campaign based on URL parameter (only if project is already set and campaigns are loaded)
    if (campaignId && campaignId !== currentCampaign?.id && currentProject?.id === projectId && campaigns.length > 0 && !campaignsLoading) {
      const campaign = campaigns.find(c => c.id === campaignId);
      if (campaign) {
        setCurrentCampaignState(campaign);
        
        // Fetch posts for this campaign
        DatabaseService.getScheduledPostsByCampaign(campaign.id)
          .then(posts => setScheduledPosts(posts))
          .catch(error => console.error('Error fetching posts:', error));
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, loading, projects, params.projectId, params.campaignId, currentProject?.id, currentCampaign?.id, campaigns, campaignsLoading, isFetchingCampaigns]);

  // Set up real-time listener for posts when campaign changes
  useEffect(() => {
    if (!currentCampaign) {
      setScheduledPosts([]);
      return;
    }

    // Set up real-time listener
    const unsubscribe = DatabaseService.subscribeToScheduledPostsByCampaign(
      currentCampaign.id,
      (posts) => {
        setScheduledPosts(posts);
      }
    );

    // Cleanup function
    return () => {
      unsubscribe();
    };
  }, [currentCampaign]);

  // Clear any cached selections when the authenticated user changes
  useEffect(() => {
    // When user changes (including logout), reset all local state to avoid showing stale data
    setCurrentProjectState(null);
    setCurrentCampaignState(null);
    setTeams([]);
    setProjects([]);
    setCampaigns([]);
    setScheduledPosts([]);

    // Clear persisted selections
    try {
      localStorage.removeItem('currentProjectId');
      localStorage.removeItem('currentCampaignId');
    } catch {
      // no-op if storage is unavailable
    }
  }, [user?.uid]);

  const setCurrentProject = async (project: Project | null) => {
    setCurrentProjectState(project);
    
    if (project) {
      if (!user?.uid) {
        console.warn('Attempted to set current project without an authenticated user');
        setCampaigns([]);
        setCurrentCampaignState(null);
        return;
      }
      
      // Prevent multiple simultaneous fetches
      if (isFetchingCampaigns) {
        return;
      }
      
      // Save to localStorage for persistence
      localStorage.setItem('currentProjectId', project.id);
      
      // Set loading state and fetch campaigns for the new project
      setIsFetchingCampaigns(true);
      setCampaignsLoading(true);
      
      try {
        const projectCampaigns = await DatabaseService.getCampaignsByProject(project.id, user.uid);
        setCampaigns(projectCampaigns);
        
        // Auto-select first campaign if available
        if (projectCampaigns.length > 0) {
          setCurrentCampaignState(projectCampaigns[0]);
        } else {
          setCurrentCampaignState(null);
        }
      } catch (error) {
        console.error('Error fetching campaigns:', error);
        setCampaigns([]);
        setCurrentCampaignState(null);
      } finally {
        setCampaignsLoading(false);
        setIsFetchingCampaigns(false);
      }
    } else {
      localStorage.removeItem('currentProjectId');
      setCampaigns([]);
      setCurrentCampaignState(null);
    }
  };

  const setCurrentCampaign = async (campaign: Campaign | null) => {
    setCurrentCampaignState(campaign);
    
    if (campaign) {
      localStorage.setItem('currentCampaignId', campaign.id);
    } else {
      localStorage.removeItem('currentCampaignId');
    }
  };

  const value: ProjectContextType = {
    currentProject,
    currentCampaign,
    teams,
    projects,
    campaigns,
    scheduledPosts,
    setCurrentProject,
    setCurrentCampaign,
    refreshData,
    refreshCurrentProject,
    refreshPosts,
    loading,
    campaignsLoading,
  };

  return (
    <ProjectContext.Provider value={value}>
      {children}
    </ProjectContext.Provider>
  );
}

export function useProject() {
  const context = useContext(ProjectContext);
  if (context === undefined) {
    throw new Error('useProject must be used within a ProjectProvider');
  }
  return context;
}

