/**
 * A copy with no Cloud Tasks queue: a fresh clone on the Firebase emulators,
 * or a self-hosted copy with `CRON_SECRET`. Scheduling there stores the post
 * with the `deferred:` sentinel instead of throwing (`/api/cron/publish-due`
 * publishes it when due), and publish now records its first delivery and
 * sends the publish request itself. Anywhere else a missing queue still throws.
 */

const createTask = jest.fn(async () => [{ name: 'projects/p/locations/l/queues/q/tasks/t1' }])
jest.mock('@google-cloud/tasks', () => ({
  CloudTasksClient: jest.fn().mockImplementation(() => ({
    createTask: (...a: unknown[]) => createTask(...(a as [])),
    deleteTask: jest.fn(),
    queuePath: () => 'projects/p/locations/l/queues/q',
  })),
}))

const postUpdate = jest.fn(async (_data: Record<string, unknown>) => undefined)
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: () => ({ doc: () => ({ update: (d: Record<string, unknown>) => postUpdate(d) }) }) }),
}))

type Service = typeof import('@/services/cloud-tasks-service').CloudTasksService

const ENV_KEYS = [
  'CLOUD_TASKS_POSTS_SCHEDULER_QUEUE',
  'CLOUD_TASKS_SERVICE_ACCOUNT',
  'CLOUD_TASKS_TARGET_URL',
  'CRON_SECRET',
  'FIRESTORE_EMULATOR_HOST',
  'APP_URL',
  'NEXT_PUBLIC_PROJECT_ID',
  'NEXT_PUBLIC_LOCATION',
] as const
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]))

const SECRET = 'a'.repeat(40)

// The queue is read when the module loads, so each case loads its own copy.
function loadService(env: Partial<Record<(typeof ENV_KEYS)[number], string>>): Service {
  for (const key of ENV_KEYS) delete process.env[key]
  process.env.NEXT_PUBLIC_PROJECT_ID = 'p'
  process.env.NEXT_PUBLIC_LOCATION = 'l'
  Object.assign(process.env, env)
  let service: Service | undefined
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    service = (require('@/services/cloud-tasks-service') as typeof import('@/services/cloud-tasks-service')).CloudTasksService
  })
  return service!
}

const fetchMock = jest.fn(async (_url: string, _init?: RequestInit) => new Response('{}'))
const realFetch = global.fetch
const quiet = jest.spyOn(console, 'log').mockImplementation(() => {})
const quietWarn = jest.spyOn(console, 'warn').mockImplementation(() => {})

beforeEach(() => {
  createTask.mockClear()
  fetchMock.mockClear()
  postUpdate.mockClear()
  quietWarn.mockClear()
  global.fetch = fetchMock as unknown as typeof fetch
})

afterAll(() => {
  global.fetch = realFetch
  quiet.mockRestore()
  quietWarn.mockRestore()
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
})

const later = () => new Date(Date.now() + 2 * 24 * 3600 * 1000)

