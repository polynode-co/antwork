// Database types for Antwork hierarchy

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

// Target Audience fields - stored individually for better queryability
export interface TargetAudience {
  // Text-based first question
  targetAudience?: string; // Description of the target audience
  
  // Demographics
  ageRange?: string[];
  gender?: string; // 'male' | 'female' | 'both'
  location?: string[];
  incomeLevel?: string; // 'under-25k' | '25k-50k' | '50k-75k' | '75k-100k' | '100k-150k' | '150k-200k' | '200k-plus' | 'varies'
  businessType?: string; // 'b2c' | 'b2b' | 'b2b2c' | 'both' | 'neither'
  
  // Psychographics
  interests?: string[];
  lifestyle?: string[];
  
  // Pain Points & Goals
  painPoints?: string;
  goals?: string;
  
  // Behavior & Habits
  buyingMotivations?: string[];
  
  // Digital Behavior
  favoritePlatforms?: string[];
}

// Content Guidelines structure
export interface ContentGuidelines {
  // Content strategy
  keyMessages?: string;
  contentThemes?: string;
  doNotMention?: string;
  toneOfVoice?: string[]; // Brand tone of voice (moved from BrandIdentity) - array like other chip-based fields
  
  // Content format preferences
  formats?: string[]; // e.g., ['Image', 'Video', 'Carousel', 'Story', 'Reel']
  length?: string; // e.g., 'Short', 'Medium', 'Long'
  postingFrequency?: string; // e.g., 'Daily', 'Weekly', 'Bi-weekly'
  includeHashtags?: string; // e.g., 'always', 'sometimes', 'never'
  contentPurpose?: string[]; // e.g., ['Educate', 'Entertain', 'Inspire', 'Promote']
  postStructure?: string[]; // e.g., ['Hook', 'Body', 'CTA']
}

// Products & Services structure
export interface ProductService {
  name: string;
  description: string;
  keyFeatures?: string[];
  benefits?: string[];
  pricing?: string;
}

// Case Study structure
export interface CaseStudy {
  customerName: string;
  industry: string;
  problem: string;
  solution: string;
  results: string; // Should include metrics
}

// Metric structure
export interface BusinessMetric {
  description: string; // e.g., "40% cost reduction", "10,000+ customers"
}

// Recent News structure
export interface RecentNews {
  date: string;
  headline: string;
  details: string;
}

// Content Asset structure
export interface ContentAsset {
  type: 'blog' | 'whitepaper' | 'video' | 'testimonial' | 'report' | 'other';
  title: string;
  url?: string;
  summary: string;
}

// Brand Identity block - all brand identity related fields
export interface BrandIdentity {
  website?: string;
  selectedPages?: string[]; // URLs of pages selected during onboarding for Vertex AI indexing
  discoverablePages?: Array<{url: string; title?: string; description?: string}>; // Full list of pages discovered from website
  brandName?: string;
  brandType?: 'personal' | 'business';
  industry?: string;
  tagline?: string;
  mission?: string;
  values?: string[]; // Array of core values
  tone?: string; // Brand tone (short form)
  energy?: string; // Brand energy (short form)
  competitiveDifferentiators?: string;
  branding?: BrandingInfo; // Logo, colors, fonts, typography
  products?: ProductService[]; // Products/services offered by the brand
  // AI-generated insights
  brandPersonality?: string; // Detailed brand personality description
  toneDescription?: string; // Detailed tone description
  visualIdentity?: string; // Visual identity description
  audienceInsight?: string; // Target audience insight
  recommendations?: string[]; // AI recommendations for brand development
}

// Provisional item types (with metadata for tracking)
export interface ProvisionalProduct extends ProductService {
  _provisional?: boolean;
  _provisionalId?: string;
}

export interface ProvisionalCaseStudy extends CaseStudy {
  _provisional?: boolean;
  _provisionalId?: string;
}

export interface ProvisionalMetric extends BusinessMetric {
  _provisional?: boolean;
  _provisionalId?: string;
}

export interface ProvisionalNews extends RecentNews {
  _provisional?: boolean;
  _provisionalId?: string;
}

export interface ProvisionalAsset extends ContentAsset {
  _provisional?: boolean;
  _provisionalId?: string;
}

// Knowledge Base - separate collection for business context data
export interface KnowledgeBase {
  workspaceId: string;
  products?: ProductService[];
  caseStudies?: CaseStudy[];
  metrics?: BusinessMetric[];
  recentNews?: RecentNews[];
  contentAssets?: ContentAsset[];
  // Provisional items (pending review) - stored permanently until accepted/discarded
  provisionalProducts?: ProvisionalProduct[];
  provisionalCaseStudies?: ProvisionalCaseStudy[];
  provisionalMetrics?: ProvisionalMetric[];
  provisionalNews?: ProvisionalNews[];
  provisionalAssets?: ProvisionalAsset[];
  updatedAt?: Date;
  createdAt?: Date;
}

