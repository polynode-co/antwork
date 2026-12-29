import { CloudTasksClient } from '@google-cloud/tasks';
import { DEFERRED_TASK_PREFIX, isDeferredTaskName, needsDeferredTask } from '@/lib/posts/schedule-window';
import { publishNowWithoutQueue, publishesWithoutQueue, sendToLocalRoute } from '@/lib/posts/queueless-publish';

const client = new CloudTasksClient();

const SUPPORTED_PLATFORMS = ['linkedin', 'x', 'youtube', 'threads', 'facebook', 'instagram', 'tiktok', 'pinterest', 'bluesky', 'discord', 'mastodon', 'telegram', 'google_business', 'slack'] as const;
type SupportedPlatform = typeof SUPPORTED_PLATFORMS[number];

/**
 * How long Cloud Tasks waits for a publish request before giving up on it.
 *
 * Cloud Tasks defaults to 10 minutes for an HTTP target, and Cloud Run's own
 * request timeout is 900s (the infrastructure repo). Left at the default, Cloud
 * Tasks would abandon a request Cloud Run is still serving and retry it — and
 * a retried video upload is a second video on the channel, not a recovered
 * one. The publisher has no idempotency key to protect it, because YouTube's
 * resumable session is opened per attempt.
 *
 * So this sits ABOVE the Cloud Run timeout on purpose: Cloud Run must always
 * be the one to give up first, so the task ends with a real status code rather
 * than a deadline. Cloud Tasks allows up to 30 minutes.
 */
const PUBLISH_DISPATCH_DEADLINE_SECONDS = 960;

export class CloudTasksService {
  private static projectId = process.env.NEXT_PUBLIC_PROJECT_ID;
  private static location = process.env.NEXT_PUBLIC_LOCATION;
  private static queue = process.env.CLOUD_TASKS_POSTS_SCHEDULER_QUEUE;

  private static validateConfig() {
    if (!this.projectId) throw new Error('NEXT_PUBLIC_PROJECT_ID environment variable is required');
    if (!this.location) throw new Error('NEXT_PUBLIC_LOCATION environment variable is required');
    if (!this.queue) throw new Error('CLOUD_TASKS_POSTS_SCHEDULER_QUEUE environment variable is required');
  }

  /**
   * No queue configured, on the Firebase emulators (`npm run dev:emu`, how a
   * fresh clone runs) or on a self-hosted copy with `CRON_SECRET`
   * (`publishesWithoutQueue`). A scheduled post is then stored with the
   * `deferred:<postId>` sentinel and no task, the way a post beyond Cloud
   * Tasks' window is: it shows as scheduled, it can be rescheduled or
   * cancelled, and `/api/cron/publish-due` publishes it once its time has
   * come. Publish now sends the first delivery at once
   * (`publishNowWithoutQueue`). Anywhere else a missing queue still throws.
   */
  private static withoutQueue(): boolean {
    return !this.queue && publishesWithoutQueue();
  }

  /**
   * The OIDC audience Cloud Tasks signs for. Normally the task URL. With IAP
   * on the target service (dev), IAP admits a service account only with the
   * audience it expects, so terraform sets `M2M_TOKEN_AUDIENCE` there. The
   * app's own check (`oidc-auth.ts`) verifies issuer and caller, not audience,
   * so one token passes both.
   */
  private static getTokenAudience(url: string): string {
    return process.env.M2M_TOKEN_AUDIENCE || url;
  }

  /**
   * Where publish and platform-delete tasks go: the worker service
   * (the infrastructure repo), so a top-of-hour burst of media uploads never
   * shares an instance with page renders (#2870). The worker has no IAP, on
   * dev too, so its token signs for the task URL itself, never
   * `M2M_TOKEN_AUDIENCE`. Unset (local, tests), tasks go to the app as before.
   */
  private static getPublishTarget(path: string): { url: string; audience: string } {
    const worker = process.env.CLOUD_TASKS_PUBLISH_TARGET_URL?.replace(/\/+$/, '');
    if (worker) {
      const url = `${worker}${path}`;
      return { url, audience: url };
    }
    const url = `${this.getServiceUrl()}${path}`;
    return { url, audience: this.getTokenAudience(url) };
  }

