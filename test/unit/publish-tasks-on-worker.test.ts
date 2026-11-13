/**
 * #2870: publish and platform-delete tasks run on the worker service, so a
 * top-of-hour burst of media uploads never shares an instance with page
 * renders. Webhook deliveries stay on the app.
 */
import fs from 'fs'
import path from 'path'
import { describeInfra, readInfra } from '../utils/infra'

type Task = { httpRequest: { url: string; oidcToken: { audience: string } } }
const createTask = jest.fn(async (_req: { task: Task }) => [{ name: 'projects/p/locations/l/queues/q/tasks/t1' }])
jest.mock('@google-cloud/tasks', () => ({
  CloudTasksClient: jest.fn().mockImplementation(() => ({
    createTask: (req: { task: Task }) => createTask(req),
    queuePath: () => 'projects/p/locations/l/queues/q',
  })),
}))

const APP = 'https://app-run-000000000000.europe-west1.run.app'
const WORKER = 'https://worker-run-000000000000.europe-west1.run.app'
const IAP_AUDIENCE = '/projects/000000000000/global/backendServices/123'

process.env.NEXT_PUBLIC_PROJECT_ID = 'p'
process.env.NEXT_PUBLIC_LOCATION = 'l'
process.env.CLOUD_TASKS_POSTS_SCHEDULER_QUEUE = 'q'
process.env.CLOUD_TASKS_WEBHOOKS_QUEUE = 'wq'
process.env.CLOUD_TASKS_SERVICE_ACCOUNT = 'app@p.iam.gserviceaccount.com'
process.env.CLOUD_TASKS_TARGET_URL = APP

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { CloudTasksService } = require('@/services/cloud-tasks-service') as typeof import('@/services/cloud-tasks-service')

const lastTask = () => (createTask.mock.calls.at(-1)![0] as { task: Task }).task.httpRequest

beforeEach(() => {
  createTask.mockClear()
  process.env.CLOUD_TASKS_PUBLISH_TARGET_URL = `${WORKER}/`
  process.env.M2M_TOKEN_AUDIENCE = IAP_AUDIENCE
})

describe('publish and delete tasks', () => {
  it('publish goes to the worker, signed for its own URL rather than the app IAP audience', async () => {
    await CloudTasksService.schedulePost('post1', new Date(), 'instagram', true)
    expect(lastTask().url).toBe(`${WORKER}/api/posts/publish/instagram`)
    expect(lastTask().oidcToken.audience).toBe(`${WORKER}/api/posts/publish/instagram`)
  })

  it('platform delete goes to the worker too', async () => {
    await CloudTasksService.schedulePostDeletion('post1', 'tiktok')
    expect(lastTask().url).toBe(`${WORKER}/api/posts/delete/tiktok`)
    expect(lastTask().oidcToken.audience).toBe(`${WORKER}/api/posts/delete/tiktok`)
  })

  it('without the worker URL (local, before the apply) they go to the app as before', async () => {
    delete process.env.CLOUD_TASKS_PUBLISH_TARGET_URL
    await CloudTasksService.schedulePost('post1', new Date(), 'facebook', true)
    expect(lastTask().url).toBe(`${APP}/api/posts/publish/facebook`)
    expect(lastTask().oidcToken.audience).toBe(IAP_AUDIENCE)
  })
})

describeInfra('terraform keeps the worker able to take the queue', () => {
  const tf = (f: string) => readInfra(`app/${f}`)
  const num = (src: string, key: string) => Number(new RegExp(`${key}\\s*=\\s*(\\d+)`).exec(src)![1])

  it('the app env names the worker URL, which the worker inherits', () => {
    expect(tf('run.tf')).toMatch(/name\s*=\s*"CLOUD_TASKS_PUBLISH_TARGET_URL"\s*\n\s*value\s*=\s*"https:\/\/\$\{var\.app_name\}-worker-run-/)
  })

  it('the app service account, which signs the tasks, may invoke the worker', () => {
    expect(tf('worker.tf')).toMatch(
      /"worker_tasks_invoker"[\s\S]*?worker\.name[\s\S]*?run\.invoker[\s\S]*?app_service_account\.email/
    )
  })

  it('the queue never dispatches more at once than the worker can take, so a burst waits instead of spending attempts on 429s', () => {
    const worker = tf('worker.tf')
    const capacity = num(worker, 'max_instance_count') * num(worker, 'max_instance_request_concurrency')
    const queue = tf('cloud_tasks.tf').split('resource "google_cloud_tasks_queue" "webhooks"')[0]
    expect(num(queue, 'max_concurrent_dispatches')).toBeLessThanOrEqual(capacity)
  })
})
