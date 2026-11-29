'use client'

import { toast } from 'sonner'

type Translate = (key: 'title' | 'description' | 'view') => string

/**
 * The answer to an edit, reschedule or Publish now refused because the post
 * already published (`isAlreadyPublishedRefusal`, #3613): not an error and
 * not "try again", since the page was only showing a stale copy. The caller
 * reads its posts again so the post shows as published.
 *
 * `t` is `useTranslations('posts.alreadyPublished')`. `onView` adds View post,
 * for a page that is not the post's own.
 */
export function sayAlreadyPublished(t: Translate, onView?: () => void): void {
  toast.info(t('title'), {
    id: 'post-already-published',
    description: t('description'),
    duration: 10000,
    ...(onView ? { action: { label: t('view'), onClick: onView } } : {}),
  })
}