  private static getServiceAccountEmail(): string {
    const serviceAccount = process.env.CLOUD_TASKS_SERVICE_ACCOUNT;
    if (!serviceAccount) {
      throw new Error('CLOUD_TASKS_SERVICE_ACCOUNT environment variable is required');
    }
    return serviceAccount;
  }

  /**
   * Schedule a post to be published at a specific time. Single-account model:
   * one task per post hitting /api/posts/publish/{platform}.
   * @returns The Cloud Tasks task name (stored on post.cloudTaskName for later cancel/update).
   *   A post further out than Cloud Tasks accepts (paid plans schedule any
   *   time) gets `deferred:<postId>` instead and no task: the hourly cron mints
   *   it once the post is within range (`mintDueDeferredTasks`).
   */
  static async schedulePost(
    postId: string,
    scheduledFor: Date,
    platform: string,
    publishNow: boolean = false,
  ): Promise<string> {
    if (this.withoutQueue()) {
      if (publishNow) {
        console.log('Cloud Tasks is not configured: publishing %s now', postId);
        await publishNowWithoutQueue(postId, platform, scheduledFor);
      } else {
        console.log(
          'Cloud Tasks is not configured: %s is stored as scheduled for %s; /api/cron/publish-due publishes it then',
          postId,
          scheduledFor.toISOString()
        );
      }
      return `${DEFERRED_TASK_PREFIX}${postId}`;
    }

    this.validateConfig();

    if (!SUPPORTED_PLATFORMS.includes(platform as SupportedPlatform)) {
      throw new Error(`Unsupported platform for scheduling: ${platform}`);
    }

    if (!publishNow && needsDeferredTask(scheduledFor)) {
      console.log(`Task for ${postId} deferred: ${scheduledFor.toISOString()} is beyond Cloud Tasks' window`);
      return `${DEFERRED_TASK_PREFIX}${postId}`;
    }

    const parent = client.queuePath(this.projectId!, this.location!, this.queue!);
    const { url, audience } = this.getPublishTarget(`/api/posts/publish/${platform}`);
    const scheduleTime = publishNow ? undefined : {
      seconds: Math.floor(scheduledFor.getTime() / 1000),
    };

    const task = {
      httpRequest: {
        httpMethod: 'POST' as const,
        url,
        headers: { 'Content-Type': 'application/json' },
        body: Buffer.from(JSON.stringify({ postId })).toString('base64'),
        oidcToken: {
          serviceAccountEmail: this.getServiceAccountEmail(),
          audience,
        },
      },
      dispatchDeadline: { seconds: PUBLISH_DISPATCH_DEADLINE_SECONDS },
      ...(scheduleTime && { scheduleTime }),
    };

    const [response] = await client.createTask({ parent, task });
    const taskName = response.name!;
    console.log(
      `Task created for ${platform}: ${taskName} (${publishNow ? 'executing immediately' : `scheduled for ${scheduledFor.toISOString()}`})`,
    );
    return taskName;
  }

  /**
   * Queue one approved YouTube upload (`src/lib/youtube-uploads/`), on the
   * posts' queue and worker: the same kind of work with the same deadline.
   * `at` travels with the task, so one left over from an earlier time does
   * nothing. Null when there is no task to make: without a queue it is sent
   * from here if it is due, and one beyond Cloud Tasks' window waits for the
   * sweep to queue it nearer its time.
   */
  static async scheduleYouTubeUpload(uploadId: string, at: Date): Promise<string | null> {
    const due = at.getTime() <= Date.now();
    if (this.withoutQueue()) {
      if (due) sendToLocalRoute('/api/youtube-uploads/send', { uploadId, at: at.getTime() });
      return null;
    }
    this.validateConfig();
    if (needsDeferredTask(at)) return null;

    const parent = client.queuePath(this.projectId!, this.location!, this.queue!);
    const { url, audience } = this.getPublishTarget('/api/youtube-uploads/send');
    const [response] = await client.createTask({
      parent,
      task: {
        httpRequest: {
          httpMethod: 'POST' as const,
          url,
          headers: { 'Content-Type': 'application/json' },
          body: Buffer.from(JSON.stringify({ uploadId, at: at.getTime() })).toString('base64'),
          oidcToken: { serviceAccountEmail: this.getServiceAccountEmail(), audience },
        },
        dispatchDeadline: { seconds: PUBLISH_DISPATCH_DEADLINE_SECONDS },
        ...(due ? {} : { scheduleTime: { seconds: Math.ceil(at.getTime() / 1000) } }),
      },
    });
    return response.name!;
  }

