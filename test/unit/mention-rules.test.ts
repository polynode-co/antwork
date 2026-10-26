import { countMentions, mentionLimitProblem, mentionLinking } from '@/lib/platforms/common/mention-rules';

describe('mention rules', () => {
  it('says how each platform treats @mentions', () => {
    expect(['x', 'threads', 'instagram', 'tiktok', 'youtube'].map(mentionLinking)).toEqual(
      Array(5).fill('handle'),
    );
    expect(mentionLinking('linkedin')).toBe('tagged');
    expect(mentionLinking('facebook')).toBe('none');
    expect(mentionLinking('pinterest')).toBe('none');
  });

  it('counts handles, not email addresses', () => {
    expect(countMentions('hi @a and @b.c, mail x@y.com')).toBe(2);
  });

  it('caps Instagram at 20 mentions and nobody else', () => {
    const text = Array.from({ length: 21 }, (_, i) => `@u${i}`).join(' ');
    expect(mentionLimitProblem('instagram', text)).toEqual({ limit: 20, count: 21 });
    expect(mentionLimitProblem('instagram', text.replace(' @u20', ''))).toBeNull();
    expect(mentionLimitProblem('x', text)).toBeNull();
  });
});
