"use client";

import React, { useState } from 'react';
import Image from 'next/image';
import { motion, AnimatePresence } from 'framer-motion';
import { Sparkles, Heart, MessageCircle, Share2, Bookmark } from 'lucide-react';

interface SocialPlatformPreviewProps {
  platformName: string;
  platformIcon: string;
  platformColor: string;
  mockContent: {
    username: string;
    handle: string;
    text: string;
    timestamp: string;
  };
}

export function SocialPlatformPreview({
  platformName,
  platformIcon,
  platformColor,
  mockContent
}: SocialPlatformPreviewProps) {
  const [isLiked, setIsLiked] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [likes, setLikes] = useState(1234);

  const handleLike = () => {
    setIsLiked(!isLiked);
    setLikes(isLiked ? likes - 1 : likes + 1);
  };

  const handleSave = () => {
    setIsSaved(!isSaved);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 30 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ duration: 0.6 }}
      className="relative"
    >
      {/* Phone Frame */}
      <motion.div 
        className="relative bg-gray-900 rounded-[3rem] p-3 shadow-2xl max-w-[400px] mx-auto"
        whileHover={{ scale: 1.02 }}
        transition={{ type: "spring", stiffness: 300 }}
      >
        {/* Screen Bezel */}
        <div className="bg-black rounded-[2.5rem] overflow-hidden">
          {/* Notch/Dynamic Island */}
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[126px] h-[30px] bg-black rounded-b-[1.5rem] z-20">
            {/* Speaker */}
            <div className="absolute top-2 left-1/2 -translate-x-1/2 w-[56px] h-[5px] bg-gray-800 rounded-full"></div>
            {/* Camera */}
            <div className="absolute top-[6px] left-1/2 translate-x-[28px] w-[8px] h-[8px] bg-gray-800 rounded-full"></div>
          </div>

          {/* Screen Content */}
          <div className="relative bg-white min-h-[700px] max-h-[700px] overflow-hidden flex flex-col">
            {/* Status Bar */}
            <div className="absolute top-0 left-0 right-0 h-11 bg-white z-10 flex items-center justify-between px-6 pt-2">
              <div className="text-[13px] font-semibold text-black">9:41</div>
              <div className="flex items-center gap-1.5">
                {/* Signal bars */}
                <svg width="18" height="12" viewBox="0 0 18 12" fill="none" className="text-black">
                  <rect x="0" y="8" width="3" height="4" fill="currentColor" />
                  <rect x="5" y="5" width="3" height="7" fill="currentColor" />
                  <rect x="10" y="2" width="3" height="10" fill="currentColor" />
                  <rect x="15" y="0" width="3" height="12" fill="currentColor" />
                </svg>
                {/* WiFi */}
                <svg width="18" height="12" viewBox="0 0 18 14" fill="none" className="text-black">
                  <path d="M1.5 5C3.5 3 6 2 9 2C12 2 14.5 3 16.5 5" stroke="currentColor" strokeWidth="3" strokeLinecap="round" fill="none"/>
                  <path d="M4 8.5C6 7 7.5 6.5 9 6.5C10.5 6.5 12 7 14 8.5" stroke="currentColor" strokeWidth="3" strokeLinecap="round" fill="none"/>
                  <circle cx="9" cy="12" r="1.5" fill="currentColor"/>
                </svg>
                {/* Battery */}
                <svg width="27" height="13" viewBox="0 0 27 13" fill="none" className="text-black">
                  <rect x="0.5" y="0.5" width="22" height="12" rx="2.5" stroke="currentColor" opacity="0.35"/>
                  <path opacity="0.4" d="M25 4V9C25.83 8.66 26.5 7.87 26.5 7V6C26.5 5.13 25.83 4.34 25 4Z" fill="currentColor"/>
                  <rect x="2" y="2" width="18" height="9" rx="1" fill="currentColor"/>
                </svg>
              </div>
            </div>

            {/* Content Area */}
            <div className="flex-1 overflow-y-auto pt-11 pb-8 scrollbar-hide bg-white">
              {/* Post Container */}
              <div className="bg-white">
                {/* Platform header mockup */}
                <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
                  <div className="flex items-center gap-3">
                    <motion.div 
                      className="relative w-10 h-10 rounded-full overflow-hidden border-2 border-gray-200"
                      whileHover={{ scale: 1.1 }}
                      transition={{ type: "spring", stiffness: 400 }}
                    >
                      <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-gray-100 to-gray-200">
                        <Image 
                          src="/logo.svg" 
                          alt="Antwork" 
                          width={28} 
                          height={28}
                          className="drop-shadow-md"
                        />
                      </div>
                    </motion.div>
                    <div>
                      <div className="flex items-center gap-1.5">
                        <p className="text-sm font-bold text-gray-900">{mockContent.username}</p>
                        <motion.svg 
                          className="w-4 h-4" 
                          style={{ color: platformColor }} 
                          fill="currentColor" 
                          viewBox="0 0 20 20"
                          whileHover={{ scale: 1.2, rotate: 360 }}
                          transition={{ duration: 0.3 }}
                        >
                          <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                        </motion.svg>
                      </div>
                      <p className="text-xs text-gray-500">{mockContent.handle}</p>
                    </div>
                  </div>
                  <motion.button 
                    className="p-2 hover:bg-gray-100 rounded-full transition-colors"
                    whileHover={{ scale: 1.1 }}
                    whileTap={{ scale: 0.95 }}
                  >
                    <svg className="w-5 h-5 text-gray-700" fill="currentColor" viewBox="0 0 20 20">
                      <path d="M10 6a2 2 0 110-4 2 2 0 010 4zM10 12a2 2 0 110-4 2 2 0 010 4zM10 18a2 2 0 110-4 2 2 0 010 4z" />
                    </svg>
                  </motion.button>
                </div>

                {/* Post Image Placeholder */}
                <motion.div 
                  className="relative aspect-square bg-gradient-to-br from-gray-100 via-gray-50 to-gray-100 cursor-pointer overflow-hidden"
                  whileHover={{ scale: 1.02 }}
                  transition={{ type: "spring", stiffness: 300 }}
                >
                  {/* Animated gradient overlay */}
                  <motion.div
                    className="absolute inset-0 opacity-30"
                    style={{
                      background: `radial-gradient(circle at 50% 50%, ${platformColor}40, transparent 70%)`
                    }}
                    animate={{
                      scale: [1, 1.2, 1],
                      opacity: [0.3, 0.5, 0.3]
                    }}
                    transition={{
                      duration: 3,
                      repeat: Infinity,
                      ease: "easeInOut"
                    }}
                  />
                  
                  <div className="absolute inset-0 flex items-center justify-center">
                    <motion.div 
                      className="text-center space-y-4"
                      initial={{ opacity: 0.7 }}
                      whileHover={{ opacity: 1, scale: 1.05 }}
                    >
                      <motion.div 
                        className="w-24 h-24 mx-auto rounded-2xl flex items-center justify-center shadow-lg relative"
                        style={{ backgroundColor: platformColor + '20' }}
                        whileHover={{ rotate: 360 }}
                        transition={{ duration: 0.6 }}
                      >
                        <div className="absolute inset-0 rounded-2xl" style={{ 
                          boxShadow: `0 0 30px ${platformColor}40` 
                        }} />
                        <Image 
                          src={platformIcon}
                          alt={platformName}
                          width={56}
                          height={56}
                          className="object-contain relative z-10"
                        />
                      </motion.div>
                      <motion.p 
                        className="text-sm text-gray-500 font-semibold"
                        animate={{ opacity: [0.5, 1, 0.5] }}
                        transition={{ duration: 2, repeat: Infinity }}
                      >
                        Your content here
                      </motion.p>
                    </motion.div>
                  </div>
                </motion.div>

                {/* Post Actions */}
                <div className="px-4 py-3 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                      <motion.button 
                        onClick={handleLike}
                        className="relative"
                        whileHover={{ scale: 1.15 }}
                        whileTap={{ scale: 0.9 }}
                      >
                        <AnimatePresence mode="wait">
                          {isLiked ? (
                            <motion.div
                              key="liked"
                              initial={{ scale: 0 }}
                              animate={{ scale: 1 }}
                              exit={{ scale: 0 }}
                              transition={{ type: "spring", stiffness: 500, damping: 15 }}
                            >
                              <Heart className="w-7 h-7 fill-red-500 text-red-500" />
                            </motion.div>
                          ) : (
                            <motion.div
                              key="unliked"
                              initial={{ scale: 0 }}
                              animate={{ scale: 1 }}
                              exit={{ scale: 0 }}
                            >
                              <Heart className="w-7 h-7 text-gray-800 stroke-[2.5]" />
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </motion.button>
                      <motion.button 
                        className="hover:opacity-70 transition-opacity"
                        whileHover={{ scale: 1.15, rotate: -10 }}
                        whileTap={{ scale: 0.9 }}
                      >
                        <MessageCircle className="w-7 h-7 text-gray-800 stroke-[2.5]" />
                      </motion.button>
                      <motion.button 
                        className="hover:opacity-70 transition-opacity"
                        whileHover={{ scale: 1.15 }}
                        whileTap={{ scale: 0.9 }}
                      >
                        <Share2 className="w-7 h-7 text-gray-800 stroke-[2.5]" />
                      </motion.button>
                    </div>
                    <motion.button 
                      onClick={handleSave}
                      whileHover={{ scale: 1.15 }}
                      whileTap={{ scale: 0.9 }}
                    >
                      <AnimatePresence mode="wait">
                        {isSaved ? (
                          <motion.div
                            key="saved"
                            initial={{ scale: 0 }}
                            animate={{ scale: 1 }}
                            exit={{ scale: 0 }}
                            transition={{ type: "spring", stiffness: 500, damping: 15 }}
                          >
                            <Bookmark className="w-7 h-7 fill-gray-900 text-gray-900" />
                          </motion.div>
                        ) : (
                          <motion.div
                            key="unsaved"
                            initial={{ scale: 0 }}
                            animate={{ scale: 1 }}
                            exit={{ scale: 0 }}
                          >
                            <Bookmark className="w-7 h-7 text-gray-800 stroke-[2.5]" />
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </motion.button>
                  </div>

                  {/* Likes count with animation */}
                  <motion.p 
                    className="text-sm font-bold text-gray-900"
                    key={likes}
                    initial={{ scale: 1.2, color: "#EF4444" }}
                    animate={{ scale: 1, color: "#111827" }}
                    transition={{ duration: 0.3 }}
                  >
                    {likes.toLocaleString()} likes
                  </motion.p>

                  {/* Post caption */}
                  <div className="text-sm leading-relaxed">
                    <span className="font-bold text-gray-900 mr-2">{mockContent.username}</span>
                    <span className="text-gray-800">{mockContent.text}</span>
                  </div>

                  {/* Timestamp */}
                  <p className="text-xs text-gray-500 uppercase tracking-wide">{mockContent.timestamp}</p>
                </div>
              </div>
            </div>

            {/* Home Indicator */}
            <div className="absolute bottom-2 left-1/2 -translate-x-1/2 w-[134px] h-[5px] bg-black rounded-full z-10"></div>
          </div>
        </div>
      </motion.div>

      {/* AI Generated Badge */}
      <motion.div
        initial={{ opacity: 0, scale: 0 }}
        whileInView={{ opacity: 1, scale: 1 }}
        viewport={{ once: true }}
        transition={{ delay: 0.3, type: "spring" }}
        className="absolute -top-4 -right-4 bg-palette-orange text-white px-4 py-2 rounded-full text-sm font-semibold shadow-lg flex items-center gap-2 z-30"
      >
        <Sparkles className="w-4 h-4" />
        AI-Optimized
      </motion.div>
    </motion.div>
  );
}
