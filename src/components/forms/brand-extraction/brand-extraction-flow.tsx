"use client"

import React, { useState, useEffect } from 'react'
import { BrandExtractionLoader } from './brand-extraction-loader'
import { BrandExtractionReviewV2, ExtractedBrandData } from './brand-extraction-review-v2'

interface BrandExtractionFlowProps {
  jobId?: string
  extractedData: ExtractedBrandData | null
  isExtracting: boolean
  progress?: number
  message?: string
  workspaceId: string
  websiteUrl?: string
  onSave: (data: ExtractedBrandData) => void | Promise<void>
  className?: string
}

/**
 * Orchestrates the brand extraction flow:
 * 1. Shows loader while extraction is in progress
 * 2. Smoothly transitions to review page when extraction completes
 * 3. Handles the fade-out/slide-in animation
 */
export function BrandExtractionFlow({
  jobId,
  extractedData,
  isExtracting,
  progress,
  message,
  workspaceId,
  websiteUrl,
  onSave,
  className,
}: BrandExtractionFlowProps) {
  const [showLoader, setShowLoader] = useState(isExtracting)
  const [showReview, setShowReview] = useState(false)
  const [isReviewSliding, setIsReviewSliding] = useState(false)

  useEffect(() => {
    if (isExtracting) {
      setShowLoader(true)
      setShowReview(false)
      setIsReviewSliding(false)
    }
  }, [isExtracting])

  useEffect(() => {
    // When extraction completes and we have data, trigger transition
    if (!isExtracting && extractedData && showLoader) {
      // Start showing review (but off-screen)
      setShowReview(true)
      
      // Small delay, then trigger slide-in animation
      setTimeout(() => {
        setIsReviewSliding(true)
      }, 100)
      
      // Hide loader after review starts sliding in
      setTimeout(() => {
        setShowLoader(false)
      }, 400)
    }
  }, [isExtracting, extractedData, showLoader])

  const handleLoaderComplete = () => {
    // Loader signals it's ready to exit
    // The useEffect above will handle the actual transition
  }

  if (!showLoader && !showReview) {
    return null
  }

  return (
    <div className={className}>
      {/* Loader - fades out */}
      {showLoader && (
        <BrandExtractionLoader
          progress={progress}
          message={message}
          isComplete={!isExtracting && progress === 100}
          onComplete={handleLoaderComplete}
        />
      )}

      {/* Review Page - slides in from right */}
      {showReview && extractedData && (
        <BrandExtractionReviewV2
          extractedData={extractedData}
          workspaceId={workspaceId}
          websiteUrl={websiteUrl}
          onSave={onSave}
          isSliding={isReviewSliding}
        />
      )}
    </div>
  )
}

