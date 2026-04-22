import { CloudTasksClient } from '@google-cloud/tasks';

const client = new CloudTasksClient();

/**
 * Payload for scheduling brand extraction
 */
export interface BrandExtractionTaskPayload {
  workspaceId: string;
  userId: string;
  website: string;
  locale?: string; // For content guidelines language
  brandingOnly?: boolean; // Skip content guidelines generation, extract only logo/colors/typography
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
   * Queue a platform-side deletion task for each platform a post was published to.
   * Mirrors schedulePost: one Cloud Task per platform, hitting /api/posts/delete/{platform}.
   */
  static async schedulePostDeletion(
    postId: string,
    platforms: string[]
  ): Promise<{ [platform: string]: string }> {
    this.validateConfig();

    const projectId = this.projectId!;
    const location = this.location!;
    const queue = this.queue!;

    const parent = client.queuePath(projectId, location, queue);
    const serviceUrl = this.getServiceUrl();

    const supportedPlatforms = ['linkedin', 'x', 'youtube', 'threads', 'facebook', 'instagram', 'tiktok', 'pinterest'];
    const uniquePlatforms = Array.from(new Set(platforms.filter(p => supportedPlatforms.includes(p))));

    if (uniquePlatforms.length === 0) {
      throw new Error('No valid platforms provided for deletion');
    }

    const taskNames: { [platform: string]: string } = {};

    for (const platform of uniquePlatforms) {
      const url = `${serviceUrl}/api/posts/delete/${platform}`;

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
      };

      try {
        const [response] = await client.createTask({ parent, task });
        const taskName = response.name!;
        console.log(`Deletion task created for ${platform}: ${taskName}`);
        taskNames[platform] = taskName;
      } catch (error) {
        console.error(`Error creating deletion Cloud Task for ${platform}:`, error);
      }
    }

    if (Object.keys(taskNames).length === 0) {
      throw new Error('Failed to create any deletion Cloud Tasks');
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
   * Get the agent service URL for AI-heavy Cloud Tasks (brand extraction, voice profile).
   * Falls back to the app service URL if AGENT_SERVICE_URL is not set.
   */
  private static getAgentServiceUrl(): string {
    let agentUrl = process.env.AGENT_SERVICE_URL || '';

    if (!agentUrl) {
      // Fallback to app service URL (pre-migration)
      return this.getServiceUrl();
    }

    // Cloud Tasks cannot reach localhost — use deployed agent service
    if (agentUrl.includes('localhost') || agentUrl.includes('127.0.0.1')) {
      // Use the deployed dev agent service for local Cloud Tasks
      agentUrl = 'https://antwork-agent-run-dev-01-000000000000.europe-west1.run.app';
      console.log('Local development detected: Using deployed agent service for Cloud Tasks:', agentUrl);
    }

    return agentUrl;
  }

  /**
   * Schedule brand extraction via Cloud Tasks
   * Routed to the Python agent service for AI-heavy processing.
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
    const agentServiceUrl = this.getAgentServiceUrl();
    const url = `${agentServiceUrl}/tasks/workspace/${payload.workspaceId}/extract-brand`;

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
          audience: agentServiceUrl,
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
   * Routed to the Python agent service for AI-heavy processing.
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
    const agentServiceUrl = this.getAgentServiceUrl();
    const url = `${agentServiceUrl}/tasks/workspace/${payload.workspaceId}/voice-profile`;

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
          audience: agentServiceUrl,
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

