import { CloudTasksClient } from '@google-cloud/tasks';

const client = new CloudTasksClient();

export class CloudTasksService {
  private static projectId = process.env.GCP_PROJECT_ID || process.env.NEXT_PUBLIC_PROJECT_ID || '';
  private static location = process.env.GCP_LOCATION || process.env.NEXT_PUBLIC_LOCATION || 'us-central1';
  private static queue = process.env.CLOUD_TASKS_QUEUE || 'post-scheduler';

  private static validateConfig() {
    if (!this.projectId) {
      throw new Error('GCP_PROJECT_ID or NEXT_PUBLIC_PROJECT_ID environment variable is required');
    }
    if (!this.location) {
      throw new Error('GCP_LOCATION or NEXT_PUBLIC_LOCATION environment variable is required');
    }
    if (!this.queue) {
      throw new Error('CLOUD_TASKS_QUEUE environment variable is required');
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
   */
  static async schedulePost(
    postId: string,
    scheduledFor: Date,
    platforms: string[]
  ): Promise<{ [platform: string]: string }> {
    this.validateConfig();
    
    const parent = client.queuePath(
      this.projectId,
      this.location,
      this.queue
    );

    // Use NEXT_PUBLIC_APP_URL for Cloud Tasks
    // For local development with fixed ngrok domain, set NEXT_PUBLIC_APP_URL to your ngrok URL
    // This allows local development to work as if it's in the cloud
    let serviceUrl = process.env.NEXT_PUBLIC_APP_URL || '';
    
    if (!serviceUrl) {
      throw new Error('NEXT_PUBLIC_APP_URL environment variable is required for Cloud Tasks');
    }
    
    // Ensure URL starts with http:// or https://
    if (!serviceUrl.startsWith('https://') && !serviceUrl.startsWith('http://')) {
      serviceUrl = `https://${serviceUrl}`;
    }
    
    // Check if URL is localhost - Cloud Tasks cannot reach localhost directly
    const isLocalhost = serviceUrl.includes('localhost') || serviceUrl.includes('127.0.0.1');
    
    if (isLocalhost) {
      // For localhost, redirect to dev environment
      // If you're using ngrok locally, set NEXT_PUBLIC_APP_URL to your ngrok URL instead
      serviceUrl = 'https://dev.antwork.io';
      console.log('Local development detected: Using dev environment URL for Cloud Tasks:', serviceUrl);
      console.log('💡 Tip: Set NEXT_PUBLIC_APP_URL to your ngrok URL (e.g., https://your-domain.ngrok-free.dev) for local Cloud Tasks testing');
    } else {
      // Using a public URL (ngrok, dev, or prod) - use it directly
      console.log('Using NEXT_PUBLIC_APP_URL for Cloud Tasks:', serviceUrl);
    }
    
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
          const supportedPlatforms = ['linkedin', 'x', 'youtube', 'threads', 'facebook', 'instagram', 'reddit', 'tiktok', 'pinterest'];
          if (supportedPlatforms.includes(platformOrId)) {
            uniquePlatforms.add(platformOrId);
          }
        }
      } catch {
        // If lookup fails, treat as platform name
        const supportedPlatforms = ['linkedin', 'x', 'youtube', 'threads', 'facebook', 'instagram', 'reddit', 'tiktok', 'pinterest'];
        if (supportedPlatforms.includes(platformOrId)) {
          uniquePlatforms.add(platformOrId);
        }
      }
    }

    if (uniquePlatforms.size === 0) {
      throw new Error('No valid platforms found for scheduling');
    }

    const taskNames: { [platform: string]: string } = {};
    const scheduleTime = {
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
        scheduleTime,
        // Set retry config per task to enforce max 3 retries
        // CRITICAL: Task-level retry config MUST be set to override queue defaults
        // maxAttempts = 3 means: 1 initial attempt + 2 retries = 3 total attempts
        retryConfig: {
          maxAttempts: 3, // CRITICAL: This MUST be 3 to limit total attempts
          maxRetryDuration: {
            seconds: 300, // 5 minutes total retry window
            nanos: 0,
          },
          maxBackoff: {
            seconds: 60, // Maximum 1 minute between retries
            nanos: 0,
          },
          minBackoff: {
            seconds: 5, // Minimum 5 seconds between retries
            nanos: 0,
          },
          maxDoublings: 16, // Maximum number of times the retry interval doubles
        },
      };

      try {
        // Log retry config to verify it's being set
        console.log(`Creating Cloud Task for ${platform} with retry config:`, JSON.stringify({
          maxAttempts: task.retryConfig?.maxAttempts,
          maxRetryDuration: task.retryConfig?.maxRetryDuration,
          maxBackoff: task.retryConfig?.maxBackoff,
          minBackoff: task.retryConfig?.minBackoff,
          maxDoublings: task.retryConfig?.maxDoublings,
          scheduledFor: scheduledFor.toISOString(),
        }, null, 2));
        
        const [response] = await client.createTask({ parent, task });
        const taskName = response.name!;
        
        // Verify the created task has the correct retry config
        // Note: retryConfig may not be in the type definition but can be present at runtime
        interface TaskWithRetryConfig {
          retryConfig?: {
            maxAttempts?: number;
            maxRetryDuration?: { seconds?: number; nanos?: number };
          };
        }
        const taskResponse = response as TaskWithRetryConfig;
        const retryConfig = taskResponse.retryConfig;
        if (retryConfig) {
          console.log(`Task created for ${platform}: ${taskName}`);
          console.log(`Task retry config: maxAttempts=${retryConfig.maxAttempts}, maxRetryDuration=${JSON.stringify(retryConfig.maxRetryDuration)}`);
          
          if (retryConfig.maxAttempts !== 3) {
            console.warn(`⚠️ WARNING: Task ${taskName} was created with maxAttempts=${retryConfig.maxAttempts} instead of 3!`);
          }
        } else {
          console.warn(`⚠️ WARNING: Task ${taskName} was created without retry config - will use queue defaults`);
        }
        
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
}

