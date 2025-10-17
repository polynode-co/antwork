'use client'

import React, { useState, useEffect, Suspense } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { useProject } from '@/contexts/project-context';
import { useTour } from '@/contexts/tour-context';
import { AppSidebar } from '@/components/navigation/app-sidebar';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CreatePostDialog } from '@/components/forms/posts/create-post-form';
import { UpdatePostDialog } from '@/components/forms/posts/update-post-form';
import { PostCard } from '@/components/ui/post-card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ScheduledPost } from '@/types/database';
import Image from 'next/image';
import { useSearchParams, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { GuidedTour, TourStep } from '@/components/onboarding/guided-tour';

// Separate component for handling OAuth callbacks with Suspense
function OAuthCallbackHandler() {
  const [mounted, setMounted] = useState(false);
  const { currentProject, projects, setCurrentProject } = useProject();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { startTour, shouldShowTour } = useTour();

  useEffect(() => {
    setMounted(true);
  }, []);

  // Handle OAuth callback messages and tour trigger
  useEffect(() => {
    if (!mounted) return;

    const success = searchParams.get('success');
    const error = searchParams.get('error');
    const projectId = searchParams.get('projectId');
    const message = searchParams.get('message');
    const showTour = searchParams.get('showTour');

    if (success) {
      let successMessage = 'Connection successful!';
      if (success === 'linkedin_connected') {
        successMessage = 'LinkedIn account connected successfully!';
      } else if (success === 'x_connected') {
        successMessage = 'X (Twitter) account connected successfully!';
      } else if (success === 'facebook_connected') {
        successMessage = 'Facebook account connected successfully!';
      } else if (success === 'threads_connected') {
        successMessage = 'Threads account connected successfully!';
      }
      toast.success(successMessage);

      // If we have a projectId, switch to that project
      if (projectId) {
        const project = projects.find(p => p.id === projectId);
        if (project && project.id !== currentProject?.id) {
          setCurrentProject(project);
        }
      }
      
      // Clean up URL - let the main redirect effect handle navigation
      router.replace('/home');
    } else if (error) {
      let errorMessage = 'Connection failed. Please try again.';
      if (error === 'linkedin_auth_failed') {
        errorMessage = `LinkedIn authentication failed${message ? `: ${message}` : '.'}`;
      } else if (error === 'x_auth_failed') {
        errorMessage = `X (Twitter) authentication failed${message ? `: ${message}` : '.'}`;
      } else if (error === 'token_exchange_failed') {
        errorMessage = 'Failed to exchange authorization token. Please try again.';
      } else if (error === 'profile_fetch_failed') {
        errorMessage = 'Failed to fetch profile information. Please try again.';
      } else if (error === 'connection_failed') {
        errorMessage = 'Connection failed. Please try again.';
      } else if (error === 'missing_parameters') {
        errorMessage = 'Missing required parameters. Please try again.';
      }
      toast.error(errorMessage);

      // If we have a projectId, switch to that project
      if (projectId) {
        const project = projects.find(p => p.id === projectId);
        if (project && project.id !== currentProject?.id) {
          setCurrentProject(project);
        }
      }
      
      // Clean up URL - let the main redirect effect handle navigation
      router.replace('/home');
    }

    // Handle tour trigger - wait for projects to load
    if (showTour === 'true' && mounted && projects.length > 0 && currentProject && !shouldShowTour) {
      // Give extra time for all UI elements to render
      const timer = setTimeout(() => {
        startTour();
        // Don't clean up URL here - let the tour complete/skip handlers do it
      }, 1000);
      
      return () => clearTimeout(timer);
    }
  }, [mounted, searchParams, router, projects, currentProject, setCurrentProject, startTour, shouldShowTour]);

  return null;
}

// Separate component for handling hierarchical redirects with Suspense
function HierarchicalRedirect() {
  const [mounted, setMounted] = useState(false);
  const { currentProject, currentCampaign, teams, loading } = useProject();
  const { shouldShowTour } = useTour();
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    setMounted(true);
  }, []);

  // Redirect to hierarchical structure if we have context
  useEffect(() => {
    if (!mounted || loading) return;
    
    // Don't redirect if we're handling OAuth callbacks or tour
    const hasCallbackParams = searchParams.get('openSocials') || 
                             searchParams.get('success') || 
                             searchParams.get('error') ||
                             searchParams.get('showTour');
    
    if (hasCallbackParams) return;

    // Don't redirect if the tour is currently active
    if (shouldShowTour) return;

    // Redirect to the appropriate hierarchical URL based on context
    if (currentProject && currentCampaign) {
      const team = teams.find(t => t.id === currentProject.teamId);
      if (team) {
        router.replace(`/home/team/${team.id}/project/${currentProject.id}/campaign/${currentCampaign.id}`);
      } else {
        router.replace(`/home/project/${currentProject.id}/campaign/${currentCampaign.id}`);
      }
    } else if (currentProject) {
      const team = teams.find(t => t.id === currentProject.teamId);
      if (team) {
        router.replace(`/home/team/${team.id}/project/${currentProject.id}`);
      }
    }
  }, [mounted, loading, currentProject, currentCampaign, teams, router, searchParams, shouldShowTour]);

  return null;
}