describe('Cloud Tasks with no queue', () => {
  it('stores a scheduled post with the deferred sentinel and sends nothing', async () => {
    const service = loadService({ FIRESTORE_EMULATOR_HOST: '127.0.0.1:8637' })
    await expect(service.schedulePost('post1', later(), 'threads')).resolves.toBe('deferred:post1')
    expect(createTask).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('publishes now on the emulators: records attempt 0 and posts to its own publish route with the local token', async () => {
    const service = loadService({ FIRESTORE_EMULATOR_HOST: '127.0.0.1:8637', APP_URL: 'http://localhost:3000/' })
    await expect(service.schedulePost('post2', new Date(), 'x', true)).resolves.toBe('deferred:post2')
    expect(createTask).not.toHaveBeenCalled()
    expect(postUpdate).toHaveBeenCalledWith({ queuelessDispatch: expect.objectContaining({ attempt: 0 }) })
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/api/posts/publish/x',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ postId: 'post2' }),
        headers: expect.objectContaining({ Authorization: 'Bearer local-dev', 'X-CloudTasks-TaskRetryCount': '0' }),
      })
    )
  })

  it('publishes without a queue off the emulators when CRON_SECRET is set, authenticated with it', async () => {
    const service = loadService({ CRON_SECRET: SECRET, APP_URL: 'https://antwork.self.test' })
    await expect(service.schedulePost('post6', later(), 'threads')).resolves.toBe('deferred:post6')
    await expect(service.schedulePost('post7', new Date(), 'threads', true)).resolves.toBe('deferred:post7')
    expect(createTask).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe('https://antwork.self.test/api/posts/publish/threads')
    expect((fetchMock.mock.calls[0][1]?.headers as Record<string, string>).Authorization).toBe(`Bearer ${SECRET}`)
  })

  it('ignores a CRON_SECRET too short to be one', async () => {
    const service = loadService({ CRON_SECRET: 'changeme' })
    await expect(service.schedulePost('post8', later(), 'threads')).rejects.toThrow('CLOUD_TASKS_POSTS_SCHEDULER_QUEUE')
  })

  it('reschedules and cancels such a post without a queue', async () => {
    const service = loadService({ FIRESTORE_EMULATOR_HOST: '127.0.0.1:8637' })
    await expect(service.updateScheduledPost('deferred:post3', 'post3', later(), 'threads')).resolves.toBe('deferred:post3')
    await expect(service.cancelScheduledPost('deferred:post3')).resolves.toBe(true)
  })

  it('still throws off the emulators with no CRON_SECRET', async () => {
    const service = loadService({})
    await expect(service.schedulePost('post4', later(), 'threads')).rejects.toThrow('CLOUD_TASKS_POSTS_SCHEDULER_QUEUE')
    await expect(service.schedulePost('post4', new Date(), 'threads', true)).rejects.toThrow('CLOUD_TASKS_POSTS_SCHEDULER_QUEUE')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('uses the queue when one is configured, CRON_SECRET or not', async () => {
    const service = loadService({
      FIRESTORE_EMULATOR_HOST: '127.0.0.1:8637',
      CRON_SECRET: SECRET,
      CLOUD_TASKS_POSTS_SCHEDULER_QUEUE: 'q',
      CLOUD_TASKS_SERVICE_ACCOUNT: 'sa@p.iam.gserviceaccount.com',
      APP_URL: 'https://example.test',
    })
    await expect(service.schedulePost('post5', later(), 'threads')).resolves.toBe('projects/p/locations/l/queues/q/tasks/t1')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('Cloud Tasks target URL', () => {
  const taskUrl = () => (createTask.mock.calls[0] as unknown as [{ task: { httpRequest: { url: string } } }])[0].task.httpRequest.url

  it('keeps a localhost APP_URL instead of sending tasks to another deployment, and warns', async () => {
    const service = loadService({
      CLOUD_TASKS_POSTS_SCHEDULER_QUEUE: 'q',
      CLOUD_TASKS_SERVICE_ACCOUNT: 'sa@p.iam.gserviceaccount.com',
      APP_URL: 'http://localhost:3000',
    })
    await service.schedulePost('post9', later(), 'threads')
    expect(taskUrl()).toBe('http://localhost:3000/api/posts/publish/threads')
    expect(quietWarn).toHaveBeenCalledWith(expect.stringContaining('CLOUD_TASKS_TARGET_URL'), 'http://localhost:3000')
  })

  it('sends tasks to CLOUD_TASKS_TARGET_URL when set', async () => {
    const service = loadService({
      CLOUD_TASKS_POSTS_SCHEDULER_QUEUE: 'q',
      CLOUD_TASKS_SERVICE_ACCOUNT: 'sa@p.iam.gserviceaccount.com',
      APP_URL: 'http://localhost:3000',
      CLOUD_TASKS_TARGET_URL: 'https://tunnel.example.test',
    })
    await service.schedulePost('post10', later(), 'threads')
    expect(taskUrl()).toBe('https://tunnel.example.test/api/posts/publish/threads')
    expect(quietWarn).not.toHaveBeenCalled()
  })
})

// A module, so `load` stays out of the other test files' global scope.
export {}
