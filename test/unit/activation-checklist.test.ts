import { activationProgress } from '@/lib/activation-checklist';

const base = { aiSettled: false, accountCount: 0, posts: [] };

describe('activationProgress', () => {
  it('starts at zero with the AI as the next step', () => {
    const p = activationProgress(base);
    expect(p.doneCount).toBe(0);
    expect(p.next).toBe('ai');
  });

  it('checks each step on its own, not in sequence', () => {
    // An account and a hand-written draft, no AI: two done, AI still next.
    const p = activationProgress({ ...base, accountCount: 1, posts: [{ status: 'draft' }] });
    expect(p.done).toEqual({ ai: false, account: true, draft: true, ship: false, results: false });
    expect(p.doneCount).toBe(2);
    expect(p.next).toBe('ai');
  });

  it('counts a scheduled post as shipped, a failed one as not', () => {
    expect(activationProgress({ ...base, posts: [{ status: 'scheduled' }] }).done.ship).toBe(true);
    expect(activationProgress({ ...base, posts: [{ status: 'failed' }] }).done.ship).toBe(false);
  });

  it('needs a published post that has metrics for results', () => {
    const published = activationProgress({ ...base, posts: [{ status: 'published' }] });
    expect(published.done.ship).toBe(true);
    expect(published.done.results).toBe(false);

    const measured = activationProgress({
      ...base,
      posts: [{ status: 'published', metricsUpdatedAt: new Date() }],
    });
    expect(measured.done.results).toBe(true);
  });

  it('is finished, with no next step, once all five are done', () => {
    const p = activationProgress({
      aiSettled: true,
      accountCount: 2,
      posts: [{ status: 'published', metricsUpdatedAt: new Date() }],
    });
    expect(p.doneCount).toBe(5);
    expect(p.next).toBeNull();
  });
});