  /**
   * Queue a platform-side deletion task for a published post. Single-account:
   * one task hitting /api/posts/delete/{platform}.
   */
  /**
   * `target` carries what the handler needs to reach the platform. It travels
   * in the task because a hard delete removes the post document before the
   * task runs; the handler used to read the id from that document, find it
   * gone, and skip the platform delete while reporting success.
   */
  static async schedulePostDeletion(
    postId: string,
    platform: string,
    target?: { platformPostId: string; accountId: string }
  ): Promise<string> {
    this.validateConfig();

    if (!SUPPORTED_PLATFORMS.includes(platform as SupportedPlatform)) {
      throw new Error(`Unsupported platform for deletion: ${platform}`);
    }

    const parent = client.queuePath(this.projectId!, this.location!, this.queue!);
    const { url, audience } = this.getPublishTarget(`/api/posts/delete/${platform}`);

    const task = {
      httpRequest: {
        httpMethod: 'POST' as const,
        url,
        headers: { 'Content-Type': 'application/json' },
        body: Buffer.from(JSON.stringify({ postId, ...target })).toString('base64'),
        oidcToken: {
          serviceAccountEmail: this.getServiceAccountEmail(),
          audience,
        },
      },
    };

    const [response] = await client.createTask({ parent, task });
    const taskName = response.name!;
    console.log(`Deletion task created for ${platform}: ${taskName}`);
    return taskName;
  }

  /**
   * Queue one webhook delivery (`src/lib/webhooks/deliver.ts`) on its own
   * queue, so a slow receiver never holds a slot the publisher needs. The
   * whole event travels in the task: it is what was true when it happened,
   * and every retry sends the same bytes under the same `webhook-id`.
   */
  static async enqueueWebhookDelivery(task: { endpointId: string; event: { id: string } }): Promise<string> {
    if (!this.projectId) throw new Error('NEXT_PUBLIC_PROJECT_ID environment variable is required');
    if (!this.location) throw new Error('NEXT_PUBLIC_LOCATION environment variable is required');
    const queue = process.env.CLOUD_TASKS_WEBHOOKS_QUEUE;
    if (!queue) throw new Error('CLOUD_TASKS_WEBHOOKS_QUEUE environment variable is required');

    const parent = client.queuePath(this.projectId, this.location, queue);
    const url = `${this.getServiceUrl()}/api/internal/webhooks/deliver`;
    const [response] = await client.createTask({
      parent,
      task: {
        httpRequest: {
          httpMethod: 'POST' as const,
          url,
          headers: { 'Content-Type': 'application/json' },
          body: Buffer.from(JSON.stringify(task)).toString('base64'),
          oidcToken: {
            serviceAccountEmail: this.getServiceAccountEmail(),
            audience: this.getTokenAudience(url),
          },
        },
        // One POST with a 10s timeout, plus the Firestore writes around it.
        dispatchDeadline: { seconds: 60 },
      },
    });
    return response.name!;
  }

