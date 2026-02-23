import { CloudTasksClient } from '@google-cloud/tasks';

const client = new CloudTasksClient();

/**
 * Payload for scheduling campaign plan generation
 */
export interface CampaignPlanTaskPayload {
  campaignId: string;
  userId: string;
  workspaceId: string;
  platforms?: string[];
  userLocale?: string; // User's application language for plan content
}

/**
 * Payload for scheduling campaign post generation
 */
export interface CampaignPostTaskPayload {
  campaignId: string;
  userId: string;
  workspaceId: string;
  postIndex: number;
  totalPosts: number;
  remainingIndices: number[];  // For chaining to next post
}

/**
 * Payload for scheduling datastore creation
 */
export interface DatastoreTaskPayload {
  workspaceId: string;
  userId: string;
  website: string;
}

/**
 * Payload for scheduling brand extraction
 */
export interface BrandExtractionTaskPayload {
  workspaceId: string;
  userId: string;
  website: string;
  locale?: string; // For content guidelines language
}

/**
 * Payload for scheduling sample post generation (post-payment)
 */
export interface SamplePostGenerationPayload {
  workspaceId: string;
  userId: string;
  language?: string;
}

/**
 * Payload for scheduling voice profile generation
 */
export interface VoiceProfileTaskPayload {
  workspaceId: string;
  socialAccountId: string;
  platform: string;
  userId: string;
  maxPosts?: number;
}

export class CloudTasksService {
  private static projectId = process.env.NEXT_PUBLIC_PROJECT_ID;
  private static location = process.env.NEXT_PUBLIC_LOCATION;
  private static queue = process.env.CLOUD_TASKS_POSTS_SCHEDULER_QUEUE;
  private static campaignPlanQueue = process.env.CLOUD_TASKS_CAMPAIGN_PLAN_QUEUE;
  private static campaignPostsQueue = process.env.CLOUD_TASKS_CAMPAIGN_POSTS_QUEUE;
  private static datastoreQueue = process.env.CLOUD_TASKS_DATASTORE_QUEUE;
  private static brandExtractorQueue = process.env.CLOUD_TASKS_BRAND_EXTRACTOR_QUEUE;
  private static voiceProfileQueue = process.env.CLOUD_TASKS_VOICE_PROFILE_QUEUE;

  private static validateConfig() {
    if (!this.projectId) {
      throw new Error('NEXT_PUBLIC_PROJECT_ID environment variable is required');
    }
    if (!this.location) {
      throw new Error('NEXT_PUBLIC_LOCATION environment variable is required');
    }
    if (!this.queue) {
      throw new Error('CLOUD_TASKS_POSTS_SCHEDULER_QUEUE environment variable is required');
    }
  }

  private static getServiceAccountEmail(): string {
    // In production, use the Cloud Run service's own service account
    // This is passed via env var from Terraform
    const serviceAccount = process.env.CLOUD_TASKS_SERVICE_ACCOUNT;
    
    if (!serviceAccount) {
      throw new Error('CLOUD_TASKS_SERVICE_ACCOUNT environment variable is required');
    }
    
    return serviceAccount;
  }

