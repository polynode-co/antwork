import { signWebhook } from '@/lib/webhooks/sign'
import { generateWebhookSecret, openWebhookSecret, sealWebhookSecret } from '@/lib/webhooks/secret'

describe('webhook signing', () => {
  it('matches the Standard Webhooks reference vector', () => {
    expect(
      signWebhook('whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw', 'msg_p5jXN8AQM9LWM0D4loKWxJek', 1614265330, '{"test": 2432232314}'),
    ).toBe('v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=')
  })

  it('seals and opens a secret, and fails closed without a key', () => {
    const prev = process.env.MCP_CONNECT_SECRET
    process.env.MCP_CONNECT_SECRET = 'test-secret'
    const secret = generateWebhookSecret()
    expect(secret).toMatch(/^whsec_[A-Za-z0-9+/=]{32}$/)
    const sealed = sealWebhookSecret(secret)
    expect(sealed).not.toContain(secret)
    expect(openWebhookSecret(sealed)).toBe(secret)
    expect(openWebhookSecret('garbage')).toBeNull()
    delete process.env.MCP_CONNECT_SECRET
    expect(sealWebhookSecret(secret)).toBeNull()
    process.env.MCP_CONNECT_SECRET = prev
  })
})
