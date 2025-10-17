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
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { SocialsDialog } from '@/components/forms/social/socials-dialog';
import { GuidedTour } from '@/components/onboarding/guided-tour';
import { ScheduledPost } from '@/types/database';
import Image from 'next/image';
import { useSearchParams, useRouter, useParams } from 'next/navigation';
import { toast } from 'sonner';

// Separate component for handling OAuth callbacks with Suspense
function OAuthCallbackHandler() {
  const [mounted, setMounted] = useState(false);
  const { currentProject, projects, setCurrentProject } = useProject();
  const { startTour, shouldShowTour } = useTour();
  const searchParams = useSearchParams();
  const router = useRouter();
  const params = useParams();

  useEffect(() => {
    setMounted(true);
  }, []);

  // Handle OAuth callback messages and tour trigger
  useEffect(() => {
    if (!mounted) return;

    const success = searchParams.get('success');
    const error = searchParams.get('error');
    const projectId = searchParams.get('projectId');
    const teamId = searchParams.get('teamId');
    const campaignId = searchParams.get('campaignId');
    const message = searchParams.get('message');
    const showTour = searchParams.get('showTour');

    console.log('Campaign page OAuth handler - showTour param:', showTour, 'shouldShowTour:', shouldShowTour);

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

      // Redirect to the appropriate hierarchical URL
      // Teams always exist, so we always use team-based routes
      if (teamId && projectId && campaignId) {
        router.replace(`/home/team/${teamId}/project/${projectId}/campaign/${campaignId}`);
      } else if (teamId && projectId) {
        router.replace(`/home/team/${teamId}/project/${projectId}`);
      } else {
        router.replace('/home');
      }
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

      // Redirect to the appropriate hierarchical URL
      // Teams always exist, so we always use team-based routes
      if (teamId && projectId && campaignId) {
        router.replace(`/home/team/${teamId}/project/${projectId}/campaign/${campaignId}`);
      } else if (teamId && projectId) {
        router.replace(`/home/team/${teamId}/project/${projectId}`);
      } else {
        router.replace('/home');
      }
    }

    // Handle tour trigger - check if showTour param is present
    if (showTour === 'true' && mounted && !shouldShowTour) {
      // Give extra time for all UI elements to render before starting tour
      const timer = setTimeout(() => {
        console.log('Starting tour from onboarding...');
        startTour();
        // Clean up URL
        const currentPath = window.location.pathname;
        router.replace(currentPath, { scroll: false });
      }, 1500); // Increased delay to ensure page is fully rendered
      
      return () => clearTimeout(timer);
    }
  }, [mounted, searchParams, router, projects, currentProject, setCurrentProject, params, startTour, shouldShowTour]);

  return null;
}