  /**
   * Schedule a post to be published at a specific time
   * Creates one Cloud Task per platform for independent publishing
   * @param postId - The ID of the post to publish
   * @param scheduledFor - The date/time to schedule the task (ignored if publishNow is true)
   * @param platforms - Array of platform names or account IDs
   * @param publishNow - If true, executes immediately (no scheduleTime set)
   */
  static async schedulePost(
    postId: string,
    scheduledFor: Date,
    platforms: string[],
    publishNow: boolean = false
  ): Promise<{ [platform: string]: string }> {
    this.validateConfig();
    
    // After validation, these are guaranteed to be defined
    const projectId = this.projectId!;
    const location = this.location!;
    const queue = this.queue!;
    
    const parent = client.queuePath(
      projectId,
      location,
      queue
    );

    const serviceUrl = this.getServiceUrl();
    
    // Get unique platforms from the platforms array
    // Platforms can be either platform names or account IDs
    const { getAdminDb } = await import('@/lib/firebase-admin');
    const adminDb = getAdminDb();
    
    const uniquePlatforms = new Set<string>();
    
    // First, try to resolve account IDs to platforms
    for (const platformOrId of platforms) {
      try {
        // Check if it's an account ID by trying to fetch it
        const accountSnap = await adminDb.collection('social_accounts').doc(platformOrId).get();
        if (accountSnap.exists) {
          const accountData = accountSnap.data();
          if (accountData?.platform) {
            uniquePlatforms.add(accountData.platform);
          }
        } else {
          // Not an account ID, treat as platform name
          const supportedPlatforms = ['linkedin', 'x', 'youtube', 'threads', 'facebook', 'instagram', 'tiktok', 'pinterest'];
          if (supportedPlatforms.includes(platformOrId)) {
            uniquePlatforms.add(platformOrId);
          }
        }
      } catch {
        // If lookup fails, treat as platform name
        const supportedPlatforms = ['linkedin', 'x', 'youtube', 'threads', 'facebook', 'instagram', 'tiktok', 'pinterest'];
        if (supportedPlatforms.includes(platformOrId)) {
          uniquePlatforms.add(platformOrId);
        }
      }
    }

    if (uniquePlatforms.size === 0) {
      throw new Error('No valid platforms found for scheduling');
    }

    const taskNames: { [platform: string]: string } = {};

    // Only set scheduleTime if not publishing immediately
    // When scheduleTime is omitted, Cloud Tasks executes the task immediately
    const scheduleTime = publishNow ? undefined : {
      seconds: Math.floor(scheduledFor.getTime() / 1000),
    };

    // Create one task per platform
    const platformsArray = Array.from(uniquePlatforms);
    for (const platform of platformsArray) {
      const url = `${serviceUrl}/api/posts/publish/${platform}`;

      const task = {
        httpRequest: {
          httpMethod: 'POST' as const,
          url,
          headers: {
            'Content-Type': 'application/json',
          },
          body: Buffer.from(JSON.stringify({ postId })).toString('base64'),
          oidcToken: {
            serviceAccountEmail: this.getServiceAccountEmail(),
            audience: url,
          },
        },
        ...(scheduleTime && { scheduleTime }),
      };

      try {
        const [response] = await client.createTask({ parent, task });
        const taskName = response.name!;
        console.log(`Task created for ${platform}: ${taskName} (${publishNow ? 'executing immediately' : `scheduled for ${scheduledFor.toISOString()}`})`);
        taskNames[platform] = taskName;
      } catch (error) {
        console.error(`Error creating Cloud Task for ${platform}:`, error);
        // Continue creating other tasks even if one fails
      }
    }

    if (Object.keys(taskNames).length === 0) {
      throw new Error('Failed to create any Cloud Tasks');
    }

    return taskNames;
  }

  /**
   * Cancel a scheduled post
   * Returns true if task was cancelled, false if it didn't exist
   */
  static async cancelScheduledPost(taskName: string): Promise<boolean> {
    this.validateConfig();
    
    try {
      await client.deleteTask({ name: taskName });
      console.log(`Task ${taskName} cancelled`);
      return true;
    } catch (error: unknown) {
      // Handle NOT_FOUND error gracefully (task might already be executed, cancelled, or never existed)
      const taskError = error as { code?: number; details?: string };
      if (taskError?.code === 5 || taskError?.details === 'Requested entity was not found.') {
        console.log(`Task ${taskName} not found (may have already been executed or cancelled)`);
        return false;
      }
      // For other errors, log and rethrow
      console.error('Error cancelling task:', error);
      throw error;
    }
  }

  /**
   * Cancel multiple scheduled tasks (one per platform)
   * Returns count of successfully cancelled tasks
   */
  static async cancelScheduledPostTasks(taskNames: { [platform: string]: string }): Promise<number> {
    this.validateConfig();
    
    let cancelledCount = 0;
    
    for (const [platform, taskName] of Object.entries(taskNames)) {
      try {
        const cancelled = await this.cancelScheduledPost(taskName);
        if (cancelled) {
          cancelledCount++;
        }
      } catch (error) {
        console.error(`Error cancelling task for ${platform}:`, error);
        // Continue cancelling other tasks
      }
    }
    
    return cancelledCount;
  }

  /**
   * Update a scheduled post (cancel old tasks and create new ones)
   */
  static async updateScheduledPost(
    oldTaskNames: string | { [platform: string]: string },
    postId: string,
    newScheduledFor: Date,
    platforms: string[]
  ): Promise<{ [platform: string]: string }> {
    this.validateConfig();

    // Cancel old tasks
    if (typeof oldTaskNames === 'string') {
      // Legacy: single task name
      await this.cancelScheduledPost(oldTaskNames);
    } else {
      // New: multiple task names per platform
      await this.cancelScheduledPostTasks(oldTaskNames);
    }

    // Create new tasks with the new schedule
    return await this.schedulePost(postId, newScheduledFor, platforms);
  }

