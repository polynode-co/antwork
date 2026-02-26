// Database types for Antwork hierarchy

export interface PostMetrics {
  likes: number;
  comments: number;
  shares: number;        // reposts/retweets/reshares
  impressions: number;   // views
  saves?: number;        // Instagram
  clicks?: number;       // LinkedIn
  bookmarks?: number;    // X
  reach?: number;        // Facebook/Instagram
}

export interface PlatformMetrics {
  metrics: PostMetrics;
  fetchedAt: Date;
  platformPostId: string;
}

export interface PlatformError {
  status: 'failed';
  statusCode?: number;
  errorMessage: string;
  actionableAdvice: string;
}

export interface PlatformSuccess {
  status: 'success';
  postId?: string;
  publishedUrl?: string;
  // Account-specific publish results when multiple accounts from same platform publish
  // Key is account ID, value is the publish result for that account
  accountResults?: {
    [accountId: string]: {
      postId?: string;
      publishedUrl?: string;
    };
  };
}

export interface User {
  id: string;
  email: string;
  displayName: string;
  photoURL?: string;
  createdAt: Date;
  updatedAt: Date;
  subscriptionStatus: 'active' | 'trialing' | 'canceled' | 'past_due';
  stripeCustomerId?: string;
}

export interface BrandingColors {
  primary?: string;
  secondary?: string;
  accent?: string;
  background?: string;
  textPrimary?: string;
  textSecondary?: string;
}

export interface BrandingFont {
  family: string;
}

export interface BrandingTypography {
  fontFamilies?: {
    primary?: string;
    heading?: string;
    code?: string;
  };
}

export interface BrandingInfo {
  logo?: string;
  colors?: BrandingColors;
  fonts?: BrandingFont[];
  typography?: BrandingTypography;
}

// Bilingual content types for AI-extracted fields
// Supports both legacy (string/string[]) and new bilingual format
export interface BilingualStringArray {
  en: string[];
  es: string[];
}

export interface BilingualString {
  en: string;
  es: string;
}

// Type guard to check if a value is bilingual
export function isBilingualStringArray(value: string[] | BilingualStringArray | undefined): value is BilingualStringArray {
  return value !== undefined && typeof value === 'object' && !Array.isArray(value) && 'en' in value && 'es' in value;
}

export function isBilingualString(value: string | BilingualString | undefined): value is BilingualString {
  return value !== undefined && typeof value === 'object' && 'en' in value && 'es' in value;
}

// Helper to resolve bilingual value to current locale
export function resolveBilingualArray(value: string[] | BilingualStringArray | undefined, locale: string): string[] {
  if (!value) return [];
  if (Array.isArray(value)) return value; // Legacy format
  // Bilingual format - return the appropriate language, fallback to English
  const lang = locale === 'es' ? 'es' : 'en';
  return value[lang] || value.en || [];
}

export function resolveBilingualString(value: string | BilingualString | undefined, locale: string): string {
  if (!value) return '';
  if (typeof value === 'string') return value; // Legacy format
  // Bilingual format - return the appropriate language, fallback to English
  const lang = locale === 'es' ? 'es' : 'en';
  return value[lang] || value.en || '';
}

// Content Guidelines structure
export interface ContentGuidelines {
  // Content strategy
  keyMessages?: string;
  contentThemes?: string;
  additionalGuidance?: string | BilingualString; // Catch-all field for additional brand guidance - supports bilingual
  doNotMention?: string; // @deprecated - Use additionalGuidance instead. Kept for backward compatibility with existing data.
  mainGoals?: string[] | BilingualStringArray; // Main goals for social media content - supports bilingual
  toneOfVoice?: string[] | BilingualStringArray; // Brand tone of voice - supports bilingual
  targetAudience?: string[] | BilingualStringArray; // Target audience segments - supports bilingual

  // Content format preferences
  formats?: string[]; // e.g., ['Image', 'Video', 'Carousel', 'Story', 'Reel']
  length?: string; // e.g., 'Short', 'Medium', 'Long'
  postingFrequency?: string; // e.g., 'Daily', 'Weekly', 'Bi-weekly'
  includeHashtags?: string; // e.g., 'always', 'sometimes', 'never'
  includeEmojis?: string; // e.g., 'always', 'sometimes', 'never'
  contentPurpose?: string[]; // e.g., ['Educate', 'Entertain', 'Inspire', 'Promote']
  postStructure?: string[]; // e.g., ['Hook', 'Body', 'CTA']

  // Default content generation preferences
  optimizeByPlatform?: boolean; // If true, AI will generate platform-specific content

