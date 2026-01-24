"use client";

import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { 
  Calendar as CalendarIcon, 
  Clock, 
  Globe as GlobeIcon, 
  CheckCircle2, 
  Move,
  Sparkles,
  TrendingUp,
  Image as ImageIcon
} from 'lucide-react';
import Image from 'next/image';

interface ScheduledPost {
  id: number;
  day: number;
  dayName: string;
  time: string;
  platform: string;
  platformColor: string;
  status: 'scheduled' | 'optimal' | 'draft';
  content: string;
  hasMedia: boolean;
  engagement?: string;
}

export function SchedulingDemo() {
  const [hoveredPost, setHoveredPost] = useState<number | null>(null);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);

  const mockPosts: ScheduledPost[] = [
    { 
      id: 1,
      day: 1, 
      dayName: 'Mon', 
      time: '9:00 AM', 
      platform: 'LinkedIn', 
      platformColor: '#0A66C2',
      status: 'scheduled',
      content: 'Excited to share our latest product update...',
      hasMedia: true,
      engagement: '+15% avg'
    },
    { 
      id: 2,
      day: 2, 
      dayName: 'Tue', 
      time: '2:00 PM', 
      platform: 'X', 
      platformColor: '#000000',
      status: 'optimal',
      content: 'Just launched: AI-powered scheduling that...',
      hasMedia: false,
      engagement: '+22% avg'
    },
    { 
      id: 3,
      day: 3, 
      dayName: 'Wed', 
      time: '10:30 AM', 
      platform: 'Instagram', 
      platformColor: '#E4405F',
      status: 'scheduled',
      content: 'Behind the scenes of our creative process ✨',
      hasMedia: true,
      engagement: '+18% avg'
    },
    { 
      id: 4,
      day: 4, 
      dayName: 'Thu', 
      time: '1:00 PM', 
      platform: 'LinkedIn', 
      platformColor: '#0A66C2',
      status: 'optimal',
      content: 'Thrilled to announce our partnership with...',
      hasMedia: true,
      engagement: '+25% avg'
    },
    { 
      id: 5,
      day: 5, 
      dayName: 'Fri', 
      time: '11:00 AM', 
      platform: 'Facebook', 
      platformColor: '#1877F2',
      status: 'scheduled',
      content: 'Weekend inspiration: How successful teams...',
      hasMedia: true,
      engagement: '+12% avg'
    },
    { 
      id: 6,
      day: 6, 
      dayName: 'Sat', 
      time: '3:00 PM', 
      platform: 'X', 
      platformColor: '#000000',
      status: 'optimal',
      content: 'Quick tip: Boost engagement by 30% with...',
      hasMedia: false,
      engagement: '+30% avg'
    },
  ];

  const getPostsForDay = (day: number) => mockPosts.filter(post => post.day === day);
  const daysOfWeek = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  return (
    <div className="bg-palette-dark rounded-2xl border border-palette-cream/10 p-6 md:p-10">
      <div className="max-w-7xl mx-auto space-y-8">
        {/* Demo Header */}
        <div className="text-center space-y-4">
          <motion.div 
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-palette-orange/10 border border-palette-orange/20"
          >
            <CalendarIcon className="w-4 h-4 text-palette-orange" />
            <span className="text-sm font-semibold text-palette-cream">Calendar View</span>
          </motion.div>
          <motion.p 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.1 }}
            className="text-palette-cream/70 text-base"
          >
            Visualize and manage your entire content schedule at a glance
          </motion.p>
        </div>

        {/* Enhanced Calendar Grid */}
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          className="bg-[#1a1a1a] rounded-xl p-4 md:p-6 border border-palette-cream/5"
        >
          {/* Week Header */}
          <div className="grid grid-cols-7 gap-2 mb-4">
            {daysOfWeek.map((day) => (
              <div key={day} className="text-center text-xs md:text-sm font-semibold text-palette-cream/70 py-2">
                {day}
              </div>
            ))}
          </div>

          {/* Calendar Days */}
          <div className="grid grid-cols-7 gap-2">
            {/* Empty cell for padding */}
            <div className="aspect-square rounded-lg bg-palette-dark/30 border border-palette-cream/5"></div>
            
            {/* Days with posts */}
            {[1, 2, 3, 4, 5, 6].map((day, index) => {
              const postsForDay = getPostsForDay(day);
              const hasOptimalPost = postsForDay.some(p => p.status === 'optimal');
              const isSelected = selectedDay === day;
              
              return (
                <motion.div
                  key={day}
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ delay: 0.3 + index * 0.05 }}
                  onClick={() => setSelectedDay(isSelected ? null : day)}
                  className={`
                    aspect-square rounded-lg bg-palette-dark border p-2 
                    hover:border-palette-orange/50 transition-all duration-300 cursor-pointer
                    ${isSelected ? 'border-palette-orange shadow-lg shadow-palette-orange/20' : 'border-palette-cream/10'}
                    ${hasOptimalPost ? 'ring-1 ring-green-500/30' : ''}
                  `}
                >
                  <div className="flex flex-col h-full">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-sm md:text-base font-medium text-palette-cream">{day}</span>
                      {hasOptimalPost && (
                        <Sparkles className="w-3 h-3 text-green-400" />
                      )}
                    </div>
                    <div className="flex-1 space-y-1 overflow-hidden">
                      {postsForDay.map((post) => (
                        <div
                          key={post.id}
                          className={`text-[10px] md:text-xs px-1.5 py-1 rounded truncate ${
                            post.status === 'optimal'
                              ? 'bg-green-500/20 text-green-400'
                              : 'bg-palette-orange/20 text-palette-orange'
                          }`}
                          title={post.time}
                        >
                          {post.time}
                        </div>
                      ))}
                    </div>
                    {postsForDay.length > 0 && (
                      <div className="text-[10px] text-palette-cream/40 text-center mt-1">
                        {postsForDay.length} post{postsForDay.length > 1 ? 's' : ''}
                      </div>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </div>
        </motion.div>

        {/* Enhanced Post Queue Preview */}
        <div className="space-y-4">
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.5 }}
            className="flex items-center justify-between"
          >
            <h3 className="text-lg font-semibold text-palette-cream">Upcoming Posts</h3>
            <div className="flex items-center gap-2 text-xs text-palette-cream/50">
              <Move className="w-3 h-3" />
              <span>Drag & drop to reschedule</span>
            </div>
          </motion.div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {mockPosts.slice(0, 4).map((post, index) => (
              <motion.div
                key={post.id}
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.6 + index * 0.1 }}
                onHoverStart={() => setHoveredPost(post.id)}
                onHoverEnd={() => setHoveredPost(null)}
                className={`
                  bg-[#1a1a1a] rounded-xl p-4 border border-palette-cream/10 
                  hover:border-palette-cream/20 transition-all duration-300 cursor-move
                  ${hoveredPost === post.id ? 'shadow-lg shadow-palette-orange/10 scale-[1.02]' : ''}
                `}
              >
                <div className="flex items-start gap-4">
                  {/* Platform Icon with Color */}
                  <div 
                    className="w-12 h-12 rounded-lg flex items-center justify-center flex-shrink-0 relative"
                    style={{ backgroundColor: `${post.platformColor}15` }}
                  >
                    <div className="relative w-6 h-6">
                      <Image
                        src={`/${post.platform.toLowerCase()}-logo.${post.platform === 'Threads' ? 'webp' : 'svg'}`}
                        alt={post.platform}
                        width={24}
                        height={24}
                        className={post.platform === 'LinkedIn' || post.platform === 'Facebook' ? '' : 'brightness-0 invert'}
                      />
                    </div>
                  </div>

                  {/* Post Details */}
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="font-semibold text-palette-cream text-sm">
                            {post.platform}
                          </span>
                          {post.status === 'optimal' && (
                            <motion.span 
                              initial={{ scale: 0 }}
                              animate={{ scale: 1 }}
                              className="text-xs px-2 py-0.5 rounded-full bg-green-500/20 text-green-400 flex items-center gap-1"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              Optimal
                            </motion.span>
                          )}
                        </div>
                        <p className="text-xs text-palette-cream/60 line-clamp-2 mb-2">
                          {post.content}
                        </p>
                      </div>
                      {post.hasMedia && (
                        <div className="p-1.5 rounded bg-palette-dark">
                          <ImageIcon className="w-3 h-3 text-palette-cream/40" />
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3 text-xs text-palette-cream/50">
                        <span className="flex items-center gap-1">
                          <CalendarIcon className="w-3 h-3" />
                          {post.dayName}
                        </span>
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {post.time}
                        </span>
                      </div>
                      
                      {post.engagement && (
                        <div className="flex items-center gap-1 text-xs text-green-400">
                          <TrendingUp className="w-3 h-3" />
                          <span>{post.engagement}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Status Indicator */}
                  <motion.div 
                    animate={{ scale: hoveredPost === post.id ? 1.2 : 1 }}
                    className={`w-2 h-2 rounded-full flex-shrink-0 ${
                      post.status === 'optimal' ? 'bg-green-500' : 'bg-palette-orange'
                    }`} 
                  />
                </div>
              </motion.div>
            ))}
          </div>
        </div>

        {/* Enhanced Features Callout */}
        <motion.div 
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 1 }}
          className="flex flex-wrap gap-6 justify-center pt-6 border-t border-palette-cream/5"
        >
          {[
            { icon: Clock, text: 'Optimal timing AI', color: 'text-green-400' },
            { icon: GlobeIcon, text: 'Multi-timezone support', color: 'text-blue-400' },
            { icon: Move, text: 'Drag & drop rescheduling', color: 'text-purple-400' },
          ].map((feature, index) => (
            <motion.div
              key={feature.text}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 1.1 + index * 0.1 }}
              className="flex items-center gap-2 text-sm group"
            >
              <div className="p-2 rounded-lg bg-[#1a1a1a] border border-palette-cream/10 group-hover:border-palette-cream/20 transition-colors">
                <feature.icon className={`w-4 h-4 ${feature.color}`} />
              </div>
              <span className="text-palette-cream/70 group-hover:text-palette-cream transition-colors">
                {feature.text}
              </span>
            </motion.div>
          ))}
        </motion.div>
      </div>
    </div>
  );
}
