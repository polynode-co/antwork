'use client'

import React, { useState, useEffect, useCallback, startTransition } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import {
  ArrowLeft,
  Calendar,
  Sparkles,
  CheckCheck,
  Twitter,
  Linkedin,
  Facebook,
  AtSign,
  Clock,
  Target,
  FileText,
  MessageSquare,
  Users,
  CheckCircle2,
  XCircle,
  Check,
  X,
  RotateCcw,
  Image as ImageIcon,
  Loader2,
  Layers,
  Info,
  Hash,
  Smile
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { CampaignGenerationOverlay } from '@/components/ui/campaign-generation-overlay'
import { ScheduledPost, Campaign } from '@/types/database'
import { DatabaseService } from '@/services/database-service'
import { useCampaignPlanStatus } from '@/hooks/use-campaign-plan-status'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { ConnectedSocialAccount } from '@/components/socials/connected-social-account'
import { Textarea } from '@/components/ui/textarea'
import { FixedActionButton } from '@/components/ui/fixed-action-button'
import { useCampaignSidebar } from '@/components/workspace/campaign-sidebar-provider'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { BulkActionConfirmationDialog } from '@/components/ui/bulk-action-confirmation-dialog'
import { isMediaRequired, getRequiredMediaTypes } from '@/lib/platforms/common/media-specs'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Calendar as CalendarComponent } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslations, useLocale } from 'next-intl'
import { useAICreditToast } from '@/hooks/use-ai-credit-toast'
import { ChatbotInput } from '@/components/ui/chatbot-input'
import { ErrorSuppression } from '@/components/common/error-suppression'
import { FullCalendar, FullCalendarTranslations } from '@/components/calendar/full-calendar'
import { PostDetailsModal } from '@/components/posts/dialogs/post-details-modal'
import { useGeneratePostIdea } from '@/hooks/use-generate-post-idea'

// Wrapper component to manage ChatbotInput state locally and avoid parent re-renders
const DebouncedChatbotInput = React.memo(({ 
  value: initialValue, 
  onChange, 
  placeholder, 
  disabled, 
  className 
}: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  disabled?: boolean
  className?: string
}) => {
  const [localValue, setLocalValue] = React.useState(initialValue)
  
  // Sync with prop changes (when plan loads/updates)
  React.useEffect(() => {
    setLocalValue(initialValue)
  }, [initialValue])
  
  return (
    <ChatbotInput
      value={localValue}
      onChange={(value) => {
        setLocalValue(value) // Update local state immediately
        onChange(value) // Call debounced parent onChange
      }}
      placeholder={placeholder}
      disabled={disabled}
      className={className}
    />
  )
})
DebouncedChatbotInput.displayName = 'DebouncedChatbotInput'

interface PlannedPost {
  scheduledFor: string
  suggestedTime: string
  postStructure: string // Single selection
  format: string // Single selection
  theme: string // Single selection
  platforms: string[]
  length: string
  targetAudience: string[]
  primaryPurpose?: string // Legacy field - kept for backward compatibility
  toneOfVoice?: string // Legacy field - kept for backward compatibility
  goal?: string // New field: replaces primaryPurpose
  voice?: string // New field: replaces toneOfVoice
  postFocus?: string // New field: free text (1-2 sentences)
  includeHashtags?: boolean
  additionalInstructions?: string // User-provided additional instructions for AI
  includeImage?: boolean // Whether to create an associated image for this post
  imageInstructions?: string // Additional instructions for image generation
  optimizePerPlatform?: boolean // Whether to generate platform-specific content
}

interface CampaignPlan {
  description: string
  posts: PlannedPost[]
  estimatedPosts: number
}

const PLATFORM_OPTIONS = [
  { value: 'x', label: 'X (Twitter)', icon: Twitter },
  { value: 'linkedin', label: 'LinkedIn', icon: Linkedin },
  { value: 'facebook', label: 'Facebook', icon: Facebook },
  { value: 'threads', label: 'Threads', icon: AtSign },
]

// Removed unused constants: POST_STRUCTURE_OPTIONS, CONTENT_THEME_OPTIONS

// Legacy options - kept for backward compatibility
const CONTENT_PURPOSE_OPTIONS = [
  'Educate', 'Inspire', 'Entertain', 'Sell', 'Build community', 'Build brand awareness',
  'Generate leads', 'Showcase products',
]

// Removed unused constant: TONE_OPTIONS

// Options are now loaded dynamically from campaign settings