export default function Home() {
  const [mounted, setMounted] = useState(false);
  const { user, loading } = useAuth();
  const { currentCampaign, scheduledPosts, campaigns, refreshPosts } = useProject();
  const { shouldShowTour, completeTour, skipTour } = useTour();
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDayPosts, setSelectedDayPosts] = useState<ScheduledPost[]>([]);
  const [selectedDayDate, setSelectedDayDate] = useState<Date | null>(null);
  const [isDayModalOpen, setIsDayModalOpen] = useState(false);

  // Prevent hydration issues
  useEffect(() => {
    setMounted(true);
  }, []);

  // Define tour steps
  const tourSteps: TourStep[] = [
    {
      id: 'project-dropdown',
      target: '[data-tour="project-dropdown"]',
      title: 'Your Projects & Teams',
      description: 'Click here to view your teams and projects. You can create new teams and switch between projects. Each project can have its own social media connections and campaigns.',
      position: 'bottom'
    },
    {
      id: 'socials',
      target: '[data-tour="socials"]',
      title: 'Connect Your Social Media',
      description: 'Connect your social media accounts here. Each project has its own social media connections, so you can manage different brands separately.',
      position: 'right'
    },
    {
      id: 'create-campaign',
      target: '[data-tour="create-campaign"]',
      title: 'Create a Campaign',
      description: 'Campaigns help you organize your content. Create a campaign to group related posts together, like "Q1 Marketing" or "Product Launch".',
      position: 'right'
    },
    {
      id: 'create-post',
      target: '[data-tour="create-post"]',
      title: 'Schedule Your Posts',
      description: 'Ready to create content? Click here to schedule posts across all your connected social media platforms. You can also click on any day in the calendar to schedule posts for that specific date.',
      position: 'bottom'
    }
  ];

  const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 
    'July', 'August', 'September', 'October', 'November', 'December'];
  
  const daysOfWeek = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  const getDaysInMonth = (date: Date) => {
    const year = date.getFullYear();
    const month = date.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const daysInMonth = lastDay.getDate();
    const startingDayOfWeek = firstDay.getDay() === 0 ? 6 : firstDay.getDay() - 1; // Adjust for Monday start
    
    const days = [];
    
    // Previous month's days
    const prevMonthLastDay = new Date(year, month, 0).getDate();
    for (let i = startingDayOfWeek - 1; i >= 0; i--) {
      days.push({
        date: prevMonthLastDay - i,
        isCurrentMonth: false,
        fullDate: new Date(year, month - 1, prevMonthLastDay - i)
      });
    }
    
    // Current month's days
    for (let i = 1; i <= daysInMonth; i++) {
      days.push({
        date: i,
        isCurrentMonth: true,
        fullDate: new Date(year, month, i)
      });
    }
    
    // Next month's days
    const remainingDays = 42 - days.length; // 6 weeks * 7 days
    for (let i = 1; i <= remainingDays; i++) {
      days.push({
        date: i,
        isCurrentMonth: false,
        fullDate: new Date(year, month + 1, i)
      });
    }
    
    return days;
  };

  const getPostsForDate = (date: Date) => {
    return scheduledPosts.filter(post => 
      post.scheduledFor.getDate() === date.getDate() &&
      post.scheduledFor.getMonth() === date.getMonth() &&
      post.scheduledFor.getFullYear() === date.getFullYear()
    );
  };

  const handlePostCreated = async () => {
    await refreshPosts();
  };

  const handleShowMorePosts = (posts: ScheduledPost[], date: Date) => {
    setSelectedDayPosts(posts);
    setSelectedDayDate(date);
    setIsDayModalOpen(true);
  };

  const goToPreviousMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1));
  };

  const goToNextMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1));
  };

  const goToToday = () => {
    setCurrentDate(new Date());
  };

  if (!mounted || loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center space-y-4">
          <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto"></div>
          <p>Loading...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center space-y-4">
          <p>Please sign in to access the dashboard.</p>
        </div>
      </div>
    );
  }

  const days = getDaysInMonth(currentDate);
  const today = new Date();

  return (
    <SidebarProvider>
      <AppSidebar variant="inset" />
      <SidebarInset>
        <div className="h-screen flex flex-col bg-sidebar overflow-hidden">
          {/* Header */}
          <header className="flex h-16 shrink-0 items-center justify-between px-6 bg-sidebar border-b border-gray-300">
            <div className="flex items-center gap-4">
              <SidebarTrigger className="-ml-1 border-0 shadow-none hover:bg-transparent text-sidebar-foreground bg-sidebar" />
              <div className="flex items-center gap-3">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={goToToday}
                  className="text-sidebar-foreground hover:bg-sidebar-accent"
                >
                  Today
                </Button>
                <div className="flex items-center gap-2">
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={goToPreviousMonth}
                    className="h-8 w-8 text-sidebar-foreground hover:bg-sidebar-accent"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={goToNextMonth}
                    className="h-8 w-8 text-sidebar-foreground hover:bg-sidebar-accent"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
                <h2 className="text-xl font-semibold text-sidebar-foreground">
                  {monthNames[currentDate.getMonth()]} {currentDate.getFullYear()}
                </h2>
              </div>
            </div>
            {currentCampaign && (
              <CreatePostDialog
                campaignId={currentCampaign.id}
                campaigns={campaigns}
                onSuccess={handlePostCreated}
                trigger={
                  <Button 
                    data-tour="create-post"
                    className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy font-semibold gap-2 px-6"
                  >
                    Create Post
                    <Image 
                      src="/logo.png" 
                      alt="Antwork Logo" 
                      width={16} 
                      height={16}
                      className="object-contain"
                    />
                  </Button>
                }
              />
            )}
          </header>

          {/* Calendar Grid */}
          <div className="flex-1 flex flex-col min-h-0 px-4">
            {/* Days of week header */}
            <div className="grid grid-cols-7 border-b border-gray-300 shrink-0">
              {daysOfWeek.map((day) => (
                <div
                  key={day}
                  className="py-3 text-center text-sm font-medium text-sidebar-foreground/60 border-r border-gray-300 last:border-r-0"
                >
                  {day}
                </div>
              ))}
            </div>

            {/* Calendar days */}
            <div className="flex-1 grid grid-cols-7 grid-rows-6 min-h-0">
              {days.map((day, index) => {
                const posts = getPostsForDate(day.fullDate);
                const isToday = day.fullDate.toDateString() === today.toDateString();
                
                return (
                  <div
                    key={index}
                    className="border-r border-b border-gray-300 last:border-r-0 overflow-hidden"
                  >
                    {currentCampaign && day.isCurrentMonth ? (
                      <CreatePostDialog
                        campaignId={currentCampaign.id}
                        campaigns={campaigns}
                        onSuccess={handlePostCreated}
                        defaultDate={day.fullDate}
                        trigger={
                          <div className="p-2 hover:bg-sidebar-accent transition-colors h-full">
                            <div className="flex items-start justify-between mb-2">
                              <span
                                className={`text-sm font-medium ${
                                  day.isCurrentMonth ? 'text-sidebar-foreground' : 'text-sidebar-foreground/40'
                                } ${isToday ? 'bg-yellow-400 text-black rounded-full w-6 h-6 flex items-center justify-center text-xs font-semibold' : ''}`}
                              >
                                {day.date}
                              </span>
                            </div>
                            <div className="space-y-1" onClick={(e) => e.stopPropagation()}>
                      {posts.slice(0, 3).map((post) => {
                        const time = post.scheduledFor.toLocaleTimeString('en-US', { 
                          hour: '2-digit', 
                          minute: '2-digit',
                          hour12: false 
                        });
                        
                        // Platform icons mapping
                        const platformIcons: Record<string, string> = {
                          x: '𝕏',
                          linkedin: 'in',
                          facebook: 'f',
                          threads: '@'
                        };
                        
                        return (
                          <UpdatePostDialog
                            key={post.id}
                            post={post}
                            onSuccess={handlePostCreated}
                            trigger={
                              <div className="bg-palette-gold text-palette-navy text-xs px-2 py-1 rounded cursor-pointer hover:bg-palette-gold/90 hover:shadow-md transition-all duration-200 font-medium">
                                <div className="flex items-center justify-between">
                                  <span className="font-semibold">{time}</span>
                                  <div className="flex gap-1">
                                    {post.platforms.map((platform) => (
                                      <span key={platform} className="text-xs">
                                        {platformIcons[platform]}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            }
                          />
                        );
                      })}
                      {posts.length > 3 && (
                        <button
                          onClick={() => handleShowMorePosts(posts, day.fullDate)}
                          className="w-full text-xs text-gray-600 hover:bg-gray-200 rounded px-2 py-1 transition-colors"
                        >
                          {posts.length - 3} more
                        </button>
                      )}
                            </div>
                          </div>
                        }
                      />
                    ) : (
                      <div className="p-2 h-full">
                        <div className="flex items-start justify-between mb-2">
                          <span
                            className={`text-sm font-medium ${
                              day.isCurrentMonth ? 'text-sidebar-foreground' : 'text-sidebar-foreground/40'
                            }`}
                          >
                            {day.date}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </SidebarInset>
      
      {/* Day Posts Modal */}
      <Dialog open={isDayModalOpen} onOpenChange={setIsDayModalOpen}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              Posts for {selectedDayDate?.toLocaleDateString('en-US', { 
                weekday: 'long', 
                year: 'numeric', 
                month: 'long', 
                day: 'numeric' 
              })}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {selectedDayPosts.map((post) => {
              return (
                <UpdatePostDialog
                  key={post.id}
                  post={post}
                  onSuccess={handlePostCreated}
                  trigger={
                    <PostCard post={post} />
                  }
                />
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      {/* OAuth Callback Handler */}
      <Suspense fallback={null}>
        <OAuthCallbackHandler />
      </Suspense>

      {/* Hierarchical Redirect Handler */}
      <Suspense fallback={null}>
        <HierarchicalRedirect />
      </Suspense>

      {/* Guided Tour */}
      <GuidedTour
        steps={tourSteps}
        isActive={shouldShowTour}
        onComplete={completeTour}
        onSkip={skipTour}
      />
    </SidebarProvider>
  );
}