  /**
   * Get a validated service URL for Cloud Tasks callbacks.
   * Prefers CLOUD_TASKS_TARGET_URL (direct Cloud Run URL) to bypass IAP/LB,
   * falls back to APP_URL.
   */
  private static getServiceUrl(): string {
    // Prefer direct Cloud Run URL to bypass IAP when present
    let serviceUrl = process.env.CLOUD_TASKS_TARGET_URL || process.env.APP_URL || '';

    if (!serviceUrl) {
      throw new Error('CLOUD_TASKS_TARGET_URL or APP_URL environment variable is required for Cloud Tasks');
    }

    // Ensure URL starts with http:// or https://
    if (!serviceUrl.startsWith('https://') && !serviceUrl.startsWith('http://')) {
      serviceUrl = `https://${serviceUrl}`;
    }

    // Check if URL is localhost - Cloud Tasks cannot reach localhost directly
    const isLocalhost = serviceUrl.includes('localhost') || serviceUrl.includes('127.0.0.1');

    if (isLocalhost) {
      // For localhost, redirect to dev environment
      serviceUrl = 'https://dev.antwork.io';
      console.log('Local development detected: Using dev environment URL for Cloud Tasks:', serviceUrl);
      console.log('💡 Tip: Set APP_URL to your ngrok URL for local Cloud Tasks testing');
    }

    return serviceUrl;
  }

  /**
   * Schedule a single campaign post generation via Cloud Tasks
   * @param payload - Campaign post task payload
   * @returns Task name
   */
  static async scheduleCampaignPostGeneration(
    payload: CampaignPostTaskPayload,
    delaySeconds?: number
  ): Promise<string> {
    if (!this.projectId) {
      throw new Error('NEXT_PUBLIC_PROJECT_ID environment variable is required');
    }
    if (!this.location) {
      throw new Error('NEXT_PUBLIC_LOCATION environment variable is required');
    }
    if (!this.campaignPostsQueue) {
      throw new Error('CLOUD_TASKS_CAMPAIGN_POSTS_QUEUE environment variable is required');
    }

    const projectId = this.projectId;
    const location = this.location;
    const queue = this.campaignPostsQueue;

    const parent = client.queuePath(projectId, location, queue);
    const serviceUrl = this.getServiceUrl();
    const url = `${serviceUrl}/api/tasks/campaigns/${payload.campaignId}/posts`;

    const scheduleTime = delaySeconds
      ? { seconds: Math.floor(Date.now() / 1000) + delaySeconds }
      : undefined;

    const task = {
      httpRequest: {
        httpMethod: 'POST' as const,
        url,
        headers: {
          'Content-Type': 'application/json',
        },
        body: Buffer.from(JSON.stringify(payload)).toString('base64'),
        oidcToken: {
          serviceAccountEmail: this.getServiceAccountEmail(),
          audience: url,
        },
      },
      ...(scheduleTime && { scheduleTime }),
    };

    try {
      const [response] = await client.createTask({ parent, task });
      const taskName = response.name!;
      console.log(`Campaign post generation task created: ${taskName} for campaign ${payload.campaignId}, post ${payload.totalPosts - payload.remainingIndices.length}/${payload.totalPosts}${delaySeconds ? ` (delayed ${delaySeconds}s)` : ''}`);
      return taskName;
    } catch (error) {
      console.error('Error creating campaign post generation task:', error);
      throw error;
    }
  }

  /**
   * Schedule batch campaign posts generation via Cloud Tasks
   * Creates the first task which will chain to subsequent tasks
   * @param campaignId - Campaign ID
   * @param userId - User ID
   * @param workspaceId - Workspace ID
   * @param postIndices - Array of post indices to generate
   * @returns Task name for the first task
   */
  static async scheduleCampaignPostsBatch(
    campaignId: string,
    userId: string,
    workspaceId: string,
    postIndices: number[]
  ): Promise<string> {
    if (postIndices.length === 0) {
      throw new Error('No post indices provided for batch generation');
    }

    // Create the first task with remaining indices for chaining
    const payload: CampaignPostTaskPayload = {
      campaignId,
      userId,
      workspaceId,
      postIndex: postIndices[0],
      totalPosts: postIndices.length,
      remainingIndices: postIndices.slice(1), // Remaining indices for chaining
    };

    return this.scheduleCampaignPostGeneration(payload);
  }

