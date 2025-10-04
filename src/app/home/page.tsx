'use client'

import React, { useState, useEffect } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { AppSidebar } from '@/components/navigation/app-sidebar';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface ScheduledPost {
  id: string;
  title: string;
  time: string;
  date: Date;
}

export default function Home() {
  const [mounted, setMounted] = useState(false);
  const { user, loading } = useAuth();
  const [currentDate, setCurrentDate] = useState(new Date());
  
  // Mock scheduled posts
  const [scheduledPosts] = useState<ScheduledPost[]>([
    { id: '1', title: "Exploring AI's pote...", time: '18:00', date: new Date(2025, 9, 4) },
    { id: '2', title: 'Unlocking the future o...', time: '18:00', date: new Date(2025, 9, 7) },
    { id: '3', title: 'Building your AI startu...', time: '18:00', date: new Date(2025, 9, 9) },
    { id: '4', title: 'From MVP to scaling-...', time: '18:00', date: new Date(2025, 9, 11) },
    { id: '5', title: 'The key to AI success ...', time: '18:00', date: new Date(2025, 9, 14) },
    { id: '6', title: 'Are you building a bus...', time: '18:00', date: new Date(2025, 9, 16) },
    { id: '7', title: 'Explore AI ethics: Mak...', time: '18:00', date: new Date(2025, 9, 18) },
    { id: '8', title: "Let's talk about meas...", time: '18:00', date: new Date(2025, 9, 21) },
    { id: '9', title: 'Looking at the impact ...', time: '18:00', date: new Date(2025, 9, 23) },
    { id: '10', title: 'Leveraging AI to opti...', time: '18:00', date: new Date(2025, 9, 25) },
    { id: '11', title: 'Creating an AI-powere...', time: '12:00', date: new Date(2025, 9, 28) },
    { id: '12', title: 'Ready to dive into the...', time: '12:00', date: new Date(2025, 9, 30) },
  ]);

  // Prevent hydration issues
  useEffect(() => {
    setMounted(true);
  }, []);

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
      post.date.getDate() === date.getDate() &&
      post.date.getMonth() === date.getMonth() &&
      post.date.getFullYear() === date.getFullYear()
    );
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
        <div className="h-screen flex flex-col bg-sidebar">
          {/* Header */}
          <header className="flex h-16 shrink-0 items-center justify-between px-6 bg-sidebar border-b border-sidebar-border">
            <div className="flex items-center gap-4">
              <SidebarTrigger className="-ml-1 border-0 shadow-none hover:bg-transparent text-white" />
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
            <Button className="bg-blue-600 hover:bg-blue-700 text-white">
              <Plus className="h-4 w-4 mr-2" />
              Create Post
            </Button>
          </header>

          {/* Calendar Grid */}
          <div className="flex-1 flex flex-col overflow-hidden">
            {/* Days of week header */}
            <div className="grid grid-cols-7 border-b border-sidebar-border">
              {daysOfWeek.map((day) => (
                <div
                  key={day}
                  className="py-3 text-center text-sm font-medium text-sidebar-foreground/60 border-r border-sidebar-border last:border-r-0"
                >
                  {day}
                </div>
              ))}
            </div>

            {/* Calendar days */}
            <div className="flex-1 grid grid-cols-7 grid-rows-6">
              {days.map((day, index) => {
                const posts = getPostsForDate(day.fullDate);
                const isToday = day.fullDate.toDateString() === today.toDateString();
                
                return (
                  <div
                    key={index}
                    className="border-r border-b border-sidebar-border last:border-r-0 p-2 overflow-hidden hover:bg-sidebar-accent transition-colors"
                  >
                    <div className="flex items-start justify-between mb-2">
                      <span
                        className={`text-sm font-medium ${
                          day.isCurrentMonth ? 'text-sidebar-foreground' : 'text-sidebar-foreground/40'
                        } ${isToday ? 'bg-red-600 text-white rounded-full w-6 h-6 flex items-center justify-center text-xs' : ''}`}
                      >
                        {day.date}
                      </span>
                    </div>
                    <div className="space-y-1">
                      {posts.map((post) => (
                        <div
                          key={post.id}
                          className="bg-blue-600 text-white text-xs px-2 py-1 rounded truncate cursor-pointer hover:bg-blue-700 transition-colors"
                        >
                          <div className="font-medium">{post.time}</div>
                          <div className="truncate">{post.title}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