  /**
   * Start one due run of a routine Antwork starts (`src/lib/routines/fire.ts`),
   * on the webhooks queue: one outbound POST to someone else's server (Claude's
   * routine API, a ChatGPT event callback, a webhook), retried on its backoff.
   *
   * `name` is deterministic per routine, due time and trigger generation, so
   * queueing the same due time twice (the hourly safety net, a retry) is a
   * no-op: Cloud Tasks answers ALREADY_EXISTS, which is success here.
   */
  static async enqueueRoutineFire(task: { routineId: string; dueAt: number; gen: number }, name: string, at: Date): Promise<string | null> {
    if (!this.projectId) throw new Error('NEXT_PUBLIC_PROJECT_ID environment variable is required');
    if (!this.location) throw new Error('NEXT_PUBLIC_LOCATION environment variable is required');
    const queue = process.env.CLOUD_TASKS_WEBHOOKS_QUEUE;
    if (!queue) throw new Error('CLOUD_TASKS_WEBHOOKS_QUEUE environment variable is required');

    const parent = client.queuePath(this.projectId, this.location, queue);
    const url = `${this.getServiceUrl()}/api/internal/routines/fire`;
    try {
      const [response] = await client.createTask({
        parent,
        task: {
          name: `${parent}/tasks/${name}`,
          scheduleTime: { seconds: Math.floor(at.getTime() / 1000) },
          httpRequest: {
            httpMethod: 'POST' as const,
            url,
            headers: { 'Content-Type': 'application/json' },
            body: Buffer.from(JSON.stringify(task)).toString('base64'),
            oidcToken: {
              serviceAccountEmail: this.getServiceAccountEmail(),
              audience: this.getTokenAudience(url),
            },
          },
          // A few Firestore writes and one outbound POST with a 15s timeout.
          dispatchDeadline: { seconds: 60 },
        },
      });
      return response.name ?? null;
    } catch (error: unknown) {
      // error-reporting: log-only — ALREADY_EXISTS (6) is the dedupe working.
      if ((error as { code?: number })?.code === 6) return null;
      throw error;
    }
  }

  /**
   * One Slack message (`src/lib/slack/deliver.ts`), on the webhooks queue: the
   * same kind of work (one outbound POST to someone else's server, retried on
   * its own backoff, never in the way of a publish). `delaySeconds` holds an
   * AI's draft back, so one the user sends from the chat at once never posts.
   */
  static async enqueueSlackDelivery(task: { workspaceId: string; kind: string }, delaySeconds = 0): Promise<string> {
    if (!this.projectId) throw new Error('NEXT_PUBLIC_PROJECT_ID environment variable is required');
    if (!this.location) throw new Error('NEXT_PUBLIC_LOCATION environment variable is required');
    const queue = process.env.CLOUD_TASKS_WEBHOOKS_QUEUE;
    if (!queue) throw new Error('CLOUD_TASKS_WEBHOOKS_QUEUE environment variable is required');

    const parent = client.queuePath(this.projectId, this.location, queue);
    const url = `${this.getServiceUrl()}/api/internal/slack/deliver`;
    const [response] = await client.createTask({
      parent,
      task: {
        httpRequest: {
          httpMethod: 'POST' as const,
          url,
          headers: { 'Content-Type': 'application/json' },
          body: Buffer.from(JSON.stringify(task)).toString('base64'),
          oidcToken: {
            serviceAccountEmail: this.getServiceAccountEmail(),
            audience: this.getTokenAudience(url),
          },
        },
        ...(delaySeconds > 0 ? { scheduleTime: { seconds: Math.floor(Date.now() / 1000) + delaySeconds } } : {}),
        // Firestore reads, one or two Slack calls with a 10s timeout each.
        dispatchDeadline: { seconds: 60 },
      },
    });
    return response.name!;
  }

  /**
   * One upload-miss check (`src/lib/media/upload-miss.ts`), on the webhooks
   * queue with the Slack messages: light, delayed, never in a publish's way.
   * It runs once the AI's upload address has expired, or (`awaitingSend`, no
   * ticket) as long after a ChatGPT send was held for its image.
   */
  static async enqueueUploadMissCheck(
    task: { ticketId?: string; userId: string; workspaceId: string; postIds: string[]; awaitingSend?: true },
    delaySeconds: number
  ): Promise<string> {
    if (!this.projectId) throw new Error('NEXT_PUBLIC_PROJECT_ID environment variable is required');
    if (!this.location) throw new Error('NEXT_PUBLIC_LOCATION environment variable is required');
    const queue = process.env.CLOUD_TASKS_WEBHOOKS_QUEUE;
    if (!queue) throw new Error('CLOUD_TASKS_WEBHOOKS_QUEUE environment variable is required');

    const parent = client.queuePath(this.projectId, this.location, queue);
    const url = `${this.getServiceUrl()}/api/internal/media/upload-miss`;
    const [response] = await client.createTask({
      parent,
      task: {
        httpRequest: {
          httpMethod: 'POST' as const,
          url,
          headers: { 'Content-Type': 'application/json' },
          body: Buffer.from(JSON.stringify(task)).toString('base64'),
          oidcToken: {
            serviceAccountEmail: this.getServiceAccountEmail(),
            audience: this.getTokenAudience(url),
          },
        },
        scheduleTime: { seconds: Math.floor(Date.now() / 1000) + delaySeconds },
        // A few Firestore reads and one PostHog capture.
        dispatchDeadline: { seconds: 60 },
      },
    });
    return response.name!;
  }