  // Default language for AI-generated content
  language?: string; // Language code from SUPPORTED_LANGUAGES (e.g., 'en', 'es', 'fr')
}

// Page indexing status for Vertex AI datastore
export interface PageStatus {
  url: string;
  status: 'indexed' | 'not_in_index' | 'error';
  lastUpdated?: Date;
  error?: string;
}

// Brand Identity block - simplified to only extracted fields
export interface BrandIdentity {
  website?: string;
  brandName?: string;
  branding?: BrandingInfo; // Logo, colors, fonts, typography
}

// Brand DNA - simplified structure
export interface BrandDNA {
  workspaceId: string;
  brandIdentity?: BrandIdentity;
  contentGuidelines?: ContentGuidelines;

  // Extraction status tracking (for Cloud Tasks-based extraction)
  extractionStatus?: 'queued' | 'extracting' | 'extracting_guidelines' | 'retrying' | 'completed' | 'failed';
  extractionAttempt?: number;
  extractionStartedAt?: Date;
  extractionCompletedAt?: Date;
  extractionError?: string;
  extractionTaskName?: string;

  updatedAt?: Date;
  createdAt?: Date;
}


// Brand Extraction Status
export interface BrandExtraction {
  workspaceId: string;
  website: string;
  status: 'pending' | 'in_progress' | 'completed' | 'failed';
  createdAt: Date;
  updatedAt: Date;
  startedAt?: Date;
  completedAt?: Date;
  userId: string;
  error?: string;
  progress?: number;
  message?: string;
  data?: {
    branding?: BrandingInfo;
    brandData?: {
      brandName?: string;
      tagline?: string;
      website?: string;
    };
  };
}

export type WorkspaceRole = 'owner' | 'admin' | 'member';

export interface WorkspaceMember {
  userId: string;
  role: WorkspaceRole;
  addedAt: Date;
  addedBy: string; // User ID who added this member
}

// Vertex AI Search configuration for brand website indexing and RAG
export interface SearchConfig {
  dataStoreId: string;          // Discovery Engine Data Store ID
  engineId?: string;             // Search Engine/App ID (optional - not created by default)
  status: 'not_configured' | 'provisioning' | 'verification_pending' | 'indexing' | 'active' | 'failed';
  domain: string;                // The verified domain
  pageLimit?: number;            // Maximum number of pages that can be indexed based on subscription plan
  indexedPagesCount?: number;    // Current number of indexed pages
  createdAt: Date;
  updatedAt: Date;
  error?: string;                // Error message if status is 'failed'
  lastVerificationCheck?: Date;  // Last time we checked verification status
  // Track sitemaps added via UI (backup for GCP API listing issues)
  sitemaps?: string[];           // Array of sitemap URIs
}

export interface Workspace {
  id: string;
  name: string;
  description?: string;
  ownerId: string; // User ID who owns this workspace
  members: string[]; // Array of user IDs who are members (kept for backward compatibility and Firestore queries)
  memberDetails?: WorkspaceMember[]; // Detailed member information with roles
  createdAt: Date;
  updatedAt: Date;
  // Soft-delete fields
  deletedAt?: Date;       // When soft-delete was initiated
  deletedBy?: string;     // userId who deleted
  purgeAfter?: Date;      // deletedAt + 30 days — hard-delete deadline
  isActive?: boolean;     // false = soft-deleted (undefined/true = active, backward-compatible)
  settings: {
    allowMemberInvites: boolean;
    socialMediaConnections: {
      x?: boolean;
      linkedin?: boolean;
      facebook?: boolean;
      threads?: boolean;
      youtube?: boolean;
      instagram?: boolean;
      tiktok?: boolean;
      pinterest?: boolean;
    };
    // Selected social accounts for posting (account IDs from social_accounts collection)
    selectedSocialAccounts?: {
      linkedin?: string[]; // Array of LinkedIn account IDs to post from
      x?: string[];
      facebook?: string[];
      threads?: string[];
      youtube?: string[];
      instagram?: string[];
      tiktok?: string[];
      pinterest?: string[];
    };
    defaultPostingSchedule?: {
      timezone: string;
      preferredTimes: string[]; // Array of time strings like "09:00", "18:00"
    };
  };
  // Vertex AI Search configuration for RAG-powered content generation
  searchConfig?: SearchConfig;
}

export type InvitationStatus = 'pending' | 'accepted' | 'declined' | 'expired';

export interface WorkspaceInvitation {
  id: string;
  workspaceId: string;
  workspaceName: string;
  invitedEmail: string;
  invitedBy: string; // User ID who sent the invitation
  invitedByName: string;
  invitedByEmail: string;
  role: WorkspaceRole;
  status: InvitationStatus;
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date;
  acceptedAt?: Date;
  declinedAt?: Date;
}