// Brand DNA - new structure with three independent blocks
export interface BrandDNA {
  workspaceId: string;
  brandIdentity?: BrandIdentity;
  targetAudience?: TargetAudience;
  contentGuidelines?: ContentGuidelines;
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
      brandType?: 'personal' | 'business';
      industry?: string;
      tagline?: string;
      mission?: string;
      values?: string[];
      tone?: string;
      energy?: string;
      competitiveDifferentiators?: string;
      website?: string;
    };
    targetAudience?: TargetAudience;
    products?: ProductService[];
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
  status: 'not_configured' | 'provisioning' | 'verification_pending' | 'active' | 'failed';
  domain: string;                // The verified domain
  createdAt: Date;
  updatedAt: Date;
  error?: string;                // Error message if status is 'failed'
  lastVerificationCheck?: Date;  // Last time we checked verification status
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
  settings: {
    allowMemberInvites: boolean;
    socialMediaConnections: {
      x?: boolean;
      linkedin?: boolean;
      facebook?: boolean;
      threads?: boolean;
      youtube?: boolean;
      instagram?: boolean;
      reddit?: boolean;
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
      reddit?: string[];
      tiktok?: string[];
      pinterest?: string[];
    };
    defaultPostingSchedule?: {
      timezone: string;
      preferredTimes: string[]; // Array of time strings like "09:00", "18:00"
    };
  };
  // Knowledge base sync tracking (per workspace per month)
  knowledgeBaseSyncTracking?: {
    month: string; // Format: "YYYY-MM"
    count: number; // Number of syncs this month
    lastSyncAt: Date | { toDate: () => Date }; // Timestamp of last sync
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
  status: 'planning' | 'in_review' | 'scheduled' | 'running' | 'published' | 'paused';
  reviewCompletedAt?: Date; // Timestamp when campaign review was completed (prevents returning to review page)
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
    doNotMention?: string;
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
    }>; // Platform-specific guidelines keyed by platform name
    postingFrequency?: string;
    includeHashtags?: string;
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
  };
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
  platforms: ('x' | 'linkedin' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'reddit' | 'tiktok' | 'pinterest')[];
  status: 'draft' | 'scheduled' | 'published' | 'failed';
  // Platform-specific text optimizations (when optimizeByPlatform is enabled)
  // Key is platform name (e.g., 'x', 'linkedin'), value is optimized text for that platform
  platformTexts?: Record<string, string>;
  cloudTaskName?: string; // Cloud Tasks task name for cancellation (deprecated - use cloudTaskNames)
  cloudTaskNames?: { [platform: string]: string }; // Cloud Tasks task names per platform
  createdAt: Date;
  updatedAt: Date;
  createdBy: string; // User ID who created this post
  updatedBy: string; // User ID who last updated this post
  publishedAt?: Date;
  errorMessage?: string;
  // Planning labels from campaign plan
  primaryPurpose?: string; // e.g., "Attract more leads", "Educate", etc.
  postStructure?: string; // e.g., "Hook → Value → CTA"
  theme?: string; // e.g., "Product Education"
  toneOfVoice?: string; // e.g., "Professional"
  // Per-platform publishing status
  platformStatus?: {
    x?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    linkedin?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    facebook?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    threads?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    youtube?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    instagram?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    reddit?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    tiktok?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    pinterest?: 'success' | 'failed' | PlatformError | PlatformSuccess;
  };
}

export interface SocialAccount {
  id: string;
  workspaceId: string; // Workspace ID this account belongs to
  ownerId: string; // User ID who owns this account
  platform: 'x' | 'linkedin' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'reddit' | 'tiktok' | 'pinterest';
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
}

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

export interface KnowledgeBaseSyncJob {
  id: string
  workspaceId: string
  website: string
  status: 'pending' | 'processing' | 'completed' | 'failed'
  createdAt: Date | { toDate: () => Date } | { seconds: number; nanoseconds: number }
  updatedAt?: Date | { toDate: () => Date } | { seconds: number; nanoseconds: number }
  completedAt?: Date | { toDate: () => Date } | { seconds: number; nanoseconds: number }
  error?: string
  result?: {
    products: number
    caseStudies: number
    metrics: number
    news: number
    assets: number
    totalNew: number
  }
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
