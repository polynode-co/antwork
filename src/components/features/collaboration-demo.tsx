"use client";

import React from 'react';
import { motion } from 'framer-motion';
import { Users, Shield, CheckCircle2, MessageSquare, FolderOpen } from 'lucide-react';

export function CollaborationDemo() {
  const workspaces = [
    { name: 'Client: Tech Startup', members: 5, posts: 24, color: '#ff6d1f' },
    { name: 'Client: E-commerce Brand', members: 3, posts: 18, color: '#8b5cf6' },
    { name: 'Client: SaaS Company', members: 4, posts: 31, color: '#10b981' },
  ];

  const teamMembers = [
    { name: 'Sarah Johnson', role: 'Admin', avatar: 'SJ', color: '#ff6d1f' },
    { name: 'Mike Chen', role: 'Editor', avatar: 'MC', color: '#8b5cf6' },
    { name: 'Emma Davis', role: 'Contributor', avatar: 'ED', color: '#10b981' },
  ];

  const approvalFlow = [
    { step: 'Draft Created', user: 'Emma', status: 'completed' },
    { step: 'Review', user: 'Mike', status: 'completed' },
    { step: 'Approval', user: 'Sarah', status: 'pending' },
    { step: 'Publish', user: 'System', status: 'waiting' },
  ];

  return (
    <div className="bg-palette-dark rounded-2xl border border-palette-cream/10 p-8 md:p-12">
      <div className="max-w-6xl mx-auto space-y-8">
        {/* Demo Header */}
        <div className="text-center space-y-4">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-palette-orange/10 border border-palette-orange/20">
            <Users className="w-4 h-4 text-palette-orange" />
            <span className="text-sm font-semibold text-palette-cream">Team Workspace</span>
          </div>
          <p className="text-palette-cream/70">
            Manage multiple brands with role-based permissions and approval workflows
          </p>
        </div>

        {/* Workspaces Grid */}
        <div>
          <h3 className="text-lg font-bold text-palette-cream mb-4 flex items-center gap-2">
            <FolderOpen className="w-5 h-5 text-palette-orange" />
            Your Workspaces
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {workspaces.map((workspace, index) => (
              <motion.div
                key={index}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.1 }}
                className="bg-[#1a1a1a] rounded-xl p-6 border border-palette-cream/10 hover:border-palette-orange/30 transition-colors cursor-pointer"
              >
                <div 
                  className="w-12 h-12 rounded-lg mb-4 flex items-center justify-center font-bold text-white"
                  style={{ backgroundColor: workspace.color }}
                >
                  {workspace.name.split(':')[1].trim().substring(0, 2).toUpperCase()}
                </div>
                <h4 className="font-semibold text-palette-cream mb-2">{workspace.name}</h4>
                <div className="space-y-1 text-sm text-palette-cream/60">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4" />
                    <span>{workspace.members} members</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <MessageSquare className="w-4 h-4" />
                    <span>{workspace.posts} posts</span>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        </div>

        {/* Team Members & Roles */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Team Members */}
          <div>
            <h3 className="text-lg font-bold text-palette-cream mb-4 flex items-center gap-2">
              <Users className="w-5 h-5 text-palette-orange" />
              Team Members
            </h3>
            <div className="bg-[#1a1a1a] rounded-xl p-4 border border-palette-cream/10 space-y-3">
              {teamMembers.map((member, index) => (
                <motion.div
                  key={index}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.3 + index * 0.1 }}
                  className="flex items-center gap-3 p-3 rounded-lg bg-palette-dark hover:bg-palette-dark-lighter transition-colors"
                >
                  <div 
                    className="w-10 h-10 rounded-full flex items-center justify-center font-bold text-white text-sm flex-shrink-0"
                    style={{ backgroundColor: member.color }}
                  >
                    {member.avatar}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-palette-cream text-sm">{member.name}</div>
                    <div className="text-xs text-palette-cream/60">{member.role}</div>
                  </div>
                  <Shield className="w-4 h-4 text-palette-cream/40 flex-shrink-0" />
                </motion.div>
              ))}
            </div>
          </div>

          {/* Approval Flow */}
          <div>
            <h3 className="text-lg font-bold text-palette-cream mb-4 flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-palette-orange" />
              Approval Workflow
            </h3>
            <div className="bg-[#1a1a1a] rounded-xl p-4 border border-palette-cream/10">
              <div className="space-y-3">
                {approvalFlow.map((step, index) => (
                  <motion.div
                    key={index}
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.5 + index * 0.1 }}
                    className="flex items-center gap-3"
                  >
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${
                      step.status === 'completed' 
                        ? 'bg-green-500/20 text-green-500'
                        : step.status === 'pending'
                        ? 'bg-palette-orange/20 text-palette-orange'
                        : 'bg-palette-dark text-palette-cream/40'
                    }`}>
                      {step.status === 'completed' ? (
                        <CheckCircle2 className="w-5 h-5" />
                      ) : (
                        <span className="text-xs font-bold">{index + 1}</span>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className={`text-sm font-medium ${
                        step.status === 'waiting' ? 'text-palette-cream/40' : 'text-palette-cream'
                      }`}>
                        {step.step}
                      </div>
                      <div className="text-xs text-palette-cream/60">{step.user}</div>
                    </div>
                    {step.status === 'pending' && (
                      <div className="px-2 py-1 rounded-full bg-palette-orange/20 text-palette-orange text-xs font-medium flex-shrink-0">
                        Action needed
                      </div>
                    )}
                  </motion.div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Features Callout */}
        <div className="flex flex-wrap gap-4 justify-center pt-4">
          <div className="flex items-center gap-2 text-sm text-palette-cream/60">
            <Users className="w-4 h-4 text-green-500" />
            <span>Role-based permissions</span>
          </div>
          <div className="flex items-center gap-2 text-sm text-palette-cream/60">
            <Shield className="w-4 h-4 text-green-500" />
            <span>Approval workflows</span>
          </div>
          <div className="flex items-center gap-2 text-sm text-palette-cream/60">
            <FolderOpen className="w-4 h-4 text-green-500" />
            <span>Multi-workspace</span>
          </div>
        </div>
      </div>
    </div>
  );
}
