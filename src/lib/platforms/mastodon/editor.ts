import type { SocialAccount } from '@/types/database';
import { instanceUrlFor, mastodon, tokenFor } from './api';

interface MastodonStatus {
  media_attachments?: { id: string }[];
  sensitive?: boolean;
  spoiler_text?: string;
  language?: string | null;
}

/**
 * Change a live status: `PUT /api/v1/statuses/:id` (Mastodon 3.5+). The
 * status is read first and its attachments, content warning and language sent
 * back, so only the text changes: the docs leave unsaid what an edit without
 * `media_ids` does to them.
 * https://docs.joinmastodon.org/methods/statuses/#edit
 */
export async function editOnMastodon(account: SocialAccount, platformPostId: string, text: string): Promise<void> {
  const origin = instanceUrlFor(account);
  const token = tokenFor(account);
  const path = `/api/v1/statuses/${encodeURIComponent(platformPostId)}`;
  const current = await mastodon<MastodonStatus>(origin, path, { token });
  await mastodon(origin, path, {
    method: 'PUT',
    token,
    json: {
      status: text,
      media_ids: (current?.media_attachments ?? []).map((m) => m.id),
      sensitive: current?.sensitive ?? false,
      spoiler_text: current?.spoiler_text ?? '',
      ...(current?.language ? { language: current.language } : {}),
    },
  });
}
