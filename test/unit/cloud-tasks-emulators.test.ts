/**
 * A fresh clone on the Firebase emulators has no Cloud Tasks queue. Scheduling
 * there stores the post with the `deferred:` sentinel instead of throwing, and
 * publish now sends the publish request itself. Anywhere else a missing queue
 * still throws.
 */

const createTask = jest.fn(async () => [{ name: 'projects/p/locations/l/queues/q/tasks/t1' }])
jest.mock('@google-cloud/tasks', () => ({
  CloudTasksClient: jest.fn().mockImplementation(() => ({
    createTask: (...a: unknown[]) => createTask(...(a as [])),
    deleteTask: jest.fn(),
    queuePath: () => 'projects/p/locations/l/queues/q',
  })),
}))

type Service = typeof import('@/services/cloud-tasks-service').CloudTasksService

const ENV_KEYS = ['CLOUD_TASKS_POSTS_SCHEDULER_QUEUE', 'FIRESTORE_EMULATOR_HOST', 'APP_URL', 'NEXT_PUBLIC_PROJECT_ID', 'NEXT_PUBLIC_LOCATION'] as const
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]))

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

const fetchMock = jest.fn(async () => new Response('{}'))
const realFetch = global.fetch
const quiet = jest.spyOn(console, 'log').mockImplementation(() => {})

beforeEach(() => {
  createTask.mockClear()
  fetchMock.mockClear()
  global.fetch = fetchMock as unknown as typeof fetch
})

afterAll(() => {
  global.fetch = realFetch
  quiet.mockRestore()
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
})

const later = () => new Date(Date.now() + 2 * 24 * 3600 * 1000)

describe('Cloud Tasks with no queue on the emulators', () => {
  it('stores a scheduled post with the deferred sentinel and sends nothing', async () => {
    const service = loadService({ FIRESTORE_EMULATOR_HOST: '127.0.0.1:8637' })
    await expect(service.schedulePost('post1', later(), 'threads')).resolves.toBe('deferred:post1')
    expect(createTask).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('publishes now by posting to its own publish route with the local token', async () => {
    const service = loadService({ FIRESTORE_EMULATOR_HOST: '127.0.0.1:8637', APP_URL: 'http://localhost:3000/' })
    await expect(service.schedulePost('post2', new Date(), 'x', true)).resolves.toBe('deferred:post2')
    expect(createTask).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/api/posts/publish/x',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ postId: 'post2' }),
        headers: expect.objectContaining({ Authorization: 'Bearer local-dev' }),
      })
    )
  })

  it('reschedules and cancels such a post without a queue', async () => {
    const service = loadService({ FIRESTORE_EMULATOR_HOST: '127.0.0.1:8637' })
    await expect(service.updateScheduledPost('deferred:post3', 'post3', later(), 'threads')).resolves.toBe('deferred:post3')
    await expect(service.cancelScheduledPost('deferred:post3')).resolves.toBe(true)
  })

  it('still throws off the emulators', async () => {
    const service = loadService({})
    await expect(service.schedulePost('post4', later(), 'threads')).rejects.toThrow('CLOUD_TASKS_POSTS_SCHEDULER_QUEUE')
    await expect(service.schedulePost('post4', new Date(), 'threads', true)).rejects.toThrow('CLOUD_TASKS_POSTS_SCHEDULER_QUEUE')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('uses the queue on the emulators when one is configured', async () => {
    process.env.CLOUD_TASKS_SERVICE_ACCOUNT = 'sa@p.iam.gserviceaccount.com'
    const service = loadService({ FIRESTORE_EMULATOR_HOST: '127.0.0.1:8637', CLOUD_TASKS_POSTS_SCHEDULER_QUEUE: 'q', APP_URL: 'https://example.test' })
    await expect(service.schedulePost('post5', later(), 'threads')).resolves.toBe('projects/p/locations/l/queues/q/tasks/t1')
    expect(fetchMock).not.toHaveBeenCalled()
    delete process.env.CLOUD_TASKS_SERVICE_ACCOUNT
  })
})

// A module, so `load` stays out of the other test files' global scope.
export {}
