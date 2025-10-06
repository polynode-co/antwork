import { CloudTasksClient } from '@google-cloud/tasks';

const client = new CloudTasksClient();

export class CloudTasksService {
  private static projectId = process.env.GCP_PROJECT_ID || '';
  private static location = process.env.GCP_LOCATION || 'us-central1';
  private static queue = 'post-scheduler';

  /**
   * Schedule a post to be published at a specific time
   */
  static async schedulePost(
    postId: string,
    scheduledFor: Date
  ): Promise<string> {
    const parent = client.queuePath(
      this.projectId,
      this.location,
      this.queue
    );

    const serviceUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://your-app.run.app';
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
          serviceAccountEmail: process.env.CLOUD_TASKS_SERVICE_ACCOUNT,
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
    // Cancel the old task
    await this.cancelScheduledPost(oldTaskName);
    
    // Create a new task with the new schedule
    return await this.schedulePost(postId, newScheduledFor);
  }
}