  /**
   * Schedule datastore creation via Cloud Tasks
   * @param payload - Datastore task payload
   * @returns Task name
   */
  static async scheduleDatastoreCreation(
    payload: DatastoreTaskPayload
  ): Promise<string> {
    if (!this.projectId) {
      throw new Error('NEXT_PUBLIC_PROJECT_ID environment variable is required');
    }
    if (!this.location) {
      throw new Error('NEXT_PUBLIC_LOCATION environment variable is required');
    }
    if (!this.datastoreQueue) {
      throw new Error('CLOUD_TASKS_DATASTORE_QUEUE environment variable is required');
    }

    const projectId = this.projectId;
    const location = this.location;
    const queue = this.datastoreQueue;

    const parent = client.queuePath(projectId, location, queue);
    const serviceUrl = this.getServiceUrl();
    const url = `${serviceUrl}/api/tasks/workspace/${payload.workspaceId}/create-datastore`;

    const task = {
      httpRequest: {
        httpMethod: 'POST' as const,
        url,
        headers: {
          'Content-Type': 'application/json',
        },
        body: Buffer.from(JSON.stringify(payload)).toString('base64'),
        oidcToken: {
          serviceAccountEmail: this.getServiceAccountEmail(),
          audience: url,
        },
      },
    };

    try {
      const [response] = await client.createTask({ parent, task });
      const taskName = response.name!;
      console.log(`Datastore creation task created: ${taskName} for workspace ${payload.workspaceId}`);
      return taskName;
    } catch (error) {
      console.error('Error creating datastore creation task:', error);
      throw error;
    }
  }

  /**
   * Schedule campaign topic generation via Cloud Tasks (V2 pipeline)
   * @param payload - Campaign plan task payload (reuses same structure)
   * @returns Task name
   */
  static async scheduleCampaignTopicGeneration(
    payload: CampaignPlanTaskPayload
  ): Promise<string> {
    if (!this.projectId) {
      throw new Error('NEXT_PUBLIC_PROJECT_ID environment variable is required');
    }
    if (!this.location) {
      throw new Error('NEXT_PUBLIC_LOCATION environment variable is required');
    }
    if (!this.campaignPlanQueue) {
      throw new Error('CLOUD_TASKS_CAMPAIGN_PLAN_QUEUE environment variable is required');
    }

    const projectId = this.projectId;
    const location = this.location;
    const queue = this.campaignPlanQueue;

    const parent = client.queuePath(projectId, location, queue);
    const serviceUrl = this.getServiceUrl();
    const url = `${serviceUrl}/api/tasks/campaigns/${payload.campaignId}/topics`;

    const task = {
      httpRequest: {
        httpMethod: 'POST' as const,
        url,
        headers: {
          'Content-Type': 'application/json',
        },
        body: Buffer.from(JSON.stringify(payload)).toString('base64'),
        oidcToken: {
          serviceAccountEmail: this.getServiceAccountEmail(),
          audience: url,
        },
      },
    };

    try {
      const [response] = await client.createTask({ parent, task });
      const taskName = response.name!;
      console.log(`Campaign topic generation task created: ${taskName} for campaign ${payload.campaignId}`);
      return taskName;
    } catch (error) {
      console.error('Error creating campaign topic generation task:', error);
      throw error;
    }
  }