export interface Campaign {
  id: string;
  name: string;
  description?: string;
  workspaceId: string; // Reference to workspace
  ownerId: string; // User ID who owns this campaign
  members: string[]; // Array of user IDs who are members
  startDate: Date; // Campaign start date
  endDate: Date; // Campaign end date
  postFrequency: 'daily' | 'weekly' | 'bi-weekly' | 'monthly' | 'custom'; // How often to post
  createdAt: Date;
  updatedAt: Date;
  status: 'planning' | 'in_review' | 'scheduled' | 'running' | 'completed';
  reviewCompletedAt?: Date; // Timestamp when campaign review was completed (prevents returning to review page)
  // Plan generation status for background processing
  planGenerationStatus?: 'pending' | 'generating' | 'completed' | 'failed';
  planGenerationError?: string; // Error message if plan generation failed
  // Post generation status for background processing (from plan approval)
  postGenerationStatus?: 'idle' | 'pending' | 'generating' | 'completed' | 'failed';
  postGenerationError?: string; // Error message if post generation failed
  postGenerationProgress?: { current: number; total: number }; // Progress tracking
  // Explicit context cache for batch generation (Vertex AI cached content resource name)
  contextCacheName?: string;
  settings: {
    targetAudience?: string;
    contentTheme?: string;
    preferredHour?: number; // Preferred hour for posting (0-23)
    preferredMinute?: number; // Preferred minute for posting (0-59)
    customSchedule?: {
      days: string[]; // ['monday', 'tuesday', etc.]
      times: string[]; // ['09:00', '18:00']
    };
    // Content Guidelines fields
    keyMessages?: string;
    additionalGuidance?: string; // Catch-all for brand guidance not captured in other fields
    doNotMention?: string; // @deprecated - Use additionalGuidance instead. Kept for backward compatibility.
    toneOfVoice?: string[];
    contentPurpose?: string[];
    postStructure?: string[];
    contentFormats?: string[];
    contentLength?: string;
    optimizeByPlatform?: boolean; // If true, AI will generate platform-specific guidelines
    platformGuidelines?: Record<string, {
      toneOfVoice?: string[];
      postStructure?: string[];
      contentLength?: string;
      contentFormats?: string[];
      includeHashtags?: string;
      includeEmojis?: string;
    }>; // Platform-specific guidelines keyed by platform name
    postingFrequency?: string;
    includeHashtags?: string;
    includeEmojis?: string;
    // Demographics fields
    ageRange?: string[];
    gender?: string;
    location?: string[];
    incomeLevel?: string;
    businessType?: string;
    // Platform settings
    platforms?: string[];
    // Content generation language
    language?: string; // Language code for AI content generation (e.g., 'en', 'es', 'fr')
    brief?: string;
    goals?: string[];
  };
}

// V2: Topic stored in campaign_plans document
export interface CampaignTopic {
  id: string;
  title: string;
  description: string;
  contentType: string;
  suggestedPlatforms: string[];
  suggestedGoal: string;
  suggestedVoice: string;
  tags: string[];
  dataSource?: string;
  status: 'pending' | 'accepted' | 'rejected';
  scheduledFor?: string;
  suggestedTime?: string;
}