  /**
   * One early metrics read of a just-published post (`earlyReadNow`), on the
   * webhooks queue with the other light, delayed tasks: never in a publish's
   * way. One network read and a few Firestore writes.
   */
  static async enqueueMetricsEarlyRead(task: { postId: string }, delaySeconds: number): Promise<string> {
    if (!this.projectId) throw new Error('NEXT_PUBLIC_PROJECT_ID environment variable is required');
    if (!this.location) throw new Error('NEXT_PUBLIC_LOCATION environment variable is required');
    const queue = process.env.CLOUD_TASKS_WEBHOOKS_QUEUE;
    if (!queue) throw new Error('CLOUD_TASKS_WEBHOOKS_QUEUE environment variable is required');

    const parent = client.queuePath(this.projectId, this.location, queue);
    const url = `${this.getServiceUrl()}/api/internal/metrics/early-read`;
    const [response] = await client.createTask({
      parent,
      task: {
        httpRequest: {
          httpMethod: 'POST' as const,
          url,
          headers: { 'Content-Type': 'application/json' },
          body: Buffer.from(JSON.stringify(task)).toString('base64'),
          oidcToken: {
            serviceAccountEmail: this.getServiceAccountEmail(),
            audience: this.getTokenAudience(url),
          },
        },
        scheduleTime: { seconds: Math.floor(Date.now() / 1000) + delaySeconds },
        dispatchDeadline: { seconds: 120 },
      },
    });
    return response.name!;
  }

  /**
   * Cancel a scheduled task. Returns true if cancelled, false if already
   * executed / never existed.
   */
  static async cancelScheduledPost(taskName: string): Promise<boolean> {
    // A deferred post has no task yet; clearing its `cloudTaskName` (which
    // every caller does) is the whole cancel.
    if (isDeferredTaskName(taskName)) return true;
    this.validateConfig();
    try {
      await client.deleteTask({ name: taskName });
      console.log(`Task ${taskName} cancelled`);
      return true;
    } catch (error: unknown) {
      const taskError = error as { code?: number; details?: string };
      if (taskError?.code === 5 || taskError?.details === 'Requested entity was not found.') {
        console.log(`Task ${taskName} not found (may have already been executed or cancelled)`);
        return false;
      }
      console.error('Error cancelling task:', error);
      throw error;
    }
  }

  /**
   * Reschedule a post: cancel the old task and create a new one.
   */
  static async updateScheduledPost(
    oldTaskName: string | null,
    postId: string,
    newScheduledFor: Date,
    platform: string,
  ): Promise<string> {
    // `cancelScheduledPost` and `schedulePost` each check the config for the
    // task they touch, so a deferred post on the emulators reschedules too.
    if (oldTaskName) {
      await this.cancelScheduledPost(oldTaskName);
    }
    return await this.schedulePost(postId, newScheduledFor, platform);
  }

  private static getServiceUrl(): string {
    let serviceUrl = process.env.CLOUD_TASKS_TARGET_URL || process.env.APP_URL || '';

    if (!serviceUrl) {
      throw new Error('CLOUD_TASKS_TARGET_URL or APP_URL environment variable is required for Cloud Tasks');
    }

    if (!serviceUrl.startsWith('https://') && !serviceUrl.startsWith('http://')) {
      serviceUrl = `https://${serviceUrl}`;
    }

    // A localhost target is kept as given: tasks are never sent to another
    // deployment on a guess. It used to be swapped for Antwork's own dev host,
    // which would have sent a self-hosted copy's publish tasks to Antwork's
    // dev service. Cloud Tasks cannot reach localhost, so say so; a local run
    // with a real queue sets CLOUD_TASKS_TARGET_URL to a public URL (an ngrok
    // domain, or the deployment it shares a database with).
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(serviceUrl)) {
      console.warn(
        'Cloud Tasks target %s is localhost, which Cloud Tasks cannot reach; set CLOUD_TASKS_TARGET_URL to a public URL',
        serviceUrl
      );
    }

    return serviceUrl;
  }
}