  /**
   * Schedule sample post generation via Cloud Tasks (post-payment)
   * Generates 3 sample draft posts for text-based platforms
   * @param payload - Sample post generation payload
   * @returns Task name
   */
  static async scheduleSamplePostGeneration(
    payload: SamplePostGenerationPayload
  ): Promise<string> {
    if (!this.projectId) {
      throw new Error('NEXT_PUBLIC_PROJECT_ID environment variable is required');
    }
    if (!this.location) {
      throw new Error('NEXT_PUBLIC_LOCATION environment variable is required');
    }
    if (!this.brandExtractorQueue) {
      throw new Error('CLOUD_TASKS_BRAND_EXTRACTOR_QUEUE environment variable is required');
    }

    const projectId = this.projectId;
    const location = this.location;
    // Reuse brand extractor queue since this is also a one-off task
    const queue = this.brandExtractorQueue;

    const parent = client.queuePath(projectId, location, queue);
    const serviceUrl = this.getServiceUrl();
    const url = `${serviceUrl}/api/tasks/workspace/${payload.workspaceId}/generate-sample-posts`;

    const task = {
      httpRequest: {
        httpMethod: 'POST' as const,
        url,
        headers: {
          'Content-Type': 'application/json',
        },
        body: Buffer.from(JSON.stringify(payload)).toString('base64'),
        oidcToken: {
          serviceAccountEmail: this.getServiceAccountEmail(),
          audience: url,
        },
      },
    };

    try {
      const [response] = await client.createTask({ parent, task });
      const taskName = response.name!;
      console.log(`Sample post generation task created: ${taskName} for workspace ${payload.workspaceId}`);
      return taskName;
    } catch (error) {
      console.error('Error creating sample post generation task:', error);
      throw error;
    }
  }

  /**
   * Schedule brand extraction via Cloud Tasks
   * Used during workspace creation for reliable brand data extraction
   * @param payload - Brand extraction task payload
   * @returns Task name
   */
  static async scheduleBrandExtraction(
    payload: BrandExtractionTaskPayload
  ): Promise<string> {
    if (!this.projectId) {
      throw new Error('NEXT_PUBLIC_PROJECT_ID environment variable is required');
    }
    if (!this.location) {
      throw new Error('NEXT_PUBLIC_LOCATION environment variable is required');
    }
    if (!this.brandExtractorQueue) {
      throw new Error('CLOUD_TASKS_BRAND_EXTRACTOR_QUEUE environment variable is required');
    }

    const projectId = this.projectId;
    const location = this.location;
    const queue = this.brandExtractorQueue;

    const parent = client.queuePath(projectId, location, queue);
    const serviceUrl = this.getServiceUrl();
    const url = `${serviceUrl}/api/tasks/workspace/${payload.workspaceId}/extract-brand`;

    const task = {
      httpRequest: {
        httpMethod: 'POST' as const,
        url,
        headers: {
          'Content-Type': 'application/json',
        },
        body: Buffer.from(JSON.stringify(payload)).toString('base64'),
        oidcToken: {
          serviceAccountEmail: this.getServiceAccountEmail(),
          audience: url,
        },
      },
    };

    try {
      const [response] = await client.createTask({ parent, task });
      const taskName = response.name!;
      console.log(`Brand extraction task created: ${taskName} for workspace ${payload.workspaceId}`);
      return taskName;
    } catch (error) {
      console.error('Error creating brand extraction task:', error);
      throw error;
    }
  }

  /**
   * Schedule voice profile generation via Cloud Tasks
   * Fetches historical posts and analyzes writing style for a social account
   */
  static async scheduleVoiceProfileGeneration(
    payload: VoiceProfileTaskPayload
  ): Promise<string> {
    if (!this.projectId) {
      throw new Error('NEXT_PUBLIC_PROJECT_ID environment variable is required');
    }
    if (!this.location) {
      throw new Error('NEXT_PUBLIC_LOCATION environment variable is required');
    }
    // Reuse brand extractor queue if voice profile queue not configured
    const queue = this.voiceProfileQueue || this.brandExtractorQueue;
    if (!queue) {
      throw new Error('CLOUD_TASKS_VOICE_PROFILE_QUEUE or CLOUD_TASKS_BRAND_EXTRACTOR_QUEUE environment variable is required');
    }

    const projectId = this.projectId;
    const location = this.location;

    const parent = client.queuePath(projectId, location, queue);
    const serviceUrl = this.getServiceUrl();
    const url = `${serviceUrl}/api/tasks/workspace/${payload.workspaceId}/voice-profile`;

    const task = {
      httpRequest: {
        httpMethod: 'POST' as const,
        url,
        headers: {
          'Content-Type': 'application/json',
        },
        body: Buffer.from(JSON.stringify(payload)).toString('base64'),
        oidcToken: {
          serviceAccountEmail: this.getServiceAccountEmail(),
          audience: url,
        },
      },
    };

    try {
      const [response] = await client.createTask({ parent, task });
      const taskName = response.name!;
      console.log(`Voice profile task created: ${taskName} for account ${payload.socialAccountId} (${payload.platform})`);
      return taskName;
    } catch (error) {
      console.error('Error creating voice profile task:', error);
      throw error;
    }
  }
}