export default function CampaignPlanPage() {
  const params = useParams()
  const locale = useLocale()
  const router = useRouter()
  const workspaceId = params.workspaceId as string
  const campaignId = params.campaignId as string
  const t = useTranslations('campaigns.plan')
  const tSidebar = useTranslations('campaigns.plan.sidebar')
  const tSummary = useTranslations('campaigns.plan.summary')
  const tDescription = useTranslations('campaigns.plan.description')
  const tToasts = useTranslations('campaigns.plan.toasts')
  const tActions = useTranslations('campaigns.plan.actions')
  const tPostLabels = useTranslations('campaigns.plan.postPreview.labels')
  const tPostPlaceholders = useTranslations('campaigns.plan.postPreview.placeholders')
  const tPostTooltips = useTranslations('campaigns.plan.postPreview.tooltips')
  const tPostToasts = useTranslations('campaigns.plan.postPreview.toasts')
  const tLoaders = useTranslations('loaders')
  const tCalendarPage = useTranslations('calendarPage')
  
  const { campaigns, scheduledPosts, loading: workspaceLoading } = useWorkspace()
  const { user } = useAuth()
  const { showCreditErrorToast } = useAICreditToast()

  // Check for plan generation status (for background plan generation)
  const { isPlanGenerating, hasPlanFailed, planGenerationError } = useCampaignPlanStatus(campaignId)
  
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [plan, setPlan] = useState<CampaignPlan | null>(null)
  const [campaign, setCampaign] = useState<Campaign | null>(null)
  const [generatingPlan, setGeneratingPlan] = useState(false)
  const [planApproved, setPlanApproved] = useState(false)
  const hasLoadedPlan = React.useRef(false)
  const [postDecisions, setPostDecisions] = useState<Map<number, 'accept' | 'discard'>>(new Map())
  const [savedPostDecisions, setSavedPostDecisions] = useState<Map<number, 'accept' | 'discard'>>(new Map())
  const [savedDescription, setSavedDescription] = useState<string>('')
  const [showUnsavedChangesDialog, setShowUnsavedChangesDialog] = useState(false)
  const [pendingNavigation, setPendingNavigation] = useState<string | null>(null)
  const [selectedPostIndex, setSelectedPostIndex] = React.useState<number | null>(null)
  const [currentView, setCurrentView] = React.useState<'summary' | 'calendar' | 'post'>('summary')
  const [selectedPostForPreview, setSelectedPostForPreview] = React.useState<ScheduledPost | null>(null)
  const [generatingPostIndex, setGeneratingPostIndex] = React.useState<number | null>(null)
  const [optimizePerPlatform, setOptimizePerPlatform] = React.useState(false)
  const [includeHashtags, setIncludeHashtags] = React.useState<'always' | 'sometimes' | 'never'>('sometimes')
  const [includeEmojis, setIncludeEmojis] = React.useState<'always' | 'sometimes' | 'never'>('sometimes')

  // Hook for generating post ideas with AI
  const { generateIdea } = useGeneratePostIdea()

  // Use refs instead of state for debounced text fields to avoid re-renders on every keystroke
  const textareaRefs = React.useRef<Map<string, HTMLTextAreaElement | null>>(new Map())
  const chatbotInputRefs = React.useRef<Map<number, { getValue: () => string, setValue: (val: string) => void } | null>>(new Map())
  
  // Debounce timers for text fields (using string keys: "index-field")
  const textFieldDebounceTimers = React.useRef<Map<string, NodeJS.Timeout>>(new Map())
  const [, setIsAutoSaving] = React.useState(false)
  const [, setIsSaved] = React.useState(false)
  const [bulkActionDialog, setBulkActionDialog] = React.useState<{ open: boolean; action: 'approve' | 'discard' | 'clear'; count: number }>({ open: false, action: 'approve', count: 0 })
  const autosaveTimeoutRef = React.useRef<NodeJS.Timeout | null>(null)
  const lastSavedStateRef = React.useRef<string>('')
  
  // Refs for scrolling to sections
  const scrollContainerRef = React.useRef<HTMLDivElement>(null)
  const summaryRef = React.useRef<HTMLDivElement>(null)
  const calendarRef = React.useRef<HTMLDivElement>(null)
  const postsRef = React.useRef<HTMLDivElement>(null)
  const postRefs = React.useRef<(HTMLDivElement | null)[]>([])
  
  // Get campaign sidebar context
  const { setSidebarProps } = useCampaignSidebar()
  
  // Get connected social accounts
  const { socialAccounts: allSocialAccounts } = useSocialAccounts()
  
  // Filter social accounts to only show those selected during campaign creation
  const socialAccounts = React.useMemo(() => {
    if (!campaign?.settings?.platforms || !allSocialAccounts.length) {
      return allSocialAccounts
    }
    const campaignPlatforms = campaign.settings.platforms as string[]
    return allSocialAccounts.filter(account => campaignPlatforms.includes(account.platform))
  }, [campaign?.settings?.platforms, allSocialAccounts])

  // Merge custom purpose values from campaign settings with default options (legacy)
  const availablePurposes = React.useMemo(() => {
    const customPurpose = campaign?.settings?.contentPurpose
      ? Array.isArray(campaign.settings.contentPurpose)
        ? campaign.settings.contentPurpose
        : [campaign.settings.contentPurpose]
      : []
    return Array.from(new Set([...CONTENT_PURPOSE_OPTIONS, ...customPurpose]))
  }, [campaign?.settings?.contentPurpose])

  // Available goals from campaign settings (step 1)
  const availableGoals = React.useMemo(() => {
    if (Array.isArray(campaign?.settings?.contentPurpose) && campaign.settings.contentPurpose.length > 0) {
      return campaign.settings.contentPurpose.filter((g): g is string => typeof g === 'string' && g.trim() !== '')
    }
    return []
  }, [campaign?.settings?.contentPurpose])

  // Available voices from campaign settings (step 2)
  const availableVoices = React.useMemo(() => {
    if (Array.isArray(campaign?.settings?.toneOfVoice) && campaign.settings.toneOfVoice.length > 0) {
      return campaign.settings.toneOfVoice.filter((v): v is string => typeof v === 'string' && v.trim() !== '')
    }
    return []
  }, [campaign?.settings?.toneOfVoice])

  // Available audiences from campaign settings (step 2)
  const availableAudiences = React.useMemo(() => {
    if (Array.isArray(campaign?.settings?.targetAudience) && campaign.settings.targetAudience.length > 0) {
      return campaign.settings.targetAudience.filter((a): a is string => typeof a === 'string' && a.trim() !== '')
    }
    return []
  }, [campaign?.settings?.targetAudience])

  // Create planned posts as ScheduledPost format for FullCalendar
  // Show all posts that haven't been discarded (pending and accepted)
  const plannedPostsForCalendar = React.useMemo(() => {
    if (!plan?.posts) return []
    return plan.posts
      .map((pp, index) => ({ pp, originalIndex: index }))
      .filter(({ originalIndex }) => postDecisions.get(originalIndex) !== 'discard')
      .map(({ pp, originalIndex }) => ({
        id: `planned-${originalIndex}`,
        scheduledFor: new Date(pp.scheduledFor),
        platforms: pp.platforms as ScheduledPost['platforms'],
        campaignId,
        workspaceId,
        content: { text: pp.postFocus || '' },
        status: 'draft' as const,
      })) as ScheduledPost[]
  }, [plan?.posts, postDecisions, campaignId, workspaceId])

  // Reset hasLoadedPlan when campaignId changes
  useEffect(() => {
    hasLoadedPlan.current = false
  }, [campaignId])

  // Find campaign
  useEffect(() => {
    // Keep loading if workspace is still loading
    if (workspaceLoading) {
      setLoading(true)
      return
    }

    const foundCampaign = campaigns.find(c => c.id === campaignId)
    if (foundCampaign) {
      setCampaign(foundCampaign)
      setOptimizePerPlatform(foundCampaign.settings?.optimizeByPlatform === true)
      const hashtagsSetting = foundCampaign.settings?.includeHashtags
      if (hashtagsSetting === 'always' || hashtagsSetting === 'sometimes' || hashtagsSetting === 'never') {
        setIncludeHashtags(hashtagsSetting)
      }
      const emojisSetting = foundCampaign.settings?.includeEmojis
      if (emojisSetting === 'always' || emojisSetting === 'sometimes' || emojisSetting === 'never') {
        setIncludeEmojis(emojisSetting)
      }
    } else if (campaigns.length > 0) {
      // Only redirect if we've loaded campaigns and didn't find it
      // Don't check unsaved changes for this redirect as it's automatic
      router.push(`/workspace/${workspaceId}/campaigns`)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId, workspaceId, campaigns, workspaceLoading])

  // Load or generate plan
  useEffect(() => {
    // Prevent re-fetching if we've already loaded the plan for this campaign
    if (hasLoadedPlan.current) {
      setLoading(false)
      return
    }

    // Keep loading if workspace is still loading
    if (workspaceLoading) {
      setLoading(true)
      return
    }

    // Wait for campaign to be found
    if (!campaign || !user) {
      setLoading(true)
      return
    }

    // Mark as loading to prevent concurrent calls
    hasLoadedPlan.current = true

    const loadPlan = async () => {
      try {
        setLoading(true)

        // Get auth token for API call
        const token = await user?.getIdToken()
        if (!token) {
          console.error('Error loading plan: No auth token available')
          setLoading(false)
          return
        }

        // Try to load existing plan
        const response = await fetch(`/api/ai/campaigns/${campaignId}/plan`, {
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        })
        if (response.status === 403) {
          // Plan has been approved - show read-only summary
          const data = await response.json()
          setPlanApproved(true)
          // Load plan data for read-only display
          if (data.plan) {
            // Ensure posts is always an array for approved plans too
            const approvedPlan = {
              ...data.plan,
              posts: Array.isArray(data.plan.posts) ? data.plan.posts : [],
            }
            console.log('[Plan Page] Loaded approved plan with', approvedPlan.posts.length, 'posts')
            setPlan(approvedPlan)
            // Load saved postDecisions if they exist
            if (data.postDecisions) {
              const decisionsMap = new Map<number, 'accept' | 'discard'>()
              Object.entries(data.postDecisions).forEach(([indexStr, decision]) => {
                const index = parseInt(indexStr, 10)
                if (!isNaN(index) && (decision === 'accept' || decision === 'discard')) {
                  decisionsMap.set(index, decision as 'accept' | 'discard')
                }
              })
              setPostDecisions(decisionsMap)
              setSavedPostDecisions(decisionsMap)
            }
          }
          setLoading(false)
          return
        }
        if (response.ok) {
          const data = await response.json()
          if (data.plan) {
            // Normalize plan data: convert arrays to single values for single-selection fields
            // Ensure posts is always an array
            const rawPosts = Array.isArray(data.plan.posts) ? data.plan.posts : []
            console.log('[Plan Page] Loaded plan with', rawPosts.length, 'posts')

            const normalizedPlan = {
              ...data.plan,
              // Handle backward compatibility: use description if available, fallback to strategy
              description: data.plan.description || data.plan.strategy || '',
              posts: rawPosts.map((post: {
                scheduledFor: string;
                suggestedTime?: string;
                postStructure?: string | string[];
                theme?: string | string[];
                primaryPurpose?: string | string[];
                toneOfVoice?: string | string[];
                platforms?: string[];
                format?: string[];
                length?: string;
                targetAudience?: string | string[];
                includeHashtags?: boolean;
                additionalInstructions?: string;
                postFocus?: string;
                includeImage?: boolean;
                imageInstructions?: string;
                optimizePerPlatform?: boolean;
              }) => ({
                ...post,
                postStructure: Array.isArray(post.postStructure) ? post.postStructure[0] || '' : post.postStructure || '',
                theme: Array.isArray(post.theme) ? post.theme[0] || '' : post.theme || '',
                primaryPurpose: (() => {
                  const purpose = Array.isArray(post.primaryPurpose) ? post.primaryPurpose[0] : post.primaryPurpose
                  // Ensure purpose is always set - use first available purpose option as fallback
                  if (!purpose || (typeof purpose === 'string' && purpose.trim() === '')) {
                    return availablePurposes.length > 0 ? availablePurposes[0] : 'Educate'
                  }
                  return purpose
                })(),
                toneOfVoice: Array.isArray(post.toneOfVoice) ? post.toneOfVoice[0] || '' : post.toneOfVoice || '',
                format: Array.isArray(post.format) ? post.format[0] || '' : post.format || '',
                includeHashtags: typeof post.includeHashtags === 'boolean' ? post.includeHashtags : undefined,
                additionalInstructions: post.additionalInstructions || '',
                postFocus: post.postFocus || undefined,
                includeImage: post.includeImage === true,
                imageInstructions: post.imageInstructions || '',
                optimizePerPlatform: post.optimizePerPlatform === true,
              }))
            }
            setPlan(normalizedPlan)
            // Load saved postDecisions if they exist
            // Only include decisions for posts that actually exist (filter out stale indices)
            // Also validate that decision values are valid ('accept' or 'discard')
            const decisionsMap = new Map<number, 'accept' | 'discard'>()
            if (data.postDecisions && normalizedPlan.posts && normalizedPlan.posts.length > 0) {
              // Ensure postDecisions is an object
              const postDecisionsObj = typeof data.postDecisions === 'object' && data.postDecisions !== null
                ? data.postDecisions
                : {}
              
              Object.entries(postDecisionsObj).forEach(([indexStr, decision]) => {
                // Skip if decision is null, undefined, or empty
                if (!decision || typeof decision !== 'string') {
                  return
                }
                
                const index = parseInt(indexStr, 10)
                // Only add decision if:
                // 1. The index is a valid number
                // 2. The post at this index still exists
                // 3. The decision value is valid ('accept' or 'discard')
                if (
                  !isNaN(index) &&
                  Number.isInteger(index) &&
                  index >= 0 && 
                  index < normalizedPlan.posts.length &&
                  (decision === 'accept' || decision === 'discard')
                ) {
                  decisionsMap.set(index, decision as 'accept' | 'discard')
                }
              })
            }
            // Always set both to ensure stale entries are cleared
            // This ensures posts without decisions remain pending (not marked as discarded)
            setPostDecisions(decisionsMap)
            setSavedPostDecisions(decisionsMap)
            setSavedDescription(normalizedPlan.description)
            setLoading(false)
            return
          }
        } else {
          // If response is not ok, log it but continue to try generating
          let errorData: Record<string, unknown> = {}
          try {
            const text = await response.text()
            errorData = text ? JSON.parse(text) : {}
          } catch {
            // If JSON parsing fails, preserve the error text for debugging
            const text = await response.text().catch(() => 'Unknown error')
            errorData = { error: text, raw: true }
          }
          console.warn('Failed to load plan:', errorData)
        }

        // If no plan exists, generate one
        if (campaign.postFrequency) {
          // Get platforms from campaign settings or default
          const platforms = (campaign.settings?.platforms as string[] | undefined) || ['x', 'linkedin']
          
          setGeneratingPlan(true)
          setLoading(true)
          
          try {
            const generateResponse = await fetch(`/api/ai/campaigns/${campaignId}/plan`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`,
              },
              body: JSON.stringify({
                userId: user.uid,
                workspaceId,
                platforms,
                userLocale: locale, // Pass user's application language for plan content
              }),
            })

            if (generateResponse.ok) {
              const generateData = await generateResponse.json()
              // Normalize plan data: convert arrays to single values for single-selection fields
              const normalizedPlan = {
                ...generateData.plan,
                // Handle backward compatibility: use description if available, fallback to strategy
                description: generateData.plan.description || generateData.plan.strategy || '',
                posts: generateData.plan.posts.map((post: {
                  scheduledFor: string;
                  suggestedTime?: string;
                  postStructure?: string | string[];
                  theme?: string | string[];
                  primaryPurpose?: string | string[];
                  toneOfVoice?: string | string[];
                  platforms?: string[];
                  format?: string[];
                  length?: string;
                  targetAudience?: string | string[];
                  includeHashtags?: boolean;
                  additionalInstructions?: string;
                  includeImage?: boolean;
                  imageInstructions?: string;
                  optimizePerPlatform?: boolean;
                }) => ({
                  ...post,
                  postStructure: Array.isArray(post.postStructure) ? post.postStructure[0] || '' : post.postStructure || '',
                  theme: Array.isArray(post.theme) ? post.theme[0] || '' : post.theme || '',
                  primaryPurpose: (() => {
                    const purpose = Array.isArray(post.primaryPurpose) ? post.primaryPurpose[0] : post.primaryPurpose
                    // Ensure purpose is always set - use first available purpose option as fallback
                    if (!purpose || (typeof purpose === 'string' && purpose.trim() === '')) {
                      return availablePurposes.length > 0 ? availablePurposes[0] : 'Educate'
                    }
                    return purpose
                  })(),
                  toneOfVoice: Array.isArray(post.toneOfVoice) ? post.toneOfVoice[0] || '' : post.toneOfVoice || '',
                  format: Array.isArray(post.format) ? post.format[0] || '' : post.format || '',
                  includeHashtags: typeof post.includeHashtags === 'boolean' ? post.includeHashtags : undefined,
                  additionalInstructions: post.additionalInstructions || '',
                  includeImage: post.includeImage === true,
                  imageInstructions: post.imageInstructions || '',
                  optimizePerPlatform: post.optimizePerPlatform === true,
                }))
              }
              setPlan(normalizedPlan)
              setSavedDescription(normalizedPlan.description)
              toast.success(tToasts('planGenerated'))
            } else {
              const errorData = await generateResponse.json().catch(() => ({}))
              const errorMessage = errorData.error || errorData.message || 'Failed to generate plan'
              throw new Error(errorMessage)
            }
          } catch (planError) {
            console.error('Error generating plan:', planError)
            const errorMessage = planError instanceof Error ? planError.message : 'Failed to generate campaign plan'
            // Check if it's a credits error - show persistent toast with Pay as you go action
            const isCreditsError = errorMessage.toLowerCase().includes('credit')
            if (isCreditsError) {
              const isTrialing = errorMessage.toLowerCase().includes('trial')
              showCreditErrorToast({ isTrialing })
            } else {
              toast.error(errorMessage)
            }
            // Reset flag on error so user can retry
            hasLoadedPlan.current = false
            throw planError // Re-throw to be caught by outer catch
          } finally {
            setGeneratingPlan(false)
            setLoading(false)
          }
          
          return
        } else {
          // Campaign doesn't have postFrequency - can't generate plan
          console.warn('Campaign does not have postFrequency, cannot generate plan')
          setLoading(false)
        }
      } catch (error) {
        console.error('Error loading plan:', error)
        const errorMessage = error instanceof Error ? error.message : tToasts('loadError')
        // Check if it's a credits error - show persistent toast with Pay as you go action
        const isCreditsError = errorMessage.toLowerCase().includes('credit')
        if (isCreditsError) {
          const isTrialing = errorMessage.toLowerCase().includes('trial')
          showCreditErrorToast({ isTrialing })
        } else {
          toast.error(errorMessage)
        }
        setLoading(false)
        // Reset flag on error so user can retry
        hasLoadedPlan.current = false
      }
    }

    loadPlan()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId, user?.uid, workspaceId, campaign, workspaceLoading])


  // Check if there are unsaved changes
  const hasUnsavedChanges = React.useMemo(() => {
    // Plan is read-only when approved - no unsaved changes possible
    if (planApproved) return false
    if (!plan) return false

    // Check if description changed
    if (plan.description !== savedDescription) return true

    // Check if postDecisions changed
    if (postDecisions.size !== savedPostDecisions.size) return true

    for (const [index, decision] of Array.from(postDecisions.entries())) {
      if (savedPostDecisions.get(index) !== decision) return true
    }

    return false
  }, [plan, postDecisions, savedPostDecisions, savedDescription, planApproved])

  // Autosave function with debouncing
  const autoSave = React.useCallback(async () => {
    if (!plan || !user) return

    // Get auth token for API call
    const token = await user.getIdToken()
    if (!token) return

    // Filter postDecisions to only include decisions for posts that actually exist
    // Also validate decision values are valid
    const validDecisions = new Map<number, 'accept' | 'discard'>()
    postDecisions.forEach((decision, index) => {
      // Only include if:
      // 1. Index is valid and within bounds
      // 2. Decision value is valid ('accept' or 'discard')
      if (
        Number.isInteger(index) &&
        index >= 0 && 
        index < plan.posts.length &&
        (decision === 'accept' || decision === 'discard')
      ) {
        validDecisions.set(index, decision)
      }
    })

    // Create a state snapshot for comparison
    const currentState = JSON.stringify({
      description: plan.description,
      posts: plan.posts,
      postDecisions: Array.from(validDecisions.entries()).sort((a, b) => a[0] - b[0])
    })

    // Skip if nothing changed
    if (currentState === lastSavedStateRef.current) {
      return
    }

    setIsAutoSaving(true)
    try {
      // Convert validDecisions Map to object for storage
      const postDecisionsObj: Record<string, 'accept' | 'discard'> = {}
      validDecisions.forEach((decision, index) => {
        postDecisionsObj[index.toString()] = decision
      })
      
      // Apply campaign-level optimizePerPlatform to all posts before autosaving
      const planToAutoSave = {
        ...plan,
        posts: plan.posts.map(post => ({
          ...post,
          optimizePerPlatform,
        })),
      }

      const response = await fetch(`/api/ai/campaigns/${campaignId}/plan`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          plan: planToAutoSave,
          postDecisions: postDecisionsObj,
        }),
      })

      if (!response.ok) {
        // If plan is already approved (403), skip saving since it can't be modified
        if (response.status === 403) {
          let errorData: Record<string, unknown> = {}
          try {
            const text = await response.text()
            errorData = text ? JSON.parse(text) : {}
          } catch {
            // If JSON parsing fails, check if it's a retryable auth error
            const text = await response.text().catch(() => '')
            // Preserve error information for retryable error detection
            errorData = { error: text, raw: true }
            // Check for retryable auth errors even if JSON parsing failed
            if (text.includes('AUTH_ERROR') || text.includes('retryable')) {
              errorData.code = 'AUTH_ERROR'
              errorData.retryable = true
            }
          }
          if (typeof errorData.error === 'string' && errorData.error.includes('already been approved')) {
            console.log('Plan already approved, skipping autosave')
            setIsAutoSaving(false)
            return
          }
          // Check for retryable auth errors
          if (errorData.code === 'AUTH_ERROR' && errorData.retryable) {
            // Handle retryable error (could show retry UI here)
            console.warn('Retryable auth error detected:', errorData)
          }
        }
        // Don't show error toast for autosave, just log it
        console.error('Autosave failed')
        setIsSaved(false)
        setIsAutoSaving(false)
        return
      }

      // Update saved state after successful save
      setSavedPostDecisions(validDecisions)
      setSavedDescription(plan.description)
      // Update postDecisions to remove any stale entries
      setPostDecisions(validDecisions)
      lastSavedStateRef.current = currentState
      setIsSaved(true)
    } catch (error) {
      console.error('Error autosaving plan:', error)
      setIsSaved(false)
    } finally {
      setIsAutoSaving(false)
    }
  }, [plan, postDecisions, campaignId, user, optimizePerPlatform])

  // Autosave effect with debouncing
  React.useEffect(() => {
    if (!plan) {
      lastSavedStateRef.current = ''
      setIsSaved(false)
      return
    }

    // Clear saved state when content changes (user is editing)
    setIsSaved(false)

    // Clear existing timeout
    if (autosaveTimeoutRef.current) {
      clearTimeout(autosaveTimeoutRef.current)
    }

    // Set new timeout for autosave (1 second debounce)
    autosaveTimeoutRef.current = setTimeout(() => {
      autoSave()
    }, 1000)

    // Cleanup
    return () => {
      if (autosaveTimeoutRef.current) {
        clearTimeout(autosaveTimeoutRef.current)
      }
    }
  }, [plan, postDecisions, autoSave])

  // Initialize lastSavedStateRef when plan is first loaded
  React.useEffect(() => {
    if (plan && lastSavedStateRef.current === '') {
      const initialState = JSON.stringify({
        description: plan.description,
        posts: plan.posts,
        postDecisions: Array.from(postDecisions.entries()).sort((a, b) => a[0] - b[0])
      })
      lastSavedStateRef.current = initialState
      setIsSaved(true)
    }
  }, [plan, postDecisions])

  // Navigation handler that checks for unsaved changes
  const handleNavigation = useCallback((url: string) => {
    if (hasUnsavedChanges) {
      setPendingNavigation(url)
      setShowUnsavedChangesDialog(true)
    } else {
      router.push(url)
    }
  }, [hasUnsavedChanges, router])

  const handleSaveAndNavigate = async () => {
    try {
      await savePlan()
      setShowUnsavedChangesDialog(false)
      if (pendingNavigation) {
        router.push(pendingNavigation)
        setPendingNavigation(null)
      }
    } catch {
      // Error already handled in savePlan
    }
  }

  const handleDiscardAndNavigate = () => {
    setShowUnsavedChangesDialog(false)
    if (pendingNavigation) {
      router.push(pendingNavigation)
      setPendingNavigation(null)
    }
  }

  // Handle browser navigation warning
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges) {
        e.preventDefault()
        e.returnValue = 'You have unsaved changes. Are you sure you want to leave?'
        return e.returnValue
      }
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload)
    }
  }, [hasUnsavedChanges])

  const flushDebouncedUpdates = (index: number) => {
    const debounceFields = ['postFocus', 'additionalInstructions', 'imageInstructions'] as const
    const updates: Partial<PlannedPost> = {}
    let hasPendingUpdates = false

    for (const field of debounceFields) {
      const timerKey = `${index}-${field}`
      // Clear any pending debounce timer
      const existingTimer = textFieldDebounceTimers.current.get(timerKey)
      if (existingTimer) {
        clearTimeout(existingTimer)
        textFieldDebounceTimers.current.delete(timerKey)
      }
      // Read the current value directly from the DOM element
      const textareaEl = textareaRefs.current.get(timerKey)
      if (textareaEl) {
        const currentValue = textareaEl.value
        const planValue = plan?.posts[index]?.[field as keyof PlannedPost] as string | undefined
        if (currentValue !== (planValue || '')) {
          ;(updates as Record<string, string>)[field] = currentValue
          hasPendingUpdates = true
        }
      }
    }

    if (hasPendingUpdates && plan) {
      const updatedPosts = [...plan.posts]
      updatedPosts[index] = { ...updatedPosts[index], ...updates }
      setPlan({ ...plan, posts: updatedPosts })
      return updatedPosts[index]
    }

    return plan?.posts[index]
  }

  const handleAcceptPost = (index: number) => {
    const flushedPost = flushDebouncedUpdates(index)
    if (flushedPost && !isPostValid(flushedPost)) {
      toast.error('Please fill in all required fields (Post Focus, Goal, Audience, Voice, Platforms, Date, Time)')
      return
    }

    const newDecisions = new Map(postDecisions)
    newDecisions.set(index, 'accept')
    setPostDecisions(newDecisions)
  }

  const handleDiscardPost = async (index: number) => {
    if (!plan || !user) return

    // Get auth token for API call
    const token = await user.getIdToken()
    if (!token) return

    // Mark the post as discarded instead of removing it
    const newDecisions = new Map(postDecisions)
    newDecisions.set(index, 'discard')
    setPostDecisions(newDecisions)
    
    // Clear selected post if it was the discarded one
    if (selectedPostIndex === index) {
      setSelectedPostIndex(null)
      setCurrentView('summary')
    }
    
    // Save immediately to persist the change
    try {
      // Convert newDecisions Map to object for storage
      const postDecisionsObj: Record<string, 'accept' | 'discard'> = {}
      newDecisions.forEach((decision, idx) => {
        postDecisionsObj[idx.toString()] = decision
      })

      // Apply campaign-level optimizePerPlatform to all posts
      const planToSave = {
        ...plan,
        posts: plan.posts.map(post => ({
          ...post,
          optimizePerPlatform,
        })),
      }

      const response = await fetch(`/api/ai/campaigns/${campaignId}/plan`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          plan: planToSave,
          postDecisions: postDecisionsObj,
        }),
      })

      if (!response.ok) {
        // If plan is already approved (403), skip saving since it can't be modified
        if (response.status === 403) {
          const errorData = await response.json().catch(() => ({}))
          if (errorData.error?.includes('already been approved')) {
            toast.info(tToasts('planAlreadyApproved'))
            return
          }
        }
        throw new Error('Failed to save plan')
      }

      // Update saved state after successful save
      setSavedPostDecisions(newDecisions)
      setSavedDescription(plan.description)
      lastSavedStateRef.current = JSON.stringify({
        description: plan.description,
        posts: plan.posts,
        postDecisions: Array.from(newDecisions.entries()).sort((a, b) => a[0] - b[0])
      })
      setIsSaved(true)
    } catch (error) {
      console.error('Error saving plan after discard:', error)
      toast.error(tToasts('saveError'))
      // Revert the changes if save failed
      setPostDecisions(postDecisions)
    }
  }

  const handleClearDecision = (index: number) => {
    const newDecisions = new Map(postDecisions)
    newDecisions.delete(index)
    setPostDecisions(newDecisions)
  }

  // Bulk operations
  const handleApproveAll = useCallback(() => {
    if (!plan) return
    
    const pendingPosts = plan.posts
      .map((_, index) => index)
      .filter(index => !postDecisions.has(index))
    
    if (pendingPosts.length === 0) {
      toast.info(tToasts('noPendingToApprove'))
      return
    }
    
    setBulkActionDialog({ open: true, action: 'approve', count: pendingPosts.length })
  }, [plan, postDecisions, tToasts])

  const confirmApproveAll = () => {
    if (!plan) return

    const pendingPosts = plan.posts
      .map((_, index) => index)
      .filter(index => !postDecisions.has(index))

    // Flush debounced updates and only accept valid posts
    const validPosts: number[] = []
    const invalidPosts: number[] = []
    pendingPosts.forEach(index => {
      const flushedPost = flushDebouncedUpdates(index)
      if (flushedPost && isPostValid(flushedPost)) {
        validPosts.push(index)
      } else {
        invalidPosts.push(index)
      }
    })

    const newDecisions = new Map(postDecisions)
    validPosts.forEach(index => {
      newDecisions.set(index, 'accept')
    })
    setPostDecisions(newDecisions)

    if (invalidPosts.length > 0) {
      toast.error(`${invalidPosts.length} post${invalidPosts.length > 1 ? 's' : ''} could not be accepted: missing required fields`)
    }

    setBulkActionDialog({ open: false, action: 'approve', count: 0 })
    
    // Check validation using the updated decisions immediately (don't wait for state update)
    const validationError = getPlanValidationError(newDecisions)
    if (validationError) {
      // Use setTimeout to show error after success toast
      setTimeout(() => {
        toast.error(validationError, { duration: 5000 })
      }, 500)
    }
  }

  const handleDiscardAll = useCallback(async () => {
    if (!plan) return
    
    const pendingPosts = plan.posts
      .map((_, index) => index)
      .filter(index => !postDecisions.has(index))
    
    if (pendingPosts.length === 0) {
      toast.info(tToasts('noPendingToDiscard'))
      return
    }
    
    setBulkActionDialog({ open: true, action: 'discard', count: pendingPosts.length })
  }, [plan, postDecisions, tToasts])

  const confirmDiscardAll = async () => {
    if (!plan) return
    
    const pendingPosts = plan.posts
      .map((_, index) => index)
      .filter(index => !postDecisions.has(index))

    // Mark all pending posts as discarded (don't delete them)
    const newDecisions = new Map(postDecisions)
    pendingPosts.forEach(index => {
      newDecisions.set(index, 'discard')
    })
    setPostDecisions(newDecisions)
    
    // Clear selected post if it was discarded
    if (selectedPostIndex !== null && pendingPosts.includes(selectedPostIndex)) {
      setSelectedPostIndex(null)
    }
    
    setBulkActionDialog({ open: false, action: 'discard', count: 0 })
    
    // Redirect to summary view
    setCurrentView('summary')
  }

  const handleClearAll = useCallback(() => {
    if (!plan) return
    
    const postsWithDecisions = plan.posts
      .map((_, index) => index)
      .filter(index => postDecisions.has(index))
    
    if (postsWithDecisions.length === 0) {
      toast.info(tToasts('noPostsToClear'))
      return
    }
    
    setBulkActionDialog({ open: true, action: 'clear', count: postsWithDecisions.length })
  }, [plan, postDecisions, tToasts])

  const confirmClearAll = () => {
    if (!plan) return

    // Clear all decisions
    const newDecisions = new Map<number, 'accept' | 'discard'>()
    setPostDecisions(newDecisions)
    
    setBulkActionDialog({ open: false, action: 'clear', count: 0 })
  }

  // Memoize postDecisions key (must be defined before useMemo hooks that depend on it)
  const postDecisionsKey = React.useMemo(() => {
    const entries = Array.from(postDecisions.entries()).sort((a, b) => a[0] - b[0])
    return entries.map(([idx, decision]) => `${idx}:${decision}`).join('|')
  }, [postDecisions])

  // Calculate pending posts count (memoized to prevent infinite loops)
  const pendingPostsCount = React.useMemo(() => {
    return plan 
      ? plan.posts.filter((_, index) => !postDecisions.has(index)).length
      : 0
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan?.posts?.length, postDecisionsKey])

  // Calculate posts with decisions count (for Clear All button) (memoized to prevent infinite loops)
  const postsWithDecisionsCount = React.useMemo(() => {
    return plan && postDecisions
      ? plan.posts.filter((_, index) => postDecisions.has(index)).length
      : 0
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, postDecisions, postDecisionsKey])

  const savePlan = async (showToast = true) => {
    if (!plan || !user) return

    // Get auth token for API call
    const token = await user.getIdToken()
    if (!token) return

    try {
      setSaving(true)
      
      // Filter postDecisions to only include decisions for posts that actually exist
      // Also validate decision values are valid
      const validDecisions = new Map<number, 'accept' | 'discard'>()
      postDecisions.forEach((decision, index) => {
        // Only include if:
        // 1. Index is valid and within bounds
        // 2. Decision value is valid ('accept' or 'discard')
        if (
          Number.isInteger(index) &&
          index >= 0 && 
          index < plan.posts.length &&
          (decision === 'accept' || decision === 'discard')
        ) {
          validDecisions.set(index, decision)
        }
      })
      
      // Convert validDecisions Map to object for storage
      // Only save decisions for posts that actually exist
      const postDecisionsObj: Record<string, 'accept' | 'discard'> = {}
      validDecisions.forEach((decision, index) => {
        // Double-check index is still valid before saving
        if (Number.isInteger(index) && index >= 0 && index < plan.posts.length) {
          postDecisionsObj[index.toString()] = decision
        }
      })

      // Apply campaign-level optimizePerPlatform to all posts before saving
      const planToSave = {
        ...plan,
        posts: plan.posts.map(post => ({
          ...post,
          optimizePerPlatform,
        })),
      }

      const response = await fetch(`/api/ai/campaigns/${campaignId}/plan`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          plan: planToSave,
          postDecisions: postDecisionsObj,
        }),
      })

      if (!response.ok) {
        // If plan is already approved (403), skip saving since it can't be modified
        if (response.status === 403) {
          let errorData: Record<string, unknown> = {}
          try {
            const text = await response.text()
            errorData = text ? JSON.parse(text) : {}
          } catch {
            // If JSON parsing fails, check if it's a retryable auth error
            const text = await response.text().catch(() => '')
            // Preserve error information for retryable error detection
            errorData = { error: text, raw: true }
            // Check for retryable auth errors even if JSON parsing failed
            if (text.includes('AUTH_ERROR') || text.includes('retryable')) {
              errorData.code = 'AUTH_ERROR'
              errorData.retryable = true
            }
          }
          if (typeof errorData.error === 'string' && errorData.error.includes('already been approved')) {
            console.log('Plan already approved, skipping save')
            // Update saved state anyway since plan is approved
            setSavedPostDecisions(new Map(postDecisions))
            setSavedDescription(plan.description)
            if (showToast) {
              toast.info(tToasts('planAlreadyApproved'))
            }
            return // Don't throw error, just return
          }
          // Check for retryable auth errors
          if (errorData.code === 'AUTH_ERROR' && errorData.retryable) {
            // Handle retryable error (could show retry UI here)
            console.warn('Retryable auth error detected:', errorData)
          }
        }
        const errorText = await response.text().catch(() => 'Failed to save plan')
        throw new Error(errorText || 'Failed to save plan')
      }

      // Update saved state after successful save
      // Update saved state with only valid decisions
      setSavedPostDecisions(validDecisions)
      setSavedDescription(plan.description)
      // Update postDecisions to remove any stale entries
      setPostDecisions(validDecisions)
      
      // Update lastSavedStateRef for autosave tracking
      const currentState = JSON.stringify({
        description: plan.description,
        posts: plan.posts,
        postDecisions: Array.from(validDecisions.entries()).sort((a, b) => a[0] - b[0])
      })
      lastSavedStateRef.current = currentState
      setIsSaved(true)

      if (showToast) {
        toast.success(tToasts('planSaved'))
      }
    } catch (error) {
      console.error('Error saving plan:', error)
      if (showToast) {
        toast.error(tToasts('planSaveError'))
      }
      throw error
    } finally {
      setSaving(false)
    }
  }

  const updatePost = React.useCallback((index: number, updates: Partial<PlannedPost>) => {
    if (!plan) return
    
    const updatedPosts = [...plan.posts]
    // Handle conversion from arrays to single values for backward compatibility
    const normalizedUpdates: Partial<PlannedPost> = { ...updates }
    if ('postStructure' in updates && Array.isArray(updates.postStructure)) {
      normalizedUpdates.postStructure = updates.postStructure[0] || ''
    }
    if ('theme' in updates && Array.isArray(updates.theme)) {
      normalizedUpdates.theme = updates.theme[0] || ''
    }
    if ('primaryPurpose' in updates && Array.isArray(updates.primaryPurpose)) {
      normalizedUpdates.primaryPurpose = updates.primaryPurpose[0] || ''
    }
    if ('toneOfVoice' in updates && Array.isArray(updates.toneOfVoice)) {
      normalizedUpdates.toneOfVoice = updates.toneOfVoice[0] || ''
    }
    updatedPosts[index] = { ...updatedPosts[index], ...normalizedUpdates }
    setPlan({ ...plan, posts: updatedPosts })
  }, [plan])

  // Use refs for local textarea values to avoid re-rendering all posts on every keystroke
  const localTextValuesRef = React.useRef<Map<string, string>>(new Map())

  // Debounced update for text fields (postFocus, additionalInstructions, imageInstructions) to prevent excessive autosaves
  // Use local state for immediate UI updates, debounce plan state updates
  const updatePostDebounced = React.useCallback((index: number, field: 'postFocus' | 'additionalInstructions' | 'imageInstructions', value: string) => {
    
    // Update local ref immediately (no parent re-render)
    const key = `${index}-${field}`
    localTextValuesRef.current.set(key, value)
    
    // Clear existing timer for this field
    const timerKey = `${index}-${field}`
    const existingTimer = textFieldDebounceTimers.current.get(timerKey)
    if (existingTimer) {
      clearTimeout(existingTimer)
    }
    
    // Set new debounced timer to update plan state (2000ms = 2 seconds)
    const timer = setTimeout(() => {
      // Update plan state (this will trigger re-render but only after debounce)
      updatePost(index, { [field]: value })
      textFieldDebounceTimers.current.delete(timerKey)
    }, 2000)
    
    textFieldDebounceTimers.current.set(timerKey, timer)
  }, [updatePost])

  // Handler for generating post idea with AI
  const handleGenerateWithAI = React.useCallback(async (index: number) => {
    if (!plan || generatingPostIndex !== null) return

    setGeneratingPostIndex(index)

    try {
      const result = await generateIdea({
        workspaceId,
        campaignId,
        platforms: plan.posts[index].platforms,
        currentIdea: plan.posts[index].postFocus,
        availableGoals,
        availableAudiences,
        availableVoices,
        locale, // Pass locale for content generation in user's language
      })

      if (result) {
        // Update the post with generated values
        const updates: Partial<PlannedPost> = {
          postFocus: result.postFocus,
        }

        // Only update goal/audience/voice if AI suggested values that exist in available options
        if (result.suggestedGoal && availableGoals.includes(result.suggestedGoal)) {
          updates.goal = result.suggestedGoal
        }
        if (result.suggestedAudience && availableAudiences.includes(result.suggestedAudience)) {
          updates.targetAudience = [result.suggestedAudience]
        }
        if (result.suggestedVoice && availableVoices.includes(result.suggestedVoice)) {
          updates.voice = result.suggestedVoice
        }

        updatePost(index, updates)

        // Update the textarea directly for immediate visual feedback
        const textarea = textareaRefs.current.get(`${index}-postFocus`)
        if (textarea) {
          textarea.value = result.postFocus
        }

        toast.success(tPostToasts('ideaGenerated') || 'Post idea generated!')
      }
    } catch {
      toast.error(tPostToasts('ideaGenerationFailed') || 'Failed to generate post idea')
    } finally {
      setGeneratingPostIndex(null)
    }
  }, [plan, generatingPostIndex, generateIdea, workspaceId, campaignId, availableGoals, availableAudiences, availableVoices, updatePost, tPostToasts, locale])

  // Memoize the dependency string to avoid recreating it on every render
  const postFieldsKey = React.useMemo(() => {
    if (!plan) return ''
    return plan.posts.map((p, i) => `${i}-${p.postFocus || ''}-${p.additionalInstructions || ''}-${p.imageInstructions || ''}`).join('|')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan?.posts])

  // Sync local refs when plan changes externally (e.g., after load or save)
  React.useEffect(() => {
    if (!plan) return
    plan.posts.forEach((post, index) => {
      if (post.postFocus !== undefined) {
        localTextValuesRef.current.set(`${index}-postFocus`, post.postFocus)
        // Update textarea directly if it exists
        const textarea = textareaRefs.current.get(`${index}-postFocus`)
        if (textarea && textarea.value !== post.postFocus) {
          textarea.value = post.postFocus
        }
      }
      if (post.additionalInstructions !== undefined) {
        localTextValuesRef.current.set(`${index}-additionalInstructions`, post.additionalInstructions)
      }
      if (post.imageInstructions !== undefined) {
        localTextValuesRef.current.set(`${index}-imageInstructions`, post.imageInstructions)
      }
    })
  }, [postFieldsKey, plan])

  // Memoize the dependency string for textarea sync
  const postTextFieldsKey = React.useMemo(() => {
    if (!plan) return ''
    return plan.posts.map((p, i) => `${i}-${p.postFocus || ''}-${p.additionalInstructions || ''}`).join('|')
  }, [plan])

  // Sync textarea values when plan changes (e.g., after loading or external updates)
  // Using refs instead of state to avoid re-renders
  React.useEffect(() => {
    if (plan) {
      plan.posts.forEach((post, index) => {
        // Update textarea refs with plan values
        const textareaKey = `${index}-postFocus`
        const textarea = textareaRefs.current.get(textareaKey)
        if (textarea && post.postFocus !== undefined && textarea.value !== post.postFocus) {
          textarea.value = post.postFocus
        }
        
        // Update chatbot input refs with plan values
        const chatbotInputRef = chatbotInputRefs.current.get(index)
        if (chatbotInputRef && post.additionalInstructions !== undefined) {
          const currentValue = chatbotInputRef.getValue()
          if (currentValue !== post.additionalInstructions) {
            chatbotInputRef.setValue(post.additionalInstructions)
          }
        }
      })
    }
  }, [postTextFieldsKey, plan]) // Sync when either field changes

  // Cleanup timers on unmount
  React.useEffect(() => {
    const timers = textFieldDebounceTimers.current
    return () => {
      timers.forEach(timer => clearTimeout(timer))
      timers.clear()
    }
  }, [])

  const addPost = useCallback(() => {
    if (!plan || !campaign) return

    // Safely get start date, fallback to today if not set
    const startDate = campaign.startDate ? new Date(campaign.startDate) : new Date()
    const scheduledFor = !isNaN(startDate.getTime()) ? startDate.toISOString() : new Date().toISOString()

    const newPost: PlannedPost = {
      scheduledFor,
      suggestedTime: '09:00',
      postStructure: '', // Empty
      format: '', // Empty
      theme: '', // Empty
      platforms: [], // Empty array
      length: '', // Empty
      targetAudience: [], // Empty array
      postFocus: '', // New field
      goal: '', // New field
      voice: '', // New field
      primaryPurpose: '', // Legacy - Empty
      toneOfVoice: '', // Legacy - Empty
      includeHashtags: undefined, // Empty
      includeImage: false, // Explicitly off by default
      imageInstructions: '', // Empty
      optimizePerPlatform: false, // Explicitly off by default
    }
    
    const newIndex = plan.posts.length
    setPlan({ ...plan, posts: [...plan.posts, newPost], estimatedPosts: plan.posts.length + 1 })
    
    // Navigate to the newly added post
    setSelectedPostIndex(newIndex)
    setCurrentView('post')
  }, [plan, campaign])

  // Handle campaign-level optimize per platform toggle
  const handleOptimizePerPlatformToggle = useCallback(async (checked: boolean) => {
    setOptimizePerPlatform(checked)
    if (!campaign) return
    try {
      await DatabaseService.updateCampaign(campaignId, {
        settings: {
          ...campaign.settings,
          optimizeByPlatform: checked,
        },
      } as Partial<Campaign>)
    } catch (error) {
      console.error('Error updating optimizeByPlatform:', error)
    }
  }, [campaign, campaignId])

  // Handle campaign-level include hashtags change
  const handleIncludeHashtagsChange = useCallback(async (value: 'always' | 'sometimes' | 'never') => {
    setIncludeHashtags(value)
    if (!campaign) return
    try {
      await DatabaseService.updateCampaign(campaignId, {
        settings: {
          ...campaign.settings,
          includeHashtags: value,
        },
      } as Partial<Campaign>)
    } catch (error) {
      console.error('Error updating includeHashtags:', error)
    }
  }, [campaign, campaignId])

  // Handle campaign-level include emojis change
  const handleIncludeEmojisChange = useCallback(async (value: 'always' | 'sometimes' | 'never') => {
    setIncludeEmojis(value)
    if (!campaign) return
    try {
      await DatabaseService.updateCampaign(campaignId, {
        settings: {
          ...campaign.settings,
          includeEmojis: value,
        },
      } as Partial<Campaign>)
    } catch (error) {
      console.error('Error updating includeEmojis:', error)
    }
  }, [campaign, campaignId])

  // Check if all posts have been resolved (either accepted or discarded)
  const areAllPostsResolved = (): boolean => {
    if (!plan || plan.posts.length === 0) return false
    return plan.posts.every((_, index) => {
      const decision = postDecisions.get(index)
      return decision === 'accept' || decision === 'discard'
    })
  }

  // Check if there's at least one accepted post
  const hasAcceptedPosts = (): boolean => {
    if (!plan || plan.posts.length === 0) return false
    return plan.posts.some((_, index) => {
      const decision = postDecisions.get(index)
      return decision === 'accept'
    })
  }


  // Get validation error message for plan
  const getPlanValidationError = (decisionsOverride?: Map<number, 'accept' | 'discard'>): string | null => {
    if (!plan || plan.posts.length === 0) return 'No posts in plan'
    
    // Use override decisions if provided, otherwise use current state
    const decisionsToUse = decisionsOverride || postDecisions
    
    // Get all accepted posts with their indices
    const acceptedPostsWithIndices = plan.posts
      .map((post, index) => ({ post, index }))
      .filter(({ index }) => decisionsToUse.get(index) === 'accept')
    
    // If no accepted posts, return error
    if (acceptedPostsWithIndices.length === 0) return 'No accepted posts to generate'
    
    // Validate only accepted posts
    for (const { post, index } of acceptedPostsWithIndices) {
      // Helper to get string value (handles both string and array)
      const getStringValue = (value: string | string[] | undefined): string => {
        if (!value) return ''
        if (Array.isArray(value)) return value[0] || ''
        return value
      }
      
      const postNumber = index + 1
      
      // Check all required fields
      // Note: Structure, Format, and Theme are no longer required fields
      
      // Platforms: string[] (array, must have at least one)
      const hasPlatforms = Array.isArray(post.platforms) && post.platforms.length > 0 && post.platforms.some(p => p && p.trim() !== '')
      if (!hasPlatforms) {
        return `Post ${postNumber} is missing platforms`
      }
      
      // Length: string (removed from UI - AI will infer based on user preferences and platforms)
      // Validation removed - AI will set this automatically
      
      // Target Audience: string[] (array, must have at least one)
      const hasAudience = Array.isArray(post.targetAudience) && post.targetAudience.length > 0 && post.targetAudience.some(a => a && a.trim() !== '')
      if (!hasAudience) return `Post ${postNumber} is missing target audience`
      
      // Post Focus: string (required, 1-2 sentences)
      const postFocusValue = post.postFocus || ''
      if (!postFocusValue.trim()) return `Post ${postNumber} is missing post focus`
      
      // Goal: string (required, replaces primaryPurpose)
      const goalValue = post.goal || getStringValue(post.primaryPurpose) // Fallback to legacy field
      if (!goalValue.trim()) return `Post ${postNumber} is missing goal`
      
      // Voice: string (required, replaces toneOfVoice)
      const voiceValue = post.voice || getStringValue(post.toneOfVoice) // Fallback to legacy field
      if (!voiceValue.trim()) return `Post ${postNumber} is missing voice`
      
      // Scheduled For: string (ISO date string)
      if (!post.scheduledFor || typeof post.scheduledFor !== 'string' || !post.scheduledFor.trim()) {
        return `Post ${postNumber} is missing scheduled date`
      }
      
      // Suggested Time: string (time string)
      if (!post.suggestedTime || typeof post.suggestedTime !== 'string' || !post.suggestedTime.trim()) {
        return `Post ${postNumber} is missing suggested time`
      }
      
      // Note: Media requirements validation is handled centrally by compose components
      // (both in compose page and campaign review page)
    }
    
    return null
  }

  // Validate that all accepted posts have all required fields filled
  const isPlanValid = (): boolean => {
    return getPlanValidationError() === null
  }

  // Validate a single post has all required fields
  const isPostValid = (post: PlannedPost): boolean => {
    // Helper to get string value (handles both string and array)
    const getStringValue = (value: string | string[] | undefined): string => {
      if (!value) return ''
      if (Array.isArray(value)) return value[0] || ''
      return value
    }

    // Platforms: string[] (array, must have at least one)
    const hasPlatforms = Array.isArray(post.platforms) && post.platforms.length > 0 && post.platforms.some(p => p && p.trim() !== '')
    if (!hasPlatforms) return false

    // Target Audience: string[] (array, must have at least one)
    const hasAudience = Array.isArray(post.targetAudience) && post.targetAudience.length > 0 && post.targetAudience.some(a => a && a.trim() !== '')
    if (!hasAudience) return false

    // Post Focus: string (required, 1-2 sentences)
    const postFocusValue = post.postFocus || ''
    if (!postFocusValue.trim()) return false

    // Goal: string (required, replaces primaryPurpose)
    const goalValue = post.goal || getStringValue(post.primaryPurpose)
    if (!goalValue.trim()) return false

    // Voice: string (required, replaces toneOfVoice)
    const voiceValue = post.voice || getStringValue(post.toneOfVoice)
    if (!voiceValue.trim()) return false

    // Scheduled For: string (ISO date string)
    if (!post.scheduledFor || typeof post.scheduledFor !== 'string' || !post.scheduledFor.trim()) {
      return false
    }

    // Suggested Time: string (time string)
    if (!post.suggestedTime || typeof post.suggestedTime !== 'string' || !post.suggestedTime.trim()) {
      return false
    }

    return true
  }

  const approveAndGenerate = async () => {
    if (!plan || !user || !campaign) return

    try {
      setSaving(true)

      // Filter to only include accepted posts (exclude discarded ones)
      const acceptedPostIndices = plan.posts
        .map((_, index) => index)
        .filter((index) => postDecisions.get(index) === 'accept')

      if (acceptedPostIndices.length === 0) {
        toast.error(tToasts('noPostsToGenerate'))
        setSaving(false)
        return
      }

      // Save plan first (without toast)
      await savePlan(false)

      // Mark plan as approved
      const approveToken = await user?.getIdToken()
      await fetch(`/api/campaigns/${campaignId}/plan/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${approveToken}`,
        },
      })

      // Start background post generation (fire and forget)
      // The review page will show progress via Firestore listener
      const generateToken = await user?.getIdToken()
      fetch(`/api/ai/campaigns/${campaignId}/posts/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${generateToken}`,
        },
        body: JSON.stringify({
          userId: user.uid,
          workspaceId,
          postIndices: acceptedPostIndices,
        }),
      }).catch((error) => {
        // Log error but don't block - user will see status on campaign page
        console.error('Error starting post generation:', error)
      })

      toast.success(tToasts('postGenerationStarted'))

      // Redirect to campaign details page immediately
      // User will see real-time progress there
      router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)
    } catch (error) {
      console.error('Error approving plan:', error)
      const errorMessage = error instanceof Error ? error.message : 'Failed to approve plan'
      // Check if it's a credits error - show persistent toast with Pay as you go action
      const isCreditsError = errorMessage.toLowerCase().includes('credit')
      if (isCreditsError) {
        const isTrialing = errorMessage.toLowerCase().includes('trial')
        showCreditErrorToast({ isTrialing })
      } else {
        toast.error(errorMessage)
      }
    } finally {
      setSaving(false)
    }
  }


  // Memoize posts array based on content, not reference
  const postsStableKey = React.useMemo(() => {
    if (!plan?.posts) return ''
    return plan.posts.map((p, i) => `${i}-${p.scheduledFor}-${p.postStructure}-${p.theme}-${p.primaryPurpose}`).join('|')
  }, [plan?.posts])

  // Convert planned posts to a format compatible with sidebar
  // For plan page, we'll show planned posts with their specifications
  // Must be defined before early returns to avoid hook order issues
  const plannedPostsForSidebar = React.useMemo(() => {
    if (!plan?.posts) return []
    return plan.posts.map((post, index) => {
      // Extract date part from scheduledFor (handle both ISO strings and Date objects)
      const scheduledDate = new Date(post.scheduledFor)
      const dateStr = scheduledDate.toISOString().split('T')[0] // Get YYYY-MM-DD
      const timeStr = post.suggestedTime || '09:00'
      const combinedDateTime = new Date(`${dateStr}T${timeStr}`)
      
      return {
        id: `planned-${index}`,
        scheduledFor: combinedDateTime,
        content: {
          text: post.postFocus || 'Post',
        },
        postFocus: post.postFocus || undefined,
      }
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postsStableKey, plan?.posts]) // Depend on plan.posts for accurate posts

  // Create stable key for plannedPostsForSidebar to use in dependency arrays
  const plannedPostsForSidebarKey = React.useMemo(() => {
    return `${postsStableKey}-${plan?.posts?.length || 0}`
  }, [postsStableKey, plan?.posts?.length])

  // Convert postDecisions (Map<number, 'accept' | 'discard'>) to reviewDecisions format (Map<string, 'approve' | 'draft' | 'discard'>)
  // Map 'accept' to 'approve' for compatibility with sidebar
  // Must be defined before early returns to avoid hook order issues
  const sidebarDecisions = React.useMemo(() => {
    const decisions = new Map<string, 'approve' | 'draft' | 'discard'>()
    if (!plan?.posts) return decisions
    
    postDecisions.forEach((decision, index) => {
      // Only convert decisions for posts that actually exist
      // Validate that the index is valid and the decision value is valid
      if (
        !isNaN(index) &&
        index >= 0 &&
        index < plan.posts.length &&
        (decision === 'accept' || decision === 'discard')
      ) {
        const postId = `planned-${index}`
        if (decision === 'accept') {
          decisions.set(postId, 'approve')
        } else if (decision === 'discard') {
          decisions.set(postId, 'discard')
        }
      }
    })
    return decisions
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postDecisionsKey, postsStableKey, plan?.posts]) // Depend on plan.posts for accurate decisions

  // Create stable key for sidebarDecisions to use in dependency arrays
  const sidebarDecisionsKey = React.useMemo(() => {
    return `${postDecisionsKey}-${postsStableKey}-${plan?.posts?.length || 0}`
  }, [postDecisionsKey, postsStableKey, plan?.posts])

  // Calculate total publications (sum of platforms across all planned posts)
  const totalPublications = React.useMemo(() => {
    if (!plan?.posts) return 0
    return plan.posts.reduce((total, post) => {
      return total + (post.platforms?.length || 0)
    }, 0)
  }, [plan?.posts])

  // Memoize campaign name to prevent useEffect from running on campaign object changes
  const campaignName = React.useMemo(() => campaign?.name || 'Campaign', [campaign?.name])

  // Handle sidebar post selection
  const handlePostSelect = React.useCallback((postId: string | null) => {
    if (!postId) {
      setSelectedPostIndex(null)
      return
    }
    
    if (postId.startsWith('planned-')) {
      const index = parseInt(postId.replace('planned-', ''))
      console.log('Scrolling to post index:', index)
      setSelectedPostIndex(index)
      setCurrentView('post')
      // Scroll to the specific post after a short delay to ensure DOM is ready
      setTimeout(() => {
        const element = postRefs.current[index]
        console.log('Element found:', element ? 'yes' : 'no', 'for index:', index)
        console.log('All refs:', postRefs.current.length)
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }
      }, 150)
    } else {
      setSelectedPostIndex(null)
    }
  }, [])

  const handleCalendarSelect = React.useCallback(() => {
    setSelectedPostIndex(null)
    setCurrentView('calendar')
    // Scroll to calendar section
    setTimeout(() => {
      const element = calendarRef.current
      if (element) {
        element.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
    }, 100)
  }, [])

  const handleViewChange = React.useCallback((view: 'summary' | 'calendar' | 'post') => {
    setCurrentView(view)
    setSelectedPostIndex(null)
    // Scroll to the relevant section
    setTimeout(() => {
      let element: HTMLDivElement | null = null
      if (view === 'summary') {
        element = summaryRef.current
      } else if (view === 'calendar') {
        element = calendarRef.current
      } else if (view === 'post') {
        element = postsRef.current
      }
      
      if (element) {
        element.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
    }, 100)
  }, [])

  // Track previous dependency values to prevent unnecessary updates
  const prevDepsRef = React.useRef<string>('')
  
  // Update sidebar props whenever relevant state changes
  React.useEffect(() => {
    
    // Create a dependency key from all primitive values
    const depsKey = `${postsStableKey}-${plannedPostsForSidebarKey}-${sidebarDecisionsKey}-${selectedPostIndex}-${currentView}-${pendingPostsCount}-${postsWithDecisionsCount}-${totalPublications}`
    
    // Only update if dependencies actually changed
    if (prevDepsRef.current === depsKey) {
      return
    }
    
    prevDepsRef.current = depsKey
    
    if (!plan || !campaign) {
      setSidebarProps(null)
      return
    }

    setSidebarProps({
      posts: plannedPostsForSidebar as Partial<ScheduledPost>[] as ScheduledPost[],
      selectedPostId: selectedPostIndex !== null ? `planned-${selectedPostIndex}` : null,
      onPostSelect: handlePostSelect,
      onCalendarSelect: handleCalendarSelect,
      showCalendar: true,
      title: tSidebar('title'),
      subtitle: `${campaignName} • ${plan?.posts?.length === 1 ? t('plannedPosts', { count: plan?.posts?.length || 0 }) : t('plannedPostsPlural', { count: plan?.posts?.length || 0 })}`,
      showNavigation: true,
      currentView: currentView,
      onViewChange: handleViewChange,
      onBack: () => handleNavigation(`/workspace/${workspaceId}/campaigns/${campaignId}`),
      backLabel: t('backToCampaign'),
      reviewDecisions: sidebarDecisions,
      onAddPost: addPost,
      onApproveAll: handleApproveAll,
      onDiscardAll: handleDiscardAll,
      onClearAll: handleClearAll,
      pendingPostsCount: pendingPostsCount,
      postsWithDecisionsCount: postsWithDecisionsCount,
      totalPublications: totalPublications,
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    // Only depend on primitive values that we actually check in depsKey
    // This prevents the useEffect from running when function references change
    postsStableKey,
    plannedPostsForSidebarKey,
    sidebarDecisionsKey,
    selectedPostIndex,
    currentView,
    pendingPostsCount,
    postsWithDecisionsCount,
    totalPublications,
    // Need these for the conditional check and subtitle
    plan?.posts?.length,
    campaign?.id,
    campaignName,
    workspaceId,
    campaignId,
    // Functions and other values are accessed via closure
    // We intentionally don't include them in deps to prevent unnecessary runs
  ])

  if (planApproved) {
    // Calculate approved posts count
    const approvedPosts = plan?.posts?.filter((_, index) => postDecisions.get(index) === 'accept') || []
    const discardedPosts = plan?.posts?.filter((_, index) => postDecisions.get(index) === 'discard') || []

    return (
      <div className="container mx-auto px-4 py-8 max-w-4xl">
        <Button
          variant="ghost"
          onClick={() => handleNavigation(`/workspace/${workspaceId}/campaigns/${campaignId}`)}
          className="mb-4 text-palette-navy dark:text-palette-cream hover:bg-gray-100 hover:text-black dark:hover:bg-palette-dark-lighter/50 dark:hover:text-palette-cream"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          {t('backToCampaign')}
        </Button>

        {/* Status Banner */}
        <Card className="border-green-200 dark:border-green-800/50 bg-green-50/50 dark:bg-green-900/10 mb-6">
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
                <CheckCircle2 className="h-5 w-5 text-green-600 dark:text-green-400" />
              </div>
              <div>
                <h2 className="font-semibold text-green-800 dark:text-green-200">{t('planAlreadyApproved')}</h2>
                <p className="text-sm text-green-600 dark:text-green-400">
                  {t('approvedPlanSummary', { approved: approvedPosts.length, discarded: discardedPosts.length })}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Campaign Description */}
        {plan?.description && (
          <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter mb-6">
            <CardHeader className="pb-2">
              <CardTitle className="text-lg text-palette-navy dark:text-palette-cream flex items-center gap-2">
                <FileText className="h-5 w-5" />
                {tDescription('title')}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-gray-600 dark:text-palette-cream/70">{plan.description}</p>
            </CardContent>
          </Card>
        )}

        {/* Approved Posts Summary */}
        {approvedPosts.length > 0 && (
          <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter mb-6">
            <CardHeader className="pb-2">
              <CardTitle className="text-lg text-palette-navy dark:text-palette-cream flex items-center gap-2">
                <CheckCheck className="h-5 w-5" />
                {t('approvedPostsTitle')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {plan?.posts?.map((post, index) => {
                if (postDecisions.get(index) !== 'accept') return null
                const date = new Date(post.scheduledFor)
                return (
                  <div
                    key={index}
                    className="p-3 rounded-lg border border-gray-100 dark:border-palette-cream/5 bg-gray-50/50 dark:bg-palette-dark/50"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-2">
                          <Calendar className="h-4 w-4 text-gray-400" />
                          <span className="text-sm font-medium text-palette-navy dark:text-palette-cream">
                            {date.toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric' })}
                          </span>
                          <span className="text-sm text-gray-500 dark:text-palette-cream/60">
                            {post.suggestedTime || '09:00'}
                          </span>
                        </div>
                        {post.postFocus && (
                          <p className="text-sm text-gray-600 dark:text-palette-cream/70 mb-2">
                            {post.postFocus}
                          </p>
                        )}
                        <div className="flex flex-wrap gap-1.5">
                          {post.platforms?.map((platform) => (
                            <span
                              key={platform}
                              className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300"
                            >
                              {platform}
                            </span>
                          ))}
                          {(post.goal || post.primaryPurpose?.[0]) && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300">
                              {post.goal || post.primaryPurpose?.[0]}
                            </span>
                          )}
                          {(post.voice || post.toneOfVoice?.[0]) && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300">
                              {post.voice || post.toneOfVoice?.[0]}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </CardContent>
          </Card>
        )}

        {/* Action Buttons */}
        <div className="flex flex-wrap gap-3 justify-center">
          <Button
            onClick={() => handleNavigation(`/workspace/${workspaceId}/campaigns/${campaignId}/review`)}
            className="bg-gray-900 dark:bg-palette-orange text-white"
          >
            <FileText className="h-4 w-4 mr-2" />
            {t('viewGeneratedPosts')}
          </Button>
          <Button
            variant="outline"
            onClick={() => handleNavigation(`/workspace/${workspaceId}/campaigns/${campaignId}`)}
            className="border-gray-200 dark:border-palette-cream/20"
          >
            {t('backToCampaign')}
          </Button>
        </div>
      </div>
    )
  }

  if (loading || workspaceLoading || !campaign) {
    return <BrandedLoading message={t('loading')} />
  }

  if (!plan || !campaign) {
    // Show generating state if plan is being generated in background
    if (isPlanGenerating) {
      return (
        <div className="container mx-auto px-4 py-8">
          <Button
            variant="ghost"
            onClick={() => handleNavigation(`/workspace/${workspaceId}/campaigns/${campaignId}`)}
            className="mb-4 text-sidebar-foreground hover:text-sidebar-foreground/80"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            {t('backToCampaign', { defaultValue: 'Back to Campaign' })}
          </Button>
          <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
            <CardContent className="pt-6">
              <div className="text-center space-y-4">
                <div className="flex justify-center">
                  <div className="w-16 h-16 border-4 border-palette-gold border-t-transparent rounded-full animate-spin"></div>
                </div>
                <h2 className="text-xl font-semibold text-sidebar-foreground">{tLoaders('generatingCampaignPlan')}</h2>
                <p className="text-sidebar-foreground/70">{tLoaders('generatingCampaignPlanMessage')}</p>
              </div>
            </CardContent>
          </Card>
        </div>
      )
    }

    // Show error state if plan generation failed
    if (hasPlanFailed) {
      return (
        <div className="container mx-auto px-4 py-8">
          <Button
            variant="ghost"
            onClick={() => handleNavigation(`/workspace/${workspaceId}/campaigns/${campaignId}`)}
            className="mb-4 text-sidebar-foreground hover:text-sidebar-foreground/80"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            {t('backToCampaign', { defaultValue: 'Back to Campaign' })}
          </Button>
          <Card className="border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20">
            <CardContent className="pt-6">
              <div className="text-center space-y-4">
                <div className="flex justify-center">
                  <div className="w-16 h-16 bg-red-100 dark:bg-red-900/30 rounded-full flex items-center justify-center">
                    <XCircle className="h-8 w-8 text-red-600 dark:text-red-400" />
                  </div>
                </div>
                <h2 className="text-xl font-semibold text-red-800 dark:text-red-200">{t('planGenerationFailed', { defaultValue: 'Plan Generation Failed' })}</h2>
                {planGenerationError && (
                  <p className="text-sm text-red-600 dark:text-red-400">{planGenerationError}</p>
                )}
                <p className="text-sidebar-foreground/70">{t('planGenerationFailedDescription', { defaultValue: 'You can retry plan generation from the campaign details page.' })}</p>
                <Button
                  onClick={() => handleNavigation(`/workspace/${workspaceId}/campaigns/${campaignId}`)}
                  className="bg-red-600 text-white"
                >
                  {t('goToCampaignDetails', { defaultValue: 'Go to Campaign Details' })}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )
    }

    return (
      <div className="container mx-auto px-4 py-8">
        <Button
          variant="ghost"
          onClick={() => handleNavigation(`/workspace/${workspaceId}/campaigns/${campaignId}`)}
          className="mb-4"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          {t('backToCampaign', { defaultValue: 'Back to Campaign' })}
        </Button>
        <Card>
          <CardContent className="pt-6">
            <p className="text-center text-sidebar-foreground/70">{t('noPlan')}</p>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div ref={scrollContainerRef} className="flex-1 h-full overflow-hidden bg-white dark:bg-background md:ml-[20rem]">
      <ErrorSuppression />

      {/* Summary View */}
      {currentView === 'summary' && (
        <div className="h-full overflow-y-auto">
          <div className="px-16 xl:px-20 2xl:px-24 py-8 pb-32">
            {/* Header */}
            <div className="mb-6">
              <div className="flex items-center justify-between">
                <div>
                  <h1 className="text-3xl font-bold text-sidebar-foreground mb-2">{t('title')}</h1>
                  <p className="text-sidebar-foreground/70">{campaign.name}</p>
                </div>
              </div>
            </div>

            {/* Summary Section */}
            <div ref={summaryRef} className="space-y-6">
              {/* Scorecards Section */}
              <div>
                {(() => {
                  // Calculate typology summaries
                  const goalCounts: Record<string, number> = {}
                  const audienceCounts: Record<string, number> = {}
                  const platformCounts: Record<string, number> = {}
                  
                  plan.posts.forEach(post => {
                    // Count goals (use goal field, fallback to legacy primaryPurpose)
                    // Use the actual goal value from the post (from campaign settings)
                    const goal = post.goal || (Array.isArray(post.primaryPurpose) ? post.primaryPurpose[0] : post.primaryPurpose) || 'Unknown'
                    goalCounts[goal] = (goalCounts[goal] || 0) + 1
                    
                    // Count audiences
                    if (Array.isArray(post.targetAudience) && post.targetAudience.length > 0) {
                      post.targetAudience.forEach(audience => {
                        audienceCounts[audience] = (audienceCounts[audience] || 0) + 1
                      })
                    }
                    
                    // Count platforms
                    // Handle both account IDs and platform names for backward compatibility
                    if (Array.isArray(post.platforms)) {
                      post.platforms.forEach(platformOrId => {
                        // Check if it's an account ID by looking it up in socialAccounts
                        const account = socialAccounts.find(acc => acc.id === platformOrId)
                        const platform = account ? account.platform : platformOrId
                        platformCounts[platform] = (platformCounts[platform] || 0) + 1
                      })
                    }
                  })
                  
                  return (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                      {/* Goal Summary */}
                      <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
                        <CardContent className="p-6">
                          <div className="flex items-start justify-between mb-3">
                            <p className="text-sm font-semibold text-gray-900 dark:text-palette-cream">{tSummary('goal')}</p>
                            <div className="p-3 bg-green-100 dark:bg-green-900/30 rounded-lg">
                              <Target className="h-5 w-5 text-green-600 dark:text-green-400" />
                            </div>
                          </div>
                          <div className="space-y-2">
                            {Object.entries(goalCounts).map(([goal, count]) => (
                              <div key={goal} className="flex items-center justify-between text-sm">
                                <span className="text-gray-900 dark:text-palette-cream truncate">{goal}</span>
                                <span className="font-bold text-gray-900 dark:text-palette-cream ml-2">{count}</span>
                              </div>
                            ))}
                          </div>
                        </CardContent>
                      </Card>
                      
                      {/* Audience Summary */}
                      <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
                        <CardContent className="p-6">
                          <div className="flex items-start justify-between mb-3">
                            <p className="text-sm font-semibold text-gray-900 dark:text-palette-cream">{tSummary('audience')}</p>
                            <div className="p-3 bg-cyan-100 dark:bg-cyan-900/30 rounded-lg">
                              <Users className="h-5 w-5 text-cyan-600 dark:text-cyan-400" />
                            </div>
                          </div>
                          <div className="space-y-2">
                            {Object.entries(audienceCounts).map(([audience, count]) => (
                              <div key={audience} className="flex items-center justify-between text-sm">
                                <span className="text-gray-900 dark:text-palette-cream truncate">{audience}</span>
                                <span className="font-bold text-gray-900 dark:text-palette-cream ml-2">{count}</span>
                              </div>
                            ))}
                          </div>
                        </CardContent>
                      </Card>
                      
                      {/* Platform Summary */}
                      <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
                        <CardContent className="p-6">
                          <div className="flex items-start justify-between mb-3">
                            <p className="text-sm font-semibold text-gray-900 dark:text-palette-cream">{tSummary('platforms')}</p>
                            <div className="p-3 bg-blue-100 dark:bg-blue-900/30 rounded-lg">
                              <Users className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                            </div>
                          </div>
                          <div className="space-y-2">
                            {Object.entries(platformCounts).map(([platform, count]) => {
                              const platformLabel = PLATFORM_OPTIONS.find(p => p.value === platform)?.label || platform
                              return (
                                <div key={platform} className="flex items-center justify-between text-sm">
                                  <span className="text-gray-900 dark:text-palette-cream truncate">{platformLabel}</span>
                                  <span className="font-bold text-gray-900 dark:text-palette-cream ml-2">{count}</span>
                                </div>
                              )
                            })}
                          </div>
                        </CardContent>
                      </Card>
                    </div>
                  )
                })()}
              </div>

              {/* Campaign Description */}
              <div className="mt-6">
                <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark border-0 shadow-none">
                  <CardHeader className="pb-3 px-0">
                    <CardTitle className="flex items-center gap-2 text-lg font-semibold text-gray-900 dark:text-palette-cream">
                      <Sparkles className="h-5 w-5 text-palette-orange" />
                      {tDescription('title')}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-0 px-0 pb-6">
                    <Textarea
                      value={plan.description}
                      onChange={(e) => setPlan({ ...plan, description: e.target.value })}
                      className="w-full min-h-[120px] text-sm leading-relaxed resize-none border border-gray-200 dark:border-palette-cream/10 bg-gray-100 dark:bg-palette-dark-lighter focus:border-palette-orange focus:ring-palette-orange/20 focus:bg-gray-100 dark:focus:bg-palette-dark-lighter rounded-lg text-gray-900 dark:text-palette-cream"
                      placeholder={tDescription('placeholder')}
                    />
                  </CardContent>
                </Card>
              </div>

              {/* Campaign-level Generation Settings */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-6">
                {/* Optimize Per Platform Toggle */}
                <div className="flex items-center justify-between px-5 py-4 bg-white dark:bg-palette-dark-lighter rounded-xl shadow-sm border border-gray-200 dark:border-palette-cream/10">
                  <div className="flex items-center gap-2">
                    <Layers className="h-4 w-4 text-palette-orange" />
                    <div>
                      <p className="text-sm font-medium text-palette-navy dark:text-palette-cream flex items-center gap-1.5">
                        {tPostLabels('optimizePerPlatform') || 'Optimize per platform'}
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Info className="h-3.5 w-3.5 text-gray-400 dark:text-palette-cream/50 cursor-help" />
                            </TooltipTrigger>
                            <TooltipContent side="top" className="max-w-[250px]">
                              <p className="text-xs">{tPostLabels('optimizePerPlatformTooltip') || 'When enabled, AI will tailor the content specifically for each platform (tone, length, hashtags). When disabled, the same content will be used across all selected platforms.'}</p>
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        {tPostLabels('optimizePerPlatformDescription') || 'Generate unique content for each platform'}
                      </p>
                    </div>
                  </div>
                  <Switch
                    checked={optimizePerPlatform}
                    onCheckedChange={handleOptimizePerPlatformToggle}
                    disabled={planApproved}
                  />
                </div>

                {/* Include Hashtags Selector */}
                <div className="flex items-center justify-between px-5 py-4 bg-white dark:bg-palette-dark-lighter rounded-xl shadow-sm border border-gray-200 dark:border-palette-cream/10">
                  <div className="flex items-center gap-2">
                    <Hash className="h-4 w-4 text-palette-orange" />
                    <div>
                      <p className="text-sm font-medium text-palette-navy dark:text-palette-cream flex items-center gap-1.5">
                        {tPostLabels('includeHashtags') || 'Include hashtags'}
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Info className="h-3.5 w-3.5 text-gray-400 dark:text-palette-cream/50 cursor-help" />
                            </TooltipTrigger>
                            <TooltipContent side="top" className="max-w-[250px]">
                              <p className="text-xs">{tPostLabels('includeHashtagsTooltip') || 'Controls whether AI adds hashtags to generated posts. "Always" ensures hashtags on every post, "Sometimes" lets AI decide based on context, "Never" omits hashtags entirely.'}</p>
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        {tPostLabels('includeHashtagsDescription') || 'Add relevant hashtags to generated posts'}
                      </p>
                    </div>
                  </div>
                  <Select
                    value={includeHashtags}
                    onValueChange={(value) => handleIncludeHashtagsChange(value as 'always' | 'sometimes' | 'never')}
                    disabled={planApproved}
                  >
                    <SelectTrigger className="w-[140px] bg-gray-100 dark:bg-palette-dark border border-gray-200 dark:border-palette-cream/10 hover:border-gray-300 dark:hover:border-palette-cream/20 focus:border-palette-orange focus:ring-palette-orange/20 h-9 transition-all text-palette-navy dark:text-palette-cream text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10">
                      <SelectItem value="always">{tPostLabels('hashtagsAlways') || 'Always'}</SelectItem>
                      <SelectItem value="sometimes">{tPostLabels('hashtagsSometimes') || 'Sometimes'}</SelectItem>
                      <SelectItem value="never">{tPostLabels('hashtagsNever') || 'Never'}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Include Emojis Selector */}
                <div className="flex items-center justify-between px-5 py-4 bg-white dark:bg-palette-dark-lighter rounded-xl shadow-sm border border-gray-200 dark:border-palette-cream/10">
                  <div className="flex items-center gap-2">
                    <Smile className="h-4 w-4 text-palette-orange" />
                    <div>
                      <p className="text-sm font-medium text-palette-navy dark:text-palette-cream flex items-center gap-1.5">
                        {tPostLabels('includeEmojis') || 'Include emojis'}
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Info className="h-3.5 w-3.5 text-gray-400 dark:text-palette-cream/50 cursor-help" />
                            </TooltipTrigger>
                            <TooltipContent side="top" className="max-w-[250px]">
                              <p className="text-xs">{tPostLabels('includeEmojisTooltip') || 'Controls whether AI adds emojis to generated posts. "Always" ensures emojis on every post, "Sometimes" lets AI decide based on context, "Never" omits emojis entirely.'}</p>
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        {tPostLabels('includeEmojisDescription') || 'Add emojis to generated posts'}
                      </p>
                    </div>
                  </div>
                  <Select
                    value={includeEmojis}
                    onValueChange={(value) => handleIncludeEmojisChange(value as 'always' | 'sometimes' | 'never')}
                    disabled={planApproved}
                  >
                    <SelectTrigger className="w-[140px] bg-gray-100 dark:bg-palette-dark border border-gray-200 dark:border-palette-cream/10 hover:border-gray-300 dark:hover:border-palette-cream/20 focus:border-palette-orange focus:ring-palette-orange/20 h-9 transition-all text-palette-navy dark:text-palette-cream text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10">
                      <SelectItem value="always">{tPostLabels('emojisAlways') || 'Always'}</SelectItem>
                      <SelectItem value="sometimes">{tPostLabels('emojisSometimes') || 'Sometimes'}</SelectItem>
                      <SelectItem value="never">{tPostLabels('emojisNever') || 'Never'}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>

          {/* Posts are now shown in Post view, not Summary */}

            {/* Fixed Action Button for Summary View */}
            {areAllPostsResolved() && hasAcceptedPosts() && (
              <FixedActionButton
                onClick={approveAndGenerate}
                disabled={saving || !plan || plan.posts.length === 0 || !isPlanValid()}
                loading={saving}
                icon={<CheckCheck className="h-6 w-6" />}
                title={
                  !isPlanValid()
                    ? (getPlanValidationError() || "Please fill in all required fields for accepted posts")
                    : tActions('approvePlanTitle')
                }
              >
                {saving ? tActions('processing') : `${tActions('approvePlan')} (${plan?.posts.filter((_, idx) => postDecisions.get(idx) === 'accept').length || 0})`}
              </FixedActionButton>
            )}
          </div>
        </div>
      )}

      {/* Post View - Show ALL posts with scroll-to-selected functionality */}
      {currentView === 'post' && (
        <div className="h-full overflow-y-auto">
          <div className="px-16 xl:px-20 2xl:px-24 py-8 pb-32">
            {/* Header */}
            <div className="mb-6">
              <h1 className="text-3xl font-bold text-sidebar-foreground mb-2">{t('title')}</h1>
              <p className="text-sidebar-foreground/70">{campaign.name} • {plan.posts.length} posts</p>
            </div>

            {/* All Posts */}
            <div ref={postsRef} className="space-y-6">
              {plan.posts.map((post, index) => {
                const isAccepted = postDecisions.get(index) === 'accept'
                const isDiscarded = postDecisions.get(index) === 'discard'
                const isBlocked = isAccepted || isDiscarded

                return (
                  <Card
                    key={index}
                    ref={el => {
                      if (el) {
                        postRefs.current[index] = el
                      }
                    }}
                    className={`border-2 border-gray-200 dark:border-palette-cream/10 bg-sidebar shadow-md hover:shadow-lg transition-all duration-200 relative ${selectedPostIndex === index ? 'ring-2 ring-palette-orange' : ''}`}>
                    {/* Post Number Badge */}
                    <div className={`absolute -top-3 -left-3 rounded-full min-w-[2rem] h-8 px-2 flex items-center justify-center font-bold text-sm shadow-md border-2 border-gray-200 dark:border-palette-cream/10 z-10 ${
                      isAccepted
                        ? 'bg-green-500 text-white'
                        : isDiscarded
                        ? 'bg-red-500 text-white'
                        : 'bg-palette-dark dark:bg-palette-orange text-white'
                    }`}>
                      {isAccepted ? (
                        <Check className="h-4 w-4 font-bold" strokeWidth={3} />
                      ) : isDiscarded ? (
                        <X className="h-4 w-4 font-bold" strokeWidth={3} />
                      ) : (
                        index + 1
                      )}
                    </div>
                    <CardContent className="py-4 px-5">
                      {/* Header: Date, Time, Delete */}
                      <div className="flex items-center gap-3 mb-4 pb-4 border-b border-gray-100 dark:border-palette-cream/10" style={{ borderBottomWidth: '0.5px' }}>
                        {/* Date - Show calendar dropdown */}
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button
                              variant="outline"
                              className={`flex items-center gap-2 text-sm rounded-lg px-3 py-1.5 h-auto bg-white dark:bg-palette-dark-lighter text-gray-700 dark:text-palette-cream border border-gray-200 dark:border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow ${isBlocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                              disabled={isBlocked}
                              title={isBlocked ? (isAccepted ? tPostTooltips('postAccepted') : tPostTooltips('postDiscarded')) : tPostTooltips('clickToEditDate')}
                            >
                              <Calendar className={`h-4 w-4 ${isAccepted ? 'text-gray-400 dark:text-palette-cream/50' : 'text-gray-500 dark:text-palette-cream/70'}`} />
                              <span className="font-medium">
                                {new Date(post.scheduledFor).toLocaleDateString(locale, { 
                                  weekday: 'short',
                                  month: 'short', 
                                  day: 'numeric',
                                  year: 'numeric'
                                })}
                              </span>
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-auto p-0 bg-white dark:bg-palette-dark-lighter border border-gray-200 dark:border-palette-cream/10" align="start">
                            <CalendarComponent
                              mode="single"
                              selected={new Date(post.scheduledFor)}
                              locale={locale as 'en' | 'es'}
                              onSelect={(date) => {
                                if (date) {
                                  const currentTime = new Date(post.scheduledFor).toTimeString().slice(0, 5)
                                  // Format date in local timezone to avoid timezone issues
                                  const year = date.getFullYear()
                                  const month = String(date.getMonth() + 1).padStart(2, '0')
                                  const day = String(date.getDate()).padStart(2, '0')
                                  const dateStr = `${year}-${month}-${day}`
                                  const scheduledDate = new Date(dateStr)
                                  const [hours, minutes] = currentTime.split(':')
                                  scheduledDate.setHours(parseInt(hours), parseInt(minutes))
                                  updatePost(index, { scheduledFor: scheduledDate.toISOString() })
                                }
                              }}
                              disabled={(date) => {
                                const today = new Date()
                                today.setHours(0, 0, 0, 0)
                                const compareDate = new Date(date)
                                compareDate.setHours(0, 0, 0, 0)
                                return compareDate < today
                              }}
                              initialFocus
                              className="rounded-md border-0 bg-sidebar"
                            />
                          </PopoverContent>
                        </Popover>

                        {/* Time - Show select dropdown */}
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button
                              variant="outline"
                              className={`flex items-center gap-2 text-sm rounded-lg px-3 py-1.5 h-auto bg-white dark:bg-palette-dark-lighter text-gray-700 dark:text-palette-cream border border-gray-200 dark:border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow ${isBlocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                              disabled={isBlocked}
                              title={isBlocked ? (isAccepted ? "Post is accepted - clear to edit" : "Post is discarded - clear to edit") : "Click to edit time"}
                            >
                              <Clock className={`h-4 w-4 ${isAccepted ? 'text-gray-400 dark:text-palette-cream/50' : 'text-gray-500 dark:text-palette-cream/70'}`} />
                              <span className="font-medium">
                                {new Date(post.scheduledFor).toLocaleTimeString(locale, { 
                                  hour: '2-digit', 
                                  minute: '2-digit' 
                                })}
                              </span>
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-auto p-0 bg-white dark:bg-palette-dark-lighter border border-gray-200 dark:border-palette-cream/10" align="start">
                            <div className="max-h-[300px] overflow-y-auto bg-sidebar">
                              {Array.from({ length: 24 }, (_, hour) => 
                                Array.from({ length: 4 }, (_, quarter) => {
                                  const minutes = quarter * 15
                                  const timeValue = `${hour.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`
                                  const displayTime = new Date(`2000-01-01T${timeValue}`).toLocaleTimeString(locale, { 
                                    hour: '2-digit', 
                                    minute: '2-digit',
                                    hour12: true
                                  })
                                  const isSelected = new Date(post.scheduledFor).toTimeString().slice(0, 5) === timeValue
                                  return (
                                    <button
                                      key={timeValue}
                                      onClick={() => {
                                        const currentDate = new Date(post.scheduledFor)
                                        const [hours, minutes] = timeValue.split(':')
                                        currentDate.setHours(parseInt(hours), parseInt(minutes))
                                        updatePost(index, { 
                                          scheduledFor: currentDate.toISOString(),
                                          suggestedTime: timeValue
                                        })
                                      }}
                                      className={`w-full px-4 py-2 text-left text-sm hover:bg-gray-100 dark:hover:bg-[#333333] transition-colors flex items-center justify-between bg-white dark:bg-palette-dark-lighter text-gray-900 dark:text-palette-cream ${
                                        isSelected ? 'bg-gray-100 dark:bg-[#333333] font-medium' : ''
                                      }`}
                                    >
                                      <span>{displayTime}</span>
                                      {isSelected && <CheckCircle2 className="h-4 w-4 text-gray-600 dark:text-gray-400" />}
                                    </button>
                                  )
                                })
                              )}
                            </div>
                          </PopoverContent>
                        </Popover>

                        {/* Platforms in Header - Selectable compact view */}
                        <div className={`flex items-center gap-2.5 ml-2 ${isBlocked ? 'pointer-events-none' : ''}`}>
                          {socialAccounts.map(account => {
                            // Check if this specific account is selected (by ID)
                            // Also check for backward compatibility with platform names
                            const isSelectedById = post.platforms.includes(account.id)
                            const isSelectedByPlatform = post.platforms.includes(account.platform)
                            const isSelected = isSelectedById || isSelectedByPlatform
                            
                            // Check if format is Text-only and this platform requires media
                            const formatValue = Array.isArray(post.format) ? post.format[0] || '' : post.format || ''
                            const isTextOnly = formatValue === 'Text-only'
                            const platformLower = account.platform.toLowerCase()
                            const platformRequiresMedia = isMediaRequired(platformLower)
                            const requiredMediaTypes = getRequiredMediaTypes(platformLower)
                            // Check if platform requires images (not just video)
                            const requiresImage = requiredMediaTypes.includes('image')
                            // If image toggle is on and platform requires images, enable it even if Text-only
                            const hasImageGeneration = post.includeImage && requiresImage
                            const isDisabled = isBlocked || (isTextOnly && platformRequiresMedia && !hasImageGeneration)
                            
                            const handleToggle = (accountId: string) => {
                              if (isBlocked || isDisabled) {
                                if (isTextOnly && platformRequiresMedia && !hasImageGeneration) {
                                  toast.warning(tPostToasts('platformRequiresMedia', { platform: account.platform }))
                                }
                                return
                              }
                              let platforms = [...post.platforms]
                              
                              if (isSelected) {
                                // Deselecting
                                if (isSelectedByPlatform && !isSelectedById) {
                                  // Was selected via platform name (old format)
                                  // Remove platform name and add all OTHER accounts of this platform
                                  platforms = platforms.filter(p => p !== account.platform)
                                  
                                  // Add all other accounts of the same platform (to keep them selected)
                                  const otherAccountsOfSamePlatform = socialAccounts.filter(
                                    acc => acc.platform === account.platform && acc.id !== accountId
                                  )
                                  otherAccountsOfSamePlatform.forEach(acc => {
                                    if (!platforms.includes(acc.id)) {
                                      platforms.push(acc.id)
                                    }
                                  })
                                } else {
                                  // Was selected via account ID
                                  // Remove only this specific account ID
                                  platforms = platforms.filter(p => p !== accountId)
                                  
                                  // Only remove platform name if no other accounts of this platform are selected
                                  const otherAccountsOfSamePlatform = socialAccounts.filter(
                                    acc => acc.platform === account.platform && acc.id !== account.id
                                  )
                                  const hasOtherAccountsSelected = otherAccountsOfSamePlatform.some(
                                    acc => platforms.includes(acc.id)
                                  )
                                  
                                  if (!hasOtherAccountsSelected) {
                                    platforms = platforms.filter(p => p !== account.platform)
                                  }
                                }
                              } else {
                                // Selecting: add the account ID
                                // Remove platform name if present (to migrate from old format)
                                platforms = platforms.filter(p => p !== account.platform)
                                platforms = [...platforms, accountId]
                              }
                              
                              updatePost(index, { platforms })
                            }
                            return (
                              <div 
                                key={account.id} 
                                className={isDisabled ? "cursor-not-allowed opacity-50" : isBlocked ? "cursor-not-allowed" : "cursor-pointer"}
                                title={isTextOnly && platformRequiresMedia && !hasImageGeneration ? tPostTooltips('platformRequiresMedia', { platform: account.platform }) : undefined}
                              >
                                <ConnectedSocialAccount
                                  account={account}
                                  selectable={true}
                                  selected={isSelected}
                                  onSelect={handleToggle}
                                  size="sm"
                                  showConnectedDate={false}
                                  hideAccountInfo={true}
                                  disabled={isDisabled}
                                />
                              </div>
                            )
                          })}
                        </div>

                        <div className="flex items-center gap-2 ml-auto">
                          {/* Generate with AI Button */}
                          <Button
                            size="sm"
                            onClick={() => handleGenerateWithAI(index)}
                            disabled={isBlocked || generatingPostIndex !== null}
                            className="h-8 px-3 text-xs gap-1.5 bg-gray-900 hover:bg-gray-900 dark:bg-palette-orange dark:hover:bg-palette-orange text-white rounded-lg transition-all shadow-none"
                          >
                            {generatingPostIndex === index ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Sparkles className="h-3.5 w-3.5" />
                            )}
                            {generatingPostIndex === index
                              ? tPostLabels('generatingWithAI')
                              : tPostLabels('generateWithAI')}
                          </Button>
                          <Button
                            size="icon"
                            onClick={() => handleClearDecision(index)}
                            disabled={!isAccepted && !isDiscarded}
                            className={`h-8 w-8 rounded-lg transition-all shadow-none hover:bg-gray-500 ${
                              !isAccepted && !isDiscarded
                                ? 'bg-gray-500/50 cursor-not-allowed opacity-50 hover:bg-gray-500/50'
                                : 'bg-gray-500'
                            }`}
                            title={!isAccepted && !isDiscarded ? 'No decision to clear' : tPostTooltips('clearDecision')}
                          >
                            <RotateCcw className="h-4 w-4 text-white" />
                          </Button>
                          <Button
                            size="icon"
                            onClick={() => handleDiscardPost(index)}
                            disabled={isDiscarded}
                            className={`h-8 w-8 rounded-lg transition-all shadow-none hover:bg-red-500 ${
                              isDiscarded
                                ? 'bg-red-500/50 cursor-not-allowed opacity-50 hover:bg-red-500/50'
                                : 'bg-red-500'
                            }`}
                            title={isDiscarded ? tPostTooltips('postDiscarded') : tPostTooltips('discardPost')}
                          >
                            <XCircle className="h-4 w-4 text-white" />
                          </Button>
                          <Button
                            size="icon"
                            onClick={() => handleAcceptPost(index)}
                            disabled={isAccepted}
                            className={`h-8 w-8 rounded-lg transition-all shadow-none hover:bg-green-500 ${
                              isAccepted
                                ? 'bg-green-500/50 cursor-not-allowed opacity-50 hover:bg-green-500/50'
                                : 'bg-green-500'
                            }`}
                            title={isAccepted ? tPostTooltips('postAccepted') : tPostTooltips('acceptPost')}
                          >
                            <CheckCircle2 className="h-4 w-4 text-white" />
                          </Button>
                        </div>
                      </div>

                      {/* Single Column Layout - removed Structure, Format, Theme */}
                      <div className={`${isBlocked ? 'pointer-events-none' : ''}`}>
                        {/* Right Column - now full width */}
                        <div className="space-y-3">
                          {/* STEP 1 — THE IDEA */}
                          
                          {/* Post Focus (Required) */}
                          <div className="space-y-1.5">
                            <label className="text-xs font-bold text-palette-navy dark:text-palette-cream flex items-center gap-1.5">
                              <FileText className="h-3.5 w-3.5" />
                              {tPostLabels('postFocus') || 'Post Focus'}
                              <span className="text-red-500">*</span>
                            </label>
                            {generatingPostIndex === index ? (
                              <div className="min-h-[60px] rounded-md border border-gray-300 dark:border-palette-cream/10 bg-gray-50 dark:bg-palette-dark-lighter p-3 space-y-2">
                                <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded animate-pulse w-full" />
                                <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded animate-pulse w-5/6" />
                                <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded animate-pulse w-4/6" />
                              </div>
                            ) : (
                              <Textarea
                                ref={(el) => {
                                  const key = `${index}-postFocus`
                                  textareaRefs.current.set(key, el)
                                }}
                                defaultValue={post.postFocus || ''}
                                onChange={(e) => {
                                  startTransition(() => {
                                    updatePostDebounced(index, 'postFocus', e.target.value)
                                  })
                                }}
                                placeholder={tPostPlaceholders('postFocus') || 'An insight about how founders misuse AI tools'}
                                className="min-h-[60px] text-xs bg-gray-50 dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 hover:border-gray-400 dark:hover:border-palette-cream/20 focus:border-gray-500 dark:focus:border-palette-cream/20 text-gray-900 dark:text-palette-cream resize-none"
                                disabled={isBlocked}
                                maxLength={500}
                              />
                            )}
                          </div>

                          {/* Goal, Audience, and Voice on the same row */}
                          <div className="space-y-1.5">
                            <div className="flex gap-3">
                              {/* Goal (Required) - replaces Purpose */}
                              <div className="flex items-center gap-3 p-2.5 rounded-lg flex-1 min-w-0">
                                <span className="text-xs font-bold text-palette-navy dark:text-palette-cream whitespace-nowrap min-w-[75px] flex items-center gap-1.5">
                                  <Target className="h-3.5 w-3.5" />
                                  {tPostLabels('goal') || 'Goal'}
                                  <span className="text-red-500">*</span>
                                </span>
                                {generatingPostIndex === index ? (
                                  <div className="flex-1 h-9 rounded-md border border-gray-300 dark:border-palette-cream/10 bg-gray-50 dark:bg-palette-dark-lighter px-3 flex items-center">
                                    <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded animate-pulse w-full" />
                                  </div>
                                ) : (
                                  <Select
                                    value={post.goal || (Array.isArray(post.primaryPurpose) ? post.primaryPurpose[0] || '' : post.primaryPurpose || '')}
                                    onValueChange={(value: string) => updatePost(index, { goal: value })}
                                    disabled={isBlocked}
                                  >
                                    <SelectTrigger className="flex-1 min-w-0 h-9 text-xs bg-gray-50 dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 hover:border-gray-400 dark:hover:border-palette-cream/20 focus:border-gray-500 dark:focus:border-palette-cream/20" disabled={isBlocked}>
                                      <SelectValue placeholder={tPostPlaceholders('selectGoal') || 'Select goal...'} />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {availableGoals.map(goal => (
                                        <SelectItem key={goal} value={goal}>{goal}</SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                )}
                              </div>

                              {/* Audience (Required) - dropdown */}
                              <div className="flex items-center gap-3 p-2.5 rounded-lg flex-1 min-w-0">
                                <span className="text-xs font-bold text-palette-navy dark:text-palette-cream whitespace-nowrap min-w-[75px] flex items-center gap-1.5">
                                  <Users className="h-3.5 w-3.5" />
                                  {tPostLabels('audience')}
                                  <span className="text-red-500">*</span>
                                </span>
                                {generatingPostIndex === index ? (
                                  <div className="flex-1 h-9 rounded-md border border-gray-300 dark:border-palette-cream/10 bg-gray-50 dark:bg-palette-dark-lighter px-3 flex items-center">
                                    <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded animate-pulse w-full" />
                                  </div>
                                ) : (
                                  <Select
                                    value={post.targetAudience && post.targetAudience.length > 0
                                      ? post.targetAudience[0]
                                      : ''}
                                    onValueChange={(value: string) => updatePost(index, { targetAudience: [value] })}
                                    disabled={isBlocked}
                                  >
                                    <SelectTrigger className="flex-1 min-w-0 h-9 text-xs bg-gray-50 dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 hover:border-gray-400 dark:hover:border-palette-cream/20 focus:border-gray-500 dark:focus:border-palette-cream/20" disabled={isBlocked}>
                                      <SelectValue placeholder={tPostPlaceholders('selectAudience') || 'Select audience...'} />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {availableAudiences.map(audience => (
                                        <SelectItem key={audience} value={audience}>{audience}</SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                )}
                              </div>

                              {/* Voice (Required) - replaces Tone */}
                              <div className="flex items-center gap-3 p-2.5 rounded-lg flex-1 min-w-0">
                                <span className="text-xs font-bold text-palette-navy dark:text-palette-cream whitespace-nowrap min-w-[75px] flex items-center gap-1.5">
                                  <MessageSquare className="h-3.5 w-3.5" />
                                  {tPostLabels('voice') || 'Voice'}
                                  <span className="text-red-500">*</span>
                                </span>
                                {generatingPostIndex === index ? (
                                  <div className="flex-1 h-9 rounded-md border border-gray-300 dark:border-palette-cream/10 bg-gray-50 dark:bg-palette-dark-lighter px-3 flex items-center">
                                    <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded animate-pulse w-full" />
                                  </div>
                                ) : (
                                  <Select
                                    value={post.voice || (Array.isArray(post.toneOfVoice) ? post.toneOfVoice[0] || '' : post.toneOfVoice || '')}
                                    onValueChange={(value: string) => updatePost(index, { voice: value })}
                                    disabled={isBlocked}
                                  >
                                    <SelectTrigger className="flex-1 min-w-0 h-9 text-xs bg-gray-50 dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 hover:border-gray-400 dark:hover:border-palette-cream/20 focus:border-gray-500 dark:focus:border-palette-cream/20" disabled={isBlocked}>
                                      <SelectValue placeholder={tPostPlaceholders('selectVoice') || 'Select voice...'} />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {availableVoices.map(voice => (
                                        <SelectItem key={voice} value={voice}>{voice}</SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                )}
                              </div>
                            </div>

                          </div>

                          {/* STEP 2 — HOW IT SHOULD SOUND */}
                        </div>
                      </div>

                      {/* Additional Instructions - Above the line */}
                      <div className={`mt-4 ${isBlocked ? 'pointer-events-none opacity-50' : ''}`}>
                        <div className="mb-1.5">
                          <label className="text-xs font-semibold text-palette-navy dark:text-palette-cream flex items-center gap-1.5">
                            <Sparkles className="h-3.5 w-3.5" />
                            {tPostLabels('additionalInstructions') || 'Additional Instructions'}
                          </label>
                        </div>
                        <Textarea
                          key={`${index}-additionalInstructions`}
                          ref={(el) => {
                            const key = `${index}-additionalInstructions`
                            textareaRefs.current.set(key, el)
                          }}
                          defaultValue={post.additionalInstructions || ''}
                          onChange={(e) => {
                            startTransition(() => {
                              updatePostDebounced(index, 'additionalInstructions', e.target.value)
                            })
                          }}
                          placeholder={tPostPlaceholders('additionalInstructionsPlaceholder') || 'Add specific instructions for this post...'}
                          disabled={isBlocked}
                          className="min-h-[80px] text-xs bg-gray-50 dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 hover:border-gray-400 dark:hover:border-palette-cream/20 focus:border-gray-500 dark:focus:border-palette-cream/20 text-gray-900 dark:text-palette-cream placeholder:text-gray-500 dark:placeholder:text-gray-400 resize-none"
                        />
                      </div>

                      {/* Image & Platform Options - Below the line */}
                      <div className={`mt-4 pt-4 border-t border-gray-100 dark:border-palette-cream/10 ${isBlocked ? 'pointer-events-none opacity-50' : ''}`}>
                        {/* Generate Image Toggle */}
                        <div className="flex items-center justify-between p-2.5 bg-gray-50 dark:bg-gray-800/50 rounded-lg">
                          <div className="flex items-center gap-2">
                            <ImageIcon className="h-4 w-4 text-palette-orange" />
                            <p className="text-xs font-medium text-palette-navy dark:text-palette-cream">
                              {tPostLabels('generateImage') || 'Generate attached image'}
                            </p>
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Info className="h-3.5 w-3.5 text-gray-400 dark:text-palette-cream/50 cursor-help" />
                                </TooltipTrigger>
                                <TooltipContent side="top" className="max-w-[250px]">
                                  <p className="text-xs">{tPostLabels('generateImageTooltip') || 'AI will create a custom image using your Brand DNA (colors, typography, brand name) along with the post content and any additional image instructions'}</p>
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          </div>
                          <Switch
                            checked={post.includeImage || false}
                            onCheckedChange={(checked) => {
                              // Clear any pending debounce timers to prevent race conditions
                              const additionalTimerKey = `${index}-additionalInstructions`
                              const imageTimerKey = `${index}-imageInstructions`
                              const existingAdditionalTimer = textFieldDebounceTimers.current.get(additionalTimerKey)
                              const existingImageTimer = textFieldDebounceTimers.current.get(imageTimerKey)
                              if (existingAdditionalTimer) {
                                clearTimeout(existingAdditionalTimer)
                                textFieldDebounceTimers.current.delete(additionalTimerKey)
                              }
                              if (existingImageTimer) {
                                clearTimeout(existingImageTimer)
                                textFieldDebounceTimers.current.delete(imageTimerKey)
                              }

                              // Preserve current textarea values before toggling
                              const additionalKey = `${index}-additionalInstructions`
                              const imageKey = `${index}-imageInstructions`
                              const additionalTextarea = textareaRefs.current.get(additionalKey)
                              const imageTextarea = textareaRefs.current.get(imageKey)

                              // Get current values from textareas (they may have unsaved changes)
                              const currentAdditional = additionalTextarea?.value ?? localTextValuesRef.current.get(additionalKey) ?? post.additionalInstructions ?? ''
                              const currentImage = imageTextarea?.value ?? localTextValuesRef.current.get(imageKey) ?? post.imageInstructions ?? ''

                              // Save to local refs
                              localTextValuesRef.current.set(additionalKey, currentAdditional)
                              localTextValuesRef.current.set(imageKey, currentImage)

                              // Update post with preserved values and toggled includeImage
                              updatePost(index, {
                                includeImage: checked,
                                additionalInstructions: currentAdditional,
                                imageInstructions: currentImage
                              })
                            }}
                            disabled={isBlocked}
                          />
                        </div>

                        {/* Image Instructions - only show when image toggle is enabled */}
                        {post.includeImage && (
                          <div className="mt-3">
                            <label className="text-xs font-medium text-palette-navy dark:text-palette-cream flex items-center gap-1.5 mb-1.5">
                              <ImageIcon className="h-3.5 w-3.5" />
                              {tPostLabels('imageInstructions') || 'Image Instructions'}
                            </label>
                            <Textarea
                              key={`${index}-imageInstructions`}
                              ref={(el) => {
                                const key = `${index}-imageInstructions`
                                textareaRefs.current.set(key, el)
                              }}
                              defaultValue={post.imageInstructions || ''}
                              onChange={(e) => {
                                startTransition(() => {
                                  updatePostDebounced(index, 'imageInstructions', e.target.value)
                                })
                              }}
                              placeholder={tPostPlaceholders('imageInstructionsPlaceholder') || 'Add specific instructions for the image...'}
                              disabled={isBlocked}
                              className="min-h-[80px] text-xs bg-gray-50 dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 hover:border-gray-400 dark:hover:border-palette-cream/20 focus:border-gray-500 dark:focus:border-palette-cream/20 text-gray-900 dark:text-palette-cream placeholder:text-gray-500 dark:placeholder:text-gray-400 resize-none"
                            />
                          </div>
                        )}

                      </div>
                    </CardContent>
                  </Card>
                );
              })}

              {/* Fixed Action Button for Post View */}
              {areAllPostsResolved() && hasAcceptedPosts() && (
                <FixedActionButton
                  onClick={approveAndGenerate}
                  disabled={saving || !plan || plan.posts.length === 0 || !isPlanValid()}
                  loading={saving}
                  icon={<CheckCheck className="h-6 w-6" />}
                  title={
                    !isPlanValid()
                      ? (getPlanValidationError() || "Please fill in all required fields for accepted posts")
                      : tActions('approvePlanTitle')
                  }
                >
                  {saving ? tActions('processing') : `${tActions('approvePlan')} (${plan?.posts.filter((_, idx) => postDecisions.get(idx) === 'accept').length || 0})`}
                </FixedActionButton>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Calendar View - full width and height */}
      {currentView === 'calendar' && (
        <div className="w-full h-full pr-4 py-4">
          <FullCalendar
            posts={scheduledPosts.filter(p => p.workspaceId === workspaceId && p.campaignId !== campaignId && p.status !== 'draft')}
            draftPosts={plannedPostsForCalendar}
            campaigns={campaigns.filter(c => c.workspaceId === workspaceId)}
            socialAccounts={socialAccounts}
            currentCampaignId={campaignId}
            locale={locale}
            readOnly={true}
            initialDate={plannedPostsForCalendar[0]?.scheduledFor || new Date()}
            t={{
              viewModes: {
                month: tCalendarPage('viewModes.month'),
                week: tCalendarPage('viewModes.week'),
              },
              aggregationMode: {
                aggregated: tCalendarPage('aggregationMode.aggregated'),
                publications: tCalendarPage('aggregationMode.publications'),
              },
              weekOf: tCalendarPage('weekOf'),
              legend: {
                status: tCalendarPage('legend.status'),
                platforms: tCalendarPage('legend.platforms'),
              },
              status: {
                published: tCalendarPage('status.published'),
                failed: tCalendarPage('status.failed'),
                scheduled: tCalendarPage('status.scheduled'),
              },
              platforms: {
                x: tCalendarPage('platforms.x'),
                linkedin: tCalendarPage('platforms.linkedin'),
                facebook: tCalendarPage('platforms.facebook'),
                threads: tCalendarPage('platforms.threads'),
                youtube: tCalendarPage('platforms.youtube'),
                instagram: tCalendarPage('platforms.instagram'),
                tiktok: tCalendarPage('platforms.tiktok'),
                pinterest: tCalendarPage('platforms.pinterest'),
              },
              clickToHide: tCalendarPage('clickToHide'),
              clickToShow: tCalendarPage('clickToShow'),
              toasts: {
                cannotReschedulePast: tCalendarPage('toasts.cannotReschedulePast'),
                postRescheduled: tCalendarPage('toasts.postRescheduled'),
                failedToReschedule: tCalendarPage('toasts.failedToReschedule'),
              },
              months: {
                january: tCalendarPage('months.january'),
                february: tCalendarPage('months.february'),
                march: tCalendarPage('months.march'),
                april: tCalendarPage('months.april'),
                may: tCalendarPage('months.may'),
                june: tCalendarPage('months.june'),
                july: tCalendarPage('months.july'),
                august: tCalendarPage('months.august'),
                september: tCalendarPage('months.september'),
                october: tCalendarPage('months.october'),
                november: tCalendarPage('months.november'),
                december: tCalendarPage('months.december'),
              },
              daysOfWeek: {
                monday: tCalendarPage('daysOfWeek.monday'),
                tuesday: tCalendarPage('daysOfWeek.tuesday'),
                wednesday: tCalendarPage('daysOfWeek.wednesday'),
                thursday: tCalendarPage('daysOfWeek.thursday'),
                friday: tCalendarPage('daysOfWeek.friday'),
                saturday: tCalendarPage('daysOfWeek.saturday'),
                sunday: tCalendarPage('daysOfWeek.sunday'),
              },
              scheduled: t('calendar.scheduled'),
              pendingReview: t('calendar.pendingReview'),
            } as FullCalendarTranslations}
            onPostClick={(p) => {
              // Find the post index if it's a planned post
              const match = p.id.match(/^planned-(\d+)/)
              if (match) {
                const idx = parseInt(match[1], 10)
                setSelectedPostIndex(idx)
                setCurrentView('post')
              } else {
                // For scheduled posts, show the post details modal
                setSelectedPostForPreview(p)
              }
            }}
          />
        </div>
      )}

      {/* Generating Plan Modal */}
      <CampaignGenerationOverlay
        open={generatingPlan}
        totalPosts={1}
        currentCount={0}
        title={tLoaders('generatingCampaignPlan')}
        message={tLoaders('generatingCampaignPlanMessage')}
      />

      {/* Unsaved Changes Warning Dialog */}
      <AlertDialog open={showUnsavedChangesDialog} onOpenChange={setShowUnsavedChangesDialog}>
        <AlertDialogContent className="bg-white dark:bg-palette-dark-lighter border-gray-200 dark:border-palette-cream/10">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-palette-navy dark:text-palette-cream">Unsaved Changes</AlertDialogTitle>
            <AlertDialogDescription className="text-gray-600 dark:text-palette-cream/70">
              You have unsaved changes to your campaign plan. Would you like to save them before leaving?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={handleDiscardAndNavigate} className="border-gray-200 dark:border-palette-cream/20 dark:bg-transparent dark:text-palette-cream dark:hover:bg-palette-cream/10">
              Discard Changes
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleSaveAndNavigate} className="bg-palette-navy dark:bg-palette-orange text-white">
              Save Changes
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bulk Action Confirmation Dialog */}
      <BulkActionConfirmationDialog
        open={bulkActionDialog.open}
        onOpenChange={(open) => setBulkActionDialog({ ...bulkActionDialog, open })}
        onConfirm={bulkActionDialog.action === 'approve' ? confirmApproveAll : bulkActionDialog.action === 'discard' ? confirmDiscardAll : confirmClearAll}
        action={bulkActionDialog.action}
        count={bulkActionDialog.count}
      />

      {/* Post Details Modal for scheduled posts */}
      {selectedPostForPreview && (
        <PostDetailsModal
          post={selectedPostForPreview}
          campaign={campaigns.find(c => c.id === selectedPostForPreview.campaignId)}
          socialAccounts={socialAccounts}
          open={!!selectedPostForPreview}
          onOpenChange={(open) => {
            if (!open) {
              setSelectedPostForPreview(null)
            }
          }}
        />
      )}
    </div>
  )
}

