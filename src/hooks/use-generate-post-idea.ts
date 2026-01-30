'use client';

import { useState, useCallback } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { PostIdeaResponse } from '@/app/api/ai/generate-post-idea/route';

export interface GeneratePostIdeaParams {
  workspaceId: string;
  campaignId?: string;
  platforms?: string[];
  themeHint?: string;
  currentIdea?: string; // For regeneration - will generate something different
  targetAudience?: string | string[];
  goal?: string;
  // Available options for AI to choose from (from workspace settings)
  availableGoals?: string[];
  availableAudiences?: string[];
  availableVoices?: string[];
  // Locale for content generation language
  locale?: string;
}

export interface UseGeneratePostIdeaReturn {
  generateIdea: (params: GeneratePostIdeaParams) => Promise<PostIdeaResponse | null>;
  isGenerating: boolean;
  error: string | null;
  lastIdea: {
    postFocus: string;
    topics: string[];
    suggestedGoal?: string;
    suggestedAudience?: string;
    suggestedVoice?: string;
  } | null;
  clearError: () => void;
  clearIdea: () => void;
}

export function useGeneratePostIdea(): UseGeneratePostIdeaReturn {
  const { user } = useAuth();
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastIdea, setLastIdea] = useState<{
    postFocus: string;
    topics: string[];
    suggestedGoal?: string;
    suggestedAudience?: string;
    suggestedVoice?: string;
  } | null>(null);

  const generateIdea = useCallback(async (params: GeneratePostIdeaParams): Promise<PostIdeaResponse | null> => {
    if (!user) {
      setError('You must be logged in to generate ideas');
      return null;
    }

    setIsGenerating(true);
    setError(null);

    try {
      const token = await user.getIdToken();

      const response = await fetch('/api/ai/generate-post-idea', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
          ...(params.locale && { 'x-locale': params.locale }),
        },
        body: JSON.stringify(params),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to generate post idea');
      }

      if (data.success) {
        setLastIdea({
          postFocus: data.postFocus,
          topics: data.topics,
          suggestedGoal: data.suggestedGoal,
          suggestedAudience: data.suggestedAudience,
          suggestedVoice: data.suggestedVoice,
        });
        return data as PostIdeaResponse;
      }

      throw new Error('Failed to generate post idea');
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'An unexpected error occurred';
      setError(errorMessage);
      return null;
    } finally {
      setIsGenerating(false);
    }
  }, [user]);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const clearIdea = useCallback(() => {
    setLastIdea(null);
  }, []);

  return {
    generateIdea,
    isGenerating,
    error,
    lastIdea,
    clearError,
    clearIdea,
  };
}
