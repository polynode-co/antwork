/**
 * A network failure reaching Telegram (undici's `TypeError: fetch failed`) on
 * a read is retried once, then answered as Telegram's 503; a send is never
 * retried, since the first request may already have posted.
 */
import { TelegramApiError, callTelegram } from '@/lib/platforms/telegram/api'

const fetchMock = jest.fn()
const netFail = () => Object.assign(new TypeError('fetch failed'), { cause: new Error('ETIMEDOUT') })
const ok = (result: unknown) => ({ ok: true, status: 200, statusText: 'OK', json: async () => ({ ok: true, result }) })

beforeEach(() => {
  process.env.TELEGRAM_BOT_TOKEN = '123:abc'
  fetchMock.mockReset()
  global.fetch = fetchMock as unknown as typeof fetch
  jest.spyOn(console, 'warn').mockImplementation(() => {})
})

it('retries a read once after a network failure', async () => {
  fetchMock.mockRejectedValueOnce(netFail()).mockResolvedValueOnce(ok({ id: 1, type: 'channel' }))
  await expect(callTelegram('getChat', { chat_id: '@x' })).resolves.toEqual({ id: 1, type: 'channel' })
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

it('answers a read that fails twice as Telegram 503, not a raw TypeError', async () => {
  fetchMock.mockRejectedValue(netFail())
  const error = await callTelegram('getChatMember', { chat_id: '@x', user_id: 1 }).catch((e) => e)
  expect(error).toBeInstanceOf(TelegramApiError)
  expect((error as TelegramApiError).code).toBe(503)
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

it('never retries a send', async () => {
  fetchMock.mockRejectedValue(netFail())
  await expect(callTelegram('sendMessage', { chat_id: '@x', text: 'hi' })).rejects.toThrow(TypeError)
  expect(fetchMock).toHaveBeenCalledTimes(1)
})
