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
   */
  static async schedulePost(
    postId: string,
    scheduledFor: Date
  ): Promise<string> {
    this.validateConfig();
    
    const parent = client.queuePath(
      this.projectId,
      this.location,
      this.queue
    );

    // Get the app URL, ensuring it starts with https://
    let serviceUrl = process.env.NEXT_PUBLIC_APP_URL || '';
    
    if (!serviceUrl) {
      throw new Error('NEXT_PUBLIC_APP_URL environment variable is required for Cloud Tasks');
    }
    
    // Ensure URL starts with https://
    if (!serviceUrl.startsWith('https://') && !serviceUrl.startsWith('http://')) {
      serviceUrl = `https://${serviceUrl}`;
    }
    
    // For local development, we can't use Cloud Tasks with localhost
    // Cloud Tasks requires https:// URLs
    if (serviceUrl.includes('localhost') || serviceUrl.includes('127.0.0.1')) {
      throw new Error(
        'Cloud Tasks cannot target localhost URLs. ' +
        'For local development, either:\n' +
        '1. Use ngrok/cloudflared to expose your local server with HTTPS\n' +
        '2. Deploy to Cloud Run and test there\n' +
        '3. Mock the Cloud Tasks service in development'
      );
    }
    
    const url = `${serviceUrl}/api/posts/publish`;
    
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
      scheduleTime: {
        seconds: Math.floor(scheduledFor.getTime() / 1000),
      },
    };

    try {
      const [response] = await client.createTask({ parent, task });
      console.log(`Task created: ${response.name} scheduled for ${scheduledFor}`);
      return response.name!;
    } catch (error) {
      console.error('Error creating Cloud Task:', error);
      throw error;
    }
  }

  /**
   * Cancel a scheduled post
   */
  static async cancelScheduledPost(taskName: string): Promise<void> {
    this.validateConfig();
    
    try {
      await client.deleteTask({ name: taskName });
      console.log(`Task ${taskName} cancelled`);
    } catch (error) {
      console.error('Error cancelling task:', error);
      throw error;
    }
  }

  /**
   * Update a scheduled post (cancel old task and create new one)
   */
  static async updateScheduledPost(
    oldTaskName: string,
    postId: string,
    newScheduledFor: Date
  ): Promise<string> {
    this.validateConfig();
    
    // Cancel the old task
    await this.cancelScheduledPost(oldTaskName);
    
    // Create a new task with the new schedule
    return await this.schedulePost(postId, newScheduledFor);
  }
}

