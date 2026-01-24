"use client";

import React, { useState } from 'react';
import { motion } from 'framer-motion';
import Image from 'next/image';
import { 
  MessageSquare, 
  Sparkles, 
  Search, 
  Globe, 
  ImagePlus, 
  Check, 
  X as XIcon,
  User,
  Bot
} from 'lucide-react';
import { Button } from '@/components/ui/button';

export function AIContentChatDemo() {
  const [activeTool, setActiveTool] = useState<string | null>(null);
  const [acceptedSuggestions, setAcceptedSuggestions] = useState<Set<string>>(new Set(['2', '3', '5']));

  const toggleSuggestion = (id: string) => {
    const newAccepted = new Set(acceptedSuggestions);
    if (newAccepted.has(id)) {
      newAccepted.delete(id);
    } else {
      newAccepted.add(id);
    }
    setAcceptedSuggestions(newAccepted);
  };

  const chatMessages = [
    {
      role: 'user',
      content: 'Write a LinkedIn post about AI in social media management',
      timestamp: '2:34 PM'
    },
    {
      role: 'ai',
      content: 'I\'ll create a compelling LinkedIn post using your brand voice. Let me search your brand guidelines first.',
      timestamp: '2:34 PM',
      tool: 'brand-search'
    },
    {
      role: 'ai',
      content: 'Found your brand voice: professional yet approachable, data-driven. I\'ve drafted a post with inline suggestions on the left. Review the changes marked in green (additions) and red (removals).',
      timestamp: '2:35 PM'
    },
    {
      role: 'user',
      content: 'Can you add a relevant image?',
      timestamp: '2:36 PM'
    },
    {
      role: 'ai',
      content: 'Creating a custom image that matches your brand colors and style...',
      timestamp: '2:36 PM',
      tool: 'image-generation',
      image: '/logo.png'
    }
  ];

  return (
    <div className="bg-palette-dark rounded-2xl p-4 md:p-8">
      <div className="max-w-7xl mx-auto">
        {/* Demo Header */}
        <div className="text-center space-y-4 mb-8">
          <h2 className="text-2xl md:text-3xl lg:text-4xl font-bold text-palette-cream">
            Chat with AI to refine your content in real-time with inline suggestions
          </h2>
        </div>

        {/* Main Split Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Left Side - Post Preview with Inline Suggestions */}
          <div className="bg-[#1a1a1a] rounded-xl border border-palette-cream/10 p-6 space-y-4 h-[700px] flex flex-col">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-palette-cream">Post Preview</h3>
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded bg-[#0077B5] flex items-center justify-center">
                  <svg className="w-4 h-4 text-white" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z"/>
                  </svg>
                </div>
                <span className="text-sm text-palette-cream/70">LinkedIn</span>
              </div>
            </div>

            {/* Editable Content with Suggestions */}
            <div className="space-y-3 font-mono text-sm flex-1 overflow-y-auto custom-scrollbar pr-2">
              {/* Removed line */}
              <motion.div
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: acceptedSuggestions.has('1') ? 0.3 : 1, x: 0 }}
                className="relative"
              >
                <div className={`${
                  acceptedSuggestions.has('1') 
                    ? 'line-through bg-red-500/10 border-l-4 border-red-500' 
                    : 'bg-red-500/20 border-l-4 border-red-500'
                } p-3 rounded-r text-palette-cream/60`}>
                  AI is changing everything.
                </div>
                {!acceptedSuggestions.has('1') && (
                  <div className="absolute -right-2 top-2 flex gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 w-6 p-0 bg-green-500/20 hover:bg-green-500/30"
                      onClick={() => toggleSuggestion('1')}
                    >
                      <Check className="w-3 h-3 text-green-500" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 w-6 p-0 bg-red-500/20 hover:bg-red-500/30"
                    >
                      <XIcon className="w-3 h-3 text-red-500" />
                    </Button>
                  </div>
                )}
              </motion.div>

              {/* Added lines */}
              <motion.div
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.1 }}
                className="relative"
              >
                <div className={`${
                  acceptedSuggestions.has('2')
                    ? 'bg-green-500/10 border-l-4 border-green-500'
                    : 'bg-green-500/20 border-l-4 border-green-500'
                } p-3 rounded-r text-palette-cream`}>
                  AI is revolutionizing how teams manage social media.
                </div>
                {acceptedSuggestions.has('2') && (
                  <div className="absolute -right-2 top-2 flex gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 w-6 p-0 bg-gray-500/20 hover:bg-gray-500/30"
                      onClick={() => toggleSuggestion('2')}
                    >
                      <XIcon className="w-3 h-3 text-gray-400" />
                    </Button>
                  </div>
                )}
              </motion.div>

              <motion.div
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.2 }}
                className="relative"
              >
                <div className={`${
                  acceptedSuggestions.has('3')
                    ? 'bg-green-500/10 border-l-4 border-green-500'
                    : 'bg-green-500/20 border-l-4 border-green-500'
                } p-3 rounded-r text-palette-cream`}>
                  Here&apos;s what we&apos;re seeing:
                </div>
                {acceptedSuggestions.has('3') && (
                  <div className="absolute -right-2 top-2 flex gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 w-6 p-0 bg-gray-500/20 hover:bg-gray-500/30"
                      onClick={() => toggleSuggestion('3')}
                    >
                      <XIcon className="w-3 h-3 text-gray-400" />
                    </Button>
                  </div>
                )}
              </motion.div>

              {/* Removed line */}
              <motion.div
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: acceptedSuggestions.has('4') ? 0.3 : 1, x: 0 }}
                transition={{ delay: 0.3 }}
                className="relative"
              >
                <div className={`${
                  acceptedSuggestions.has('4')
                    ? 'line-through bg-red-500/10 border-l-4 border-red-500'
                    : 'bg-red-500/20 border-l-4 border-red-500'
                } p-3 rounded-r text-palette-cream/60`}>
                  It makes things faster
                </div>
                {!acceptedSuggestions.has('4') && (
                  <div className="absolute -right-2 top-2 flex gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 w-6 p-0 bg-green-500/20 hover:bg-green-500/30"
                      onClick={() => toggleSuggestion('4')}
                    >
                      <Check className="w-3 h-3 text-green-500" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 w-6 p-0 bg-red-500/20 hover:bg-red-500/30"
                    >
                      <XIcon className="w-3 h-3 text-red-500" />
                    </Button>
                  </div>
                )}
              </motion.div>

              {/* Added multi-line content */}
              <motion.div
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.4 }}
                className="relative"
              >
                <div className={`${
                  acceptedSuggestions.has('5')
                    ? 'bg-green-500/10 border-l-4 border-green-500'
                    : 'bg-green-500/20 border-l-4 border-green-500'
                } p-3 rounded-r text-palette-cream whitespace-pre-line`}>
                  • 70% faster content creation{'\n'}• Perfect brand consistency{'\n'}• Data-backed insights
                </div>
                {acceptedSuggestions.has('5') && (
                  <div className="absolute -right-2 top-2 flex gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 w-6 p-0 bg-gray-500/20 hover:bg-gray-500/30"
                      onClick={() => toggleSuggestion('5')}
                    >
                      <XIcon className="w-3 h-3 text-gray-400" />
                    </Button>
                  </div>
                )}
              </motion.div>

              {/* Normal content */}
              <div className="p-3 text-palette-cream">
                The future of social media management is here. 🚀
              </div>

              {/* Generated Image Preview */}
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: 0.6 }}
                className="mt-4 rounded-lg overflow-hidden border border-green-500/30 bg-green-500/5"
              >
                <div className="aspect-video relative">
                  <Image
                    src="/demo-social-image.png"
                    alt="AI Generated Antwork Social Media Post"
                    fill
                    className="object-cover"
                  />
                  <div className="absolute top-2 right-2 bg-green-500 text-white text-xs px-2 py-1 rounded-full flex items-center gap-1">
                    <Sparkles className="w-3 h-3" />
                    AI Generated
                  </div>
                </div>
                <div className="p-2 bg-palette-dark-lighter text-xs text-palette-cream/60">
                  Brand-matched image • 1200x630px
                </div>
              </motion.div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center justify-between pt-4 border-t border-palette-cream/10">
              <div className="text-xs text-palette-cream/50">
                3 suggestions accepted • 2 pending
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="text-xs border-palette-cream/20 text-palette-cream/70 hover:bg-palette-cream/5"
                >
                  Accept All
                </Button>
                <Button
                  size="sm"
                  className="text-xs bg-palette-orange text-white hover:bg-palette-orange/90"
                >
                  Publish Post
                </Button>
              </div>
            </div>
          </div>

          {/* Right Side - AI Chat Interface */}
          <div className="bg-[#1a1a1a] rounded-xl border border-palette-cream/10 p-6 flex flex-col h-[700px]">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-palette-cream flex items-center gap-2">
                <Bot className="w-5 h-5 text-palette-orange" />
                AI Assistant
              </h3>
              <div className="flex items-center gap-1">
                <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse"></div>
                <span className="text-xs text-palette-cream/50">Active</span>
              </div>
            </div>

            {/* Chat Messages */}
            <div className="flex-1 overflow-y-auto space-y-4 mb-4 pr-2 custom-scrollbar">
              {chatMessages.map((message, index) => (
                <motion.div
                  key={index}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: index * 0.15 }}
                  className={`flex gap-3 ${message.role === 'user' ? 'flex-row-reverse' : 'flex-row'}`}
                >
                  {/* Avatar */}
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${
                    message.role === 'user' 
                      ? 'bg-palette-cream/10' 
                      : 'bg-palette-orange/20'
                  }`}>
                    {message.role === 'user' ? (
                      <User className="w-4 h-4 text-palette-cream" />
                    ) : (
                      <Bot className="w-4 h-4 text-palette-orange" />
                    )}
                  </div>

                  {/* Message Content */}
                  <div className={`flex-1 ${message.role === 'user' ? 'text-right' : 'text-left'}`}>
                    <div className={`inline-block max-w-[85%] rounded-2xl p-4 ${
                      message.role === 'user'
                        ? 'bg-palette-orange/20 text-palette-cream'
                        : 'bg-palette-dark-lighter text-palette-cream/90'
                    }`}>
                      {message.tool && (
                        <div className="mb-2 flex items-center gap-2 text-xs text-palette-orange">
                          {message.tool === 'brand-search' && (
                            <>
                              <Search className="w-3 h-3" />
                              <span>Brand Search Active</span>
                            </>
                          )}
                          {message.tool === 'image-generation' && (
                            <>
                              <ImagePlus className="w-3 h-3" />
                              <span>Generating Image</span>
                            </>
                          )}
                        </div>
                      )}
                      <p className="text-sm leading-relaxed">{message.content}</p>
                      {message.image && (
                        <div className="mt-2 rounded-lg overflow-hidden relative aspect-video">
                          <Image
                            src="/demo-social-image.png"
                            alt="AI Generated Image"
                            fill
                            className="object-cover"
                          />
                        </div>
                      )}
                    </div>
                    <div className="mt-1 text-xs text-palette-cream/40 px-2">
                      {message.timestamp}
                    </div>
                  </div>
                </motion.div>
              ))}
            </div>

            {/* Input Area with Integrated Tools */}
            <div className="relative">
              <div className="flex gap-1 md:gap-2 items-center bg-palette-dark-lighter border border-palette-cream/10 rounded-lg px-2 md:px-3 py-2">
                {/* Tool Buttons Integrated */}
                <div className="flex gap-0.5 md:gap-1 border-r border-palette-cream/10 pr-1 md:pr-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    className={`h-7 w-7 md:h-8 md:w-8 p-0 ${
                      activeTool === 'brand-search'
                        ? 'bg-palette-orange/20 text-palette-orange'
                        : 'text-palette-cream/50 hover:text-palette-orange hover:bg-palette-orange/10'
                    }`}
                    onClick={() => setActiveTool(activeTool === 'brand-search' ? null : 'brand-search')}
                    title="Brand Search"
                  >
                    <Search className="w-3 h-3 md:w-4 md:h-4" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className={`h-7 w-7 md:h-8 md:w-8 p-0 ${
                      activeTool === 'web-search'
                        ? 'bg-palette-orange/20 text-palette-orange'
                        : 'text-palette-cream/50 hover:text-palette-orange hover:bg-palette-orange/10'
                    }`}
                    onClick={() => setActiveTool(activeTool === 'web-search' ? null : 'web-search')}
                    title="Web Search"
                  >
                    <Globe className="w-3 h-3 md:w-4 md:h-4" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className={`h-7 w-7 md:h-8 md:w-8 p-0 ${
                      activeTool === 'image-gen'
                        ? 'bg-palette-orange/20 text-palette-orange'
                        : 'text-palette-cream/50 hover:text-palette-orange hover:bg-palette-orange/10'
                    }`}
                    onClick={() => setActiveTool(activeTool === 'image-gen' ? null : 'image-gen')}
                    title="Generate Image"
                  >
                    <ImagePlus className="w-3 h-3 md:w-4 md:h-4" />
                  </Button>
                </div>
                
                {/* Input Field */}
                <input
                  type="text"
                  placeholder="Ask AI to refine your post..."
                  className="ai-chat-input flex-1 bg-transparent border-0 text-[10px] md:text-sm text-palette-cream placeholder:text-palette-cream/40 focus:outline-none min-w-0"
                />
                
                {/* Send Button */}
                <Button
                  size="sm"
                  className="bg-palette-orange text-white hover:bg-palette-orange/90 h-7 w-7 md:h-8 md:w-8 p-0 flex-shrink-0"
                >
                  <MessageSquare className="w-3 h-3 md:w-4 md:h-4" />
                </Button>
              </div>
              
              {/* Active Tool Indicator */}
              {activeTool && (
                <motion.div
                  initial={{ opacity: 0, y: -5 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="absolute -top-8 left-0 text-xs text-palette-orange flex items-center gap-1"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>
                    {activeTool === 'brand-search' && 'Brand Search Active'}
                    {activeTool === 'web-search' && 'Web Search Active'}
                    {activeTool === 'image-gen' && 'Image Generation Active'}
                  </span>
                </motion.div>
              )}
            </div>
          </div>
        </div>

        {/* Legend */}
        <div className="mt-6 flex flex-wrap gap-4 justify-center text-xs text-palette-cream/60">
          <div className="flex items-center gap-2">
            <div className="w-4 h-1 bg-green-500"></div>
            <span>Added text</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-4 h-1 bg-red-500"></div>
            <span>Removed text</span>
          </div>
          <div className="flex items-center gap-2">
            <Check className="w-3 h-3 text-green-500" />
            <span>Accept suggestion</span>
          </div>
          <div className="flex items-center gap-2">
            <XIcon className="w-3 h-3 text-red-500" />
            <span>Reject suggestion</span>
          </div>
          <div className="flex items-center gap-2">
            <Search className="w-3 h-3 text-palette-orange" />
            <Globe className="w-3 h-3 text-palette-orange" />
            <ImagePlus className="w-3 h-3 text-palette-orange" />
            <span>AI Tools</span>
          </div>
        </div>
      </div>

      <style jsx global>{`
        .custom-scrollbar::-webkit-scrollbar {
          width: 6px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: rgba(243, 231, 208, 0.05);
          border-radius: 3px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: rgba(255, 109, 31, 0.3);
          border-radius: 3px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: rgba(255, 109, 31, 0.5);
        }
        .ai-chat-input {
          font-size: 10px !important;
        }
        .ai-chat-input::placeholder {
          font-size: 10px !important;
        }
        @media (min-width: 768px) {
          .ai-chat-input {
            font-size: 0.875rem !important;
          }
          .ai-chat-input::placeholder {
            font-size: 0.875rem !important;
          }
        }
      `}</style>
    </div>
  );
}
