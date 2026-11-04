import { cashtagLimitProblem, findCashtags } from '@/lib/platforms/common/cashtag-rules'
import { checkTextForPublish } from '@/lib/posts/post-readiness'
import { parsePlatformError, wasRecognised } from '@/lib/platforms/common/error-parser'
import { failureKind } from '@/lib/posts/failure-kind'

// The 403 X returned in prd on 2026-11-04, as the X publisher wraps it.
const X_CASHTAG_403 =
  'X API auth error (403): token may be expired or missing scopes. {"detail":"Posts are limited to a maximum of one cashtag ($SYMBOL). Please remove the extra cashtags.","status":403}'

describe('findCashtags', () => {
  it('finds symbols, not money or words', () => {
    expect(findCashtags('$AAPL and $tsla, $BRK.B')).toEqual(['$AAPL', '$TSLA', '$BRK.B'])
    expect(findCashtags('costs $5, or US$10, or $1.5k')).toEqual([])
    expect(findCashtags('a$b and $TOOLONGG')).toEqual([])
  })

  it('counts a repeated symbol once', () => {
    expect(findCashtags('$AAPL up, $aapl down')).toEqual(['$AAPL'])
  })
})

describe('cashtagLimitProblem', () => {
  it('X allows one', () => {
    expect(cashtagLimitProblem('x', 'buy $AAPL')).toBeNull()
    expect(cashtagLimitProblem('x', '$AAPL vs $TSLA')).toEqual({ limit: 1, count: 2 })
  })

  it('other platforms have no limit', () => {
    expect(cashtagLimitProblem('linkedin', '$AAPL vs $TSLA')).toBeNull()
  })

  it('is refused at schedule and publish time', () => {
    expect(checkTextForPublish('x', '$AAPL vs $TSLA')).toMatchObject({ error: 'too_many_cashtags', limit: 1, count: 2 })
    expect(checkTextForPublish('x', 'just $AAPL')).toBeNull()
  })
})

describe("X's cashtag 403", () => {
  it('is recognised as a content fix, not a reconnect', () => {
    const parsed = parsePlatformError(new Error(X_CASHTAG_403), 'x')
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.actionableAdvice).toContain('connection is fine')
    expect(failureKind('x', parsed)).toBe('fix')
  })
})