export default function CampaignHome() {
  const [mounted, setMounted] = useState(false);
  const { user, loading } = useAuth();
  const { currentCampaign, scheduledPosts, campaigns, refreshPosts, currentProject } = useProject();
  const { shouldShowTour, completeTour, skipTour } = useTour();
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDayPosts, setSelectedDayPosts] = useState<ScheduledPost[]>([]);
  const [selectedDayDate, setSelectedDayDate] = useState<Date | null>(null);
  const [isDayModalOpen, setIsDayModalOpen] = useState(false);
  const [isSocialsDialogOpen, setIsSocialsDialogOpen] = useState(false);
  const searchParams = useSearchParams();
  const router = useRouter();

  // Prevent hydration issues
  useEffect(() => {
    setMounted(true);
  }, []);

  // Handle openSocials parameter
  useEffect(() => {
    if (!mounted) return;
    
    const openSocials = searchParams.get('openSocials');
    if (openSocials === 'true') {
      setIsSocialsDialogOpen(true);
      // Clean up the URL parameter
      const newUrl = new URL(window.location.href);
      newUrl.searchParams.delete('openSocials');
      router.replace(newUrl.pathname + newUrl.search, { scroll: false });
    }
  }, [mounted, searchParams, router]);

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
          <div data-tour="calendar" className="flex-1 flex flex-col min-h-0 px-4">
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
                                    {post.platforms.map((platform) => {
                                      const status = post.platformStatus?.[platform as 'x' | 'linkedin' | 'facebook' | 'threads'];
                                      const showStatus = (post.status === 'published' || post.status === 'failed') && status;
                                      
                                      // Determine background color based on status
                                      let bgColor = '';
                                      if (showStatus) {
                                        bgColor = status === 'success' ? 'bg-green-500' : 'bg-red-500';
                                      }
                                      
                                      return (
                                        <div key={platform} className="relative">
                                          <span 
                                            className={`text-xs inline-block px-1 rounded ${bgColor}`}
                                            title={showStatus ? (status === 'success' ? 'Published successfully' : 'Failed to publish') : ''}
                                          >
                                            {platformIcons[platform]}
                                          </span>
                                        </div>
                                      );
                                    })}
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
              const time = post.scheduledFor.toLocaleTimeString('en-US', { 
                hour: '2-digit', 
                minute: '2-digit',
                hour12: false 
              });
              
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
                    <div className="bg-palette-gold text-palette-navy p-3 rounded cursor-pointer hover:bg-palette-gold/90 hover:shadow-md transition-all duration-200">
                      <div className="flex items-center justify-between mb-2">
                        <span className="font-semibold">{time}</span>
                        <div className="flex gap-2">
                          {post.platforms.map((platform: string) => {
                            const status = post.platformStatus?.[platform as 'x' | 'linkedin' | 'facebook' | 'threads'];
                            const showStatus = (post.status === 'published' || post.status === 'failed') && status;
                            
                            return (
                              <div key={platform} className="relative">
                                {showStatus && (
                                  <div 
                                    className={`absolute -top-1 -right-1 w-3 h-3 rounded-full border-2 border-palette-gold ${
                                      status === 'success' ? 'bg-green-500' : 'bg-red-500'
                                    }`}
                                    title={status === 'success' ? 'Published successfully' : 'Failed to publish'}
                                  />
                                )}
                                <span className="text-sm">
                                  {platformIcons[platform]}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                      <div className="text-sm">{post.content.text}</div>
                      {post.content.hashtags && post.content.hashtags.length > 0 && (
                        <div className="text-xs text-gray-600 mt-1">
                          {post.content.hashtags.join(' ')}
                        </div>
                      )}
                    </div>
                  }
                />
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      {/* Social Connections Dialog */}
      {currentProject && (
        <SocialsDialog
          open={isSocialsDialogOpen}
          onOpenChange={setIsSocialsDialogOpen}
          project={currentProject}
          trigger={<div />}
        />
      )}

      {/* OAuth Callback Handler */}
      <Suspense fallback={null}>
        <OAuthCallbackHandler />
      </Suspense>

      {/* Guided Tour */}
      <GuidedTour
        steps={[
          {
            id: 'project-dropdown',
            target: '[data-tour="project-dropdown"]',
            title: 'Your Projects & Teams',
            description: 'View and switch between your teams and projects here. Each project can have its own social media connections and campaigns.',
            position: 'bottom'
          },
          {
            id: 'social-connections',
            target: '[data-tour="social-connections"]',
            title: 'Connect Your Social Media',
            description: 'Connect your social media accounts here. Each project can have different social media connections, so you can manage multiple brands easily.',
            position: 'bottom'
          },
          {
            id: 'create-campaign',
            target: '[data-tour="create-campaign"]',
            title: 'Create a Campaign',
            description: 'Organize your content with campaigns. Create campaigns for product launches, seasonal content, or any marketing initiative.',
            position: 'right'
          },
          {
            id: 'create-post',
            target: '[data-tour="create-post"]',
            title: 'Create Your First Post',
            description: 'Schedule posts for your social media accounts. You can also click on any day in the calendar to schedule a post for that specific date.',
            position: 'bottom'
          }
        ]}
        isActive={shouldShowTour}
        onComplete={completeTour}
        onSkip={skipTour}
      />
    </SidebarProvider>
  );
}