export interface WorkspaceTopic {
  id: string;
  workspaceId: string;
  campaignId?: string | null;
  title: string;
  description: string;
  contentType: string;
  suggestedPlatforms: string[];
  suggestedGoal: string;
  suggestedVoice: string;
  tags: string[];
  dataSource?: string;
  status: 'idea' | 'ready' | 'used' | 'archived';
  source: 'campaign' | 'manual' | 'ai-brainstorm';
  postIds?: string[];
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ScheduledPost {
  id: string;
  workspaceId: string; // Reference to workspace
  campaignId: string | null; // Reference to campaign (optional)
  ownerId: string; // User ID who owns this post
  content: {
    text: string;
    hashtags?: string[];
    mentions?: string[];
    mediaUrls?: string[];
  };
  scheduledFor: Date;
  platforms: ('x' | 'linkedin' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'tiktok' | 'pinterest')[];
  status: 'draft' | 'scheduled' | 'published' | 'failed';
  // Platform-specific text optimizations (when optimizePerPlatform is enabled)
  // Key is platform name (e.g., 'x', 'linkedin'), value is optimized text for that platform
  platformTexts?: Record<string, string>;
  // Whether this post has platform-specific content optimizations
  optimizePerPlatform?: boolean;
  cloudTaskName?: string; // Cloud Tasks task name for cancellation (deprecated - use cloudTaskNames)
  cloudTaskNames?: { [platform: string]: string }; // Cloud Tasks task names per platform
  createdAt: Date;
  updatedAt: Date;
  createdBy: string; // User ID who created this post
  updatedBy: string; // User ID who last updated this post
  publishedAt?: Date;
  errorMessage?: string;
  // Planning labels from campaign plan
  primaryPurpose?: string; // e.g., "Attract more leads", "Educate", etc. (legacy)
  postStructure?: string; // e.g., "Hook → Value → CTA"
  theme?: string; // e.g., "Product Education"
  toneOfVoice?: string; // e.g., "Professional" (legacy, use voice instead)
  postFocus?: string; // Free text (1-2 sentences) describing the post focus
  planPostNumber?: number | null;
  topicId?: string | null;
  topicTitle?: string | null; // Post number from campaign plan (1-based) to maintain consistency with plan page
  // New planning labels
  goal?: string; // e.g., "Educate", "Entertain", "Start a conversation"
  voice?: string; // e.g., "Expert", "Casual", "Bold / opinionated"
  targetAudience?: string; // Target audience segment for this post
  // Per-platform publishing status
  platformStatus?: {
    x?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    linkedin?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    facebook?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    threads?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    youtube?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    instagram?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    tiktok?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    pinterest?: 'success' | 'failed' | PlatformError | PlatformSuccess;
  };
  // Per-platform engagement metrics (likes, comments, shares, impressions)
  platformMetrics?: {
    x?: PlatformMetrics;
    linkedin?: PlatformMetrics;
    facebook?: PlatformMetrics;
    instagram?: PlatformMetrics;
    threads?: PlatformMetrics;
    youtube?: PlatformMetrics;
    tiktok?: PlatformMetrics;
    pinterest?: PlatformMetrics;
  };
  metricsUpdatedAt?: Date;
  // Platform-specific metadata (e.g., Pinterest board IDs per account)
  platformMetadata?: {
    [accountId: string]: {
      boardId?: string; // For Pinterest accounts
      [key: string]: unknown; // Allow other platform-specific metadata
    };
  };
}

export interface SocialAccount {
  id: string;
  workspaceId: string; // Workspace ID this account belongs to
  ownerId: string; // User ID who owns this account
  platform: 'x' | 'linkedin' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'tiktok' | 'pinterest';
  accountId: string; // Platform-specific account ID (Page ID for Facebook, Instagram User ID, etc.)
  accountName: string; // Display name on the platform
  accountHandle: string; // @username or handle
  accountType?: 'personal' | 'organization' | 'page'; // Type of account (for LinkedIn, Facebook, etc.)
  profileImageUrl?: string;
  isActive: boolean;
  connectedAt: Date;
  lastSyncAt?: Date;
  accessToken?: string; // Encrypted
  refreshToken?: string; // Encrypted
  expiresAt?: Date;
  tokenHealthStatus?: 'healthy' | 'expiring_soon' | 'expired' | 'needs_reconnection'; // Token health status
  lastHealthCheckAt?: Date; // Last time token health was validated
  webhookUrl?: string; // Webhook URL for platforms that support webhooks
  loginType?: 'instagram_business_login' | 'facebook_login'; // Login method used (for Instagram: Business Login vs Facebook Login)
  facebookPageId?: string; // Facebook Page ID (for Instagram accounts connected via Facebook)
  facebookPageName?: string; // Facebook Page name (for Instagram accounts connected via Facebook)
  mainAccessToken?: string; // Main access token (for Instagram accounts connected via Facebook Pages)
  appScopedUserId?: string; // App-scoped user ID (for Facebook/Instagram/Threads data deletion matching)
  // Voice profile (inline — lives with the account, no separate collection)
  voiceProfileStatus?: 'pending' | 'fetching' | 'analyzing' | 'completed' | 'failed';
  voiceAnalysis?: {
    toneDescriptors: string[];
    writingStyle: string;
    vocabularyLevel: string;
    sentenceStructure: string;
    emojiUsage: string;
    hashtagStyle: string;
    ctaPatterns: string;
    contentThemes: string[];
    examplePhrases: string[];
    uniqueMannerisms: string;
  };
  voicePostCount?: number;
  lastVoiceSyncAt?: Date;
  voiceGenerationStartedAt?: Date;
}

// In-memory type for fetched posts used during voice analysis
export interface PlatformPost {
  id: string;
  workspaceId: string;
  socialAccountId: string;
  platform: SocialAccount['platform'];
  platformPostId: string;
  text: string;
  mediaType?: 'text' | 'image' | 'video' | 'carousel' | 'reel';
  engagementMetrics?: { likes?: number; comments?: number; shares?: number; views?: number };
  publishedAt: Date;
  fetchedAt: Date;
  permalink?: string;
}

// VoiceProfile is now stored inline on SocialAccount (voiceAnalysis field).
// This type alias is kept for backward compatibility with code that references it.
export type VoiceProfile = Pick<SocialAccount,
  'platform' | 'accountName' | 'accountHandle' | 'voiceAnalysis' | 'voicePostCount' | 'lastVoiceSyncAt'
> & { id: string };

// Helper types for creating new documents
export interface CreateWorkspaceData {
  name: string;
  description?: string;
  settings?: Partial<Workspace['settings']>;
}

export interface CreateInvitationData {
  workspaceId: string;
  invitedEmail: string;
  role: WorkspaceRole;
}

export interface CreateCampaignData {
  name: string;
  description?: string;
  workspaceId: string;
  startDate: Date;
  endDate: Date;
  postFrequency: Campaign['postFrequency'];
  settings?: Partial<Campaign['settings']>;
}

export interface CreateScheduledPostData {
  workspaceId: string;
  campaignId: string | null;
  content: ScheduledPost['content'];
  scheduledFor: Date;
  platforms: ScheduledPost['platforms'];
}

// Query result types
export interface WorkspaceWithCampaigns extends Workspace {
  campaigns: Campaign[];
}

export interface CampaignWithPosts extends Campaign {
  scheduledPosts: ScheduledPost[];
}

// Hierarchy query types
export interface UserHierarchy {
  user: User;
  workspaces: WorkspaceWithCampaigns[];
}

export interface WorkspaceHierarchy {
  workspace: Workspace;
  campaigns: CampaignWithPosts[];
}

export interface BrandExtractionJob {
  id: string
  workspaceId: string
  website: string
  status: 'pending' | 'processing' | 'completed' | 'failed'
  extractedData?: {
    branding?: unknown
    brandData?: unknown
    targetAudience?: unknown
  }
  errors?: {
    branding?: string
    brandData?: string
    targetAudience?: string
  }
  createdAt: Date | { toDate: () => Date } | { seconds: number; nanoseconds: number }
  updatedAt?: Date | { toDate: () => Date } | { seconds: number; nanoseconds: number }
  completedAt?: Date | { toDate: () => Date } | { seconds: number; nanoseconds: number }
}

// Chat message citation interface
export interface ChatCitation {
  index: number
  uri: string
  title?: string
}

// Chat message interface for AI chat history
export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  reasoning?: string // AI reasoning/explanation for the suggested change (displayed in chat, not applied to post)
  imageUrl?: string // For image generation results
  mode?: 'text' | 'image' // Track what mode was used
  mentionedPages?: string[] // URLs of pages mentioned for context
  citations?: ChatCitation[] // Grounding citations from Gemini
  status?: 'accepted' | 'discarded' | null // Track if the suggestion was accepted or discarded
}

// Agent Conversation types - multi-conversation chat persistence
export interface AgentConversationMessage {
  role: 'user' | 'assistant'
  content: string
  toolCalls?: string[]
  draftPost?: {
    text: string
    platforms: string[]
    hashtags: string[]
    goal: string | null
    status: 'preview' | 'saving' | 'saved' | 'applied'
    action?: 'draft' | 'schedule' | 'publish_now'
    scheduledFor?: string
    savedPostId?: string
    savedAction?: 'draft' | 'schedule' | 'publish_now'
  }
  imagePreview?: {
    url?: string
    mimeType: string
    status: 'preview' | 'saving' | 'saved'
    savedUrl?: string
  }
  contentPlan?: {
    days: number
    startDate: string
    theme?: string
    platforms: string[]
    plan: Array<{
      date: string
      time: string
      topic: string
      postFocus: string
      goal: string
      voice: string
      platforms: string[]
      enabled: boolean
    }>
    status: 'preview' | 'executing' | 'executed' | 'rejected'
    createdCount?: number
  }
  attachments?: Array<{ url: string; name: string; mimeType: string }>
}

export interface AgentConversation {
  id: string
  workspaceId: string
  userId: string
  title: string
  messages: AgentConversationMessage[]
  createdAt: Date
  updatedAt: Date
}

// AI Chat History interface - 1:1 relationship with posts
export interface AIChatHistory {
  id: string
  workspaceId: string
  postId: string // Always required - chat is 1:1 with posts
  userId: string // Creator of the chat
  messages: ChatMessage[] // Array of messages
  createdAt: Date
  updatedAt: Date
}
