'use client'

import React from 'react'
import Image from 'next/image'
import { Link } from '@/i18n/routing'
import { useTranslations } from 'next-intl'
import { CornerDownRight, Plus, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { SocialAccount } from '@/types/database'
import { getPlatformDisplayName, getPlatformLogo } from '@/lib/platform-utils'
import { billingHref } from '@/lib/billing/billing-link'
import { firstCommentMax } from '@/lib/platforms/common/first-comment'
import { supportsThreadChain, THREAD_MAX_EXTRA_PARTS } from '@/lib/platforms/common/thread-chain'
import { THREADS_REPLY_CONTROLS } from '@/lib/platforms/threads/reply-control'
import { topicTagProblem } from '@/lib/platforms/threads/topic-tag'
import { validateTextForPlatform, type Platform } from '@/lib/platforms/common/text-validations'
import { firstCommentAccessKey } from '@/lib/access/flags'
import { useAuth } from '@/components/auth/auth-context'
import { useFirstCommentLocked } from '@/hooks/use-first-comment-locked'
import { useAutoGrow } from '@/hooks/use-auto-grow'

/**
 * What goes out after the post, under the post (#2992): the first comment
 * (LinkedIn, Instagram, Facebook, YouTube, Threads, Bluesky, Mastodon) and an X
 * thread's replies.
 *
 * They used to live only in the sidebar's Options tab, which opens on Preview,
 * so a post carrying "links in the first reply" looked as if it had none, and
 * a reply an AI set over MCP was invisible to the person reviewing the post.
 * This is now their only editor; it writes the same `platformMetadata` fields
 * (`firstComment`, `threadParts`) through the same callbacks.
 */

const replyBoxClass =
  'w-full min-w-0 resize-none overflow-y-hidden rounded-[4px] border border-rule bg-white px-2.5 py-2 font-sans text-[13.5px] leading-5 text-ink placeholder:text-ink-muted focus:outline-none focus:border-ink disabled:opacity-50 disabled:cursor-not-allowed'

/** A reply box stops growing here (about 16 lines) and scrolls. */
export const REPLY_BOX_MAX_HEIGHT = 340

/**
 * A reply's text box: two lines when empty, and as tall as its text once it
 * has some, like the caption box above it, so a thread an AI drafted opens
 * with every reply readable.
 */
function ReplyBox({ value, ...props }: Omit<React.ComponentProps<'textarea'>, 'value' | 'rows' | 'className'> & { value: string }) {
  const ref = React.useRef<HTMLTextAreaElement>(null)
  useAutoGrow(ref, value, REPLY_BOX_MAX_HEIGHT)
  return <textarea ref={ref} value={value} rows={2} className={replyBoxClass} {...props} />
}

function Counter({ count, max }: { count: number; max: number }) {
  return (
    <span className={cn('font-mono text-[10px] tabular-nums', count > max ? 'text-danger' : 'text-ink-muted')}>
      {count}/{max}
    </span>
  )
}

function AddButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex items-center gap-1.5 self-start rounded-[4px] px-1.5 py-1 font-sans text-[12.5px] text-ink-soft hover:bg-band hover:text-ink disabled:opacity-50 disabled:cursor-not-allowed"
    >
      <Plus className="h-3.5 w-3.5" aria-hidden />
      {label}
    </button>
  )
}

function RemoveButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="h-5 w-5 flex items-center justify-center rounded-[3px] text-ink-muted hover:bg-band hover:text-ink disabled:opacity-50"
    >
      <X className="h-3 w-3" aria-hidden />
    </button>
  )
}

function ThreadReplies({
  parts,
  onChange,
  disabled,
}: {
  parts: string[]
  onChange: (parts: string[]) => void
  disabled: boolean
}) {
  const t = useTranslations('compose.actions')
  const canAdd = !disabled && parts.length < THREAD_MAX_EXTRA_PARTS
  return (
    <div className="flex flex-col gap-2">
      {parts.map((part, index) => {
        const check = validateTextForPlatform('x' as Platform, part)
        return (
          <div key={index} className="flex gap-2">
            <CornerDownRight className="mt-2 h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="flex items-center justify-between gap-3">
                <span className="font-sans text-[11.5px] font-semibold text-ink-soft">
                  {t('thread.partLabel', { number: index + 2 })}
                </span>
                <span className="flex items-center gap-2">
                  <Counter count={check.characterCount} max={check.maxLength} />
                  <RemoveButton
                    label={t('thread.remove', { number: index + 2 })}
                    onClick={() => onChange(parts.filter((_, i) => i !== index))}
                    disabled={disabled}
                  />
                </span>
              </span>
              <ReplyBox
                value={part}
                onChange={(e) => {
                  const next = [...parts]
                  next[index] = e.target.value
                  onChange(next)
                }}
                placeholder={t('thread.placeholder')}
                disabled={disabled}
                aria-label={t('thread.partLabel', { number: index + 2 })}
              />
            </div>
          </div>
        )
      })}
      {parts.length >= THREAD_MAX_EXTRA_PARTS ? (
        <p className="font-sans text-[11.5px] text-ink-muted">{t('thread.max', { max: THREAD_MAX_EXTRA_PARTS + 1 })}</p>
      ) : (
        <AddButton label={t('thread.add')} onClick={() => canAdd && onChange([...parts, ''])} disabled={!canAdd} />
      )}
    </div>
  )
}

function FirstComment({
  platform,
  value,
  onChange,
  disabled,
  locked,
  available,
  needsReconnect,
  accountName,
  workspaceId,
}: {
  platform: string
  value: string | undefined
  onChange: (text: string) => void
  disabled: boolean
  locked: boolean
  /** False where the publish would skip it: a permission Antwork's access on this network does not have. */
  available: boolean
  /** The network would refuse it until this account is reconnected (#3371). */
  needsReconnect: boolean
  accountName: string
  workspaceId: string
}) {
  const t = useTranslations('compose.actions')
  const notYet = (
    <p className="font-sans text-[11.5px] leading-4 text-ink-muted">
      {t('firstCommentNotYet', {
        network: getPlatformDisplayName(platform),
        company: platform === 'youtube' ? 'Google' : 'Meta',
      })}
    </p>
  )
  // Open while it holds text, or once "Add first comment" was pressed.
  const [opened, setOpened] = React.useState(false)
  const max = firstCommentMax(platform) ?? 0
  const text = value ?? ''
  const open = opened || text.length > 0

  // Nothing to post yet on this network: say so rather than offer a box
  // whose text the publish would skip.
  if (!open && !available) return notYet
  if (!open) {
    return (
      <AddButton label={t('addFirstComment')} onClick={() => setOpened(true)} disabled={disabled} />
    )
  }
  return (
    <div className="flex gap-2">
      <CornerDownRight className="mt-2 h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex items-center justify-between gap-3">
          <span
            className="font-sans text-[11.5px] font-semibold text-ink-soft"
            title={t(platform === 'youtube' ? 'tooltips.firstCommentYoutube' : 'tooltips.firstComment')}
          >
            {t('firstComment')}
          </span>
          <span className="flex items-center gap-2">
            {max > 0 && <Counter count={text.length} max={max} />}
            <RemoveButton
              label={t('removeFirstComment')}
              onClick={() => {
                onChange('')
                setOpened(false)
              }}
              disabled={disabled}
            />
          </span>
        </span>
        <ReplyBox
          value={text}
          onChange={(e) => onChange(e.target.value)}
          placeholder={t('firstCommentPlaceholder')}
          maxLength={max || undefined}
          disabled={disabled || locked}
          aria-label={t('firstComment')}
          autoFocus={opened && text.length === 0}
        />
        {!available && notYet}
        {available && locked && (
          <p className="font-sans text-[11.5px] leading-4 text-ink-muted">
            {t('firstCommentLocked')}{' '}
            <Link href={billingHref({ plan: 'builder', reason: 'comments', workspaceId })} className="underline underline-offset-2 text-ink">
              {t('firstCommentLockedCta')}
            </Link>
          </p>
        )}
        {/* Free is said first: a reconnect there would post nothing either. In a
            new tab, so the post being written stays open. */}
        {available && !locked && needsReconnect && (
          <p className="font-sans text-[11.5px] leading-4 text-ink-muted" data-testid="first-comment-reconnect">
            {t('firstCommentReconnect', { network: getPlatformDisplayName(platform), accountName })}{' '}
            <Link
              href={`/workspace/${workspaceId}/connections`}
              target="_blank"
              rel="noopener"
              className="underline underline-offset-2 text-ink"
            >
              {t('firstCommentReconnectCta')}
            </Link>
          </p>
        )}
      </div>
    </div>
  )
}

/** Threads: who can reply, set on the post as it goes out (`threads/reply-control.ts`). */
function ReplyControl({
  value,
  onChange,
  disabled,
}: {
  value: string | undefined
  onChange: (value: string) => void
  disabled: boolean
}) {
  const t = useTranslations('compose.actions.replyControl')
  const current = value && THREADS_REPLY_CONTROLS.includes(value) ? value : 'everyone'
  return (
    <label className="flex flex-wrap items-center gap-2" title={t('hint')}>
      <span className="font-sans text-[11.5px] font-semibold text-ink-soft">{t('label')}</span>
      <select
        value={current}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        data-testid="threads-reply-control"
        className="h-7 rounded-[4px] border border-rule bg-white px-2 font-sans text-[12.5px] text-ink focus:outline-none focus:border-ink disabled:opacity-50"
      >
        {THREADS_REPLY_CONTROLS.map((option) => (
          <option key={option} value={option}>
            {t(option)}
          </option>
        ))}
      </select>
    </label>
  )
}

/** Threads: the post's one topic, sent as `topic_tag` (`threads/topic-tag.ts`). */
function TopicTag({
  value,
  onChange,
  disabled,
}: {
  value: string | undefined
  onChange: (value: string) => void
  disabled: boolean
}) {
  const t = useTranslations('compose.actions.topicTag')
  const problem = value ? topicTagProblem(value) : null
  return (
    <label className="flex flex-wrap items-center gap-2" title={t('hint')}>
      <span className="font-sans text-[11.5px] font-semibold text-ink-soft">{t('label')}</span>
      <input
        type="text"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        placeholder={t('placeholder')}
        aria-invalid={problem ? true : undefined}
        data-testid="threads-topic-tag"
        className="h-7 w-56 rounded-[4px] border border-rule bg-white px-2 font-sans text-[12.5px] text-ink focus:outline-none focus:border-ink disabled:opacity-50 aria-[invalid=true]:border-red-500"
      />
      {problem && <span className="font-sans text-[11.5px] text-red-600">{t('invalid')}</span>}
    </label>
  )
}

export function PostReplies({
  accounts,
  showAccountNames,
  firstComments = {},
  onFirstCommentChange,
  threadParts = {},
  onThreadPartsChange,
  replyControls = {},
  onReplyControlChange,
  topicTags = {},
  onTopicTagChange,
  disabled = false,
  workspaceId,
}: {
  /** Already filtered with `accountsWithReplies`. */
  accounts: SocialAccount[]
  /** Label each block with its account: several accounts are shown at once. */
  showAccountNames: boolean
  firstComments?: Record<string, string>
  onFirstCommentChange?: (accountId: string, text: string) => void
  threadParts?: Record<string, string[]>
  onThreadPartsChange?: (accountId: string, parts: string[]) => void
  replyControls?: Record<string, string>
  onReplyControlChange?: (accountId: string, value: string) => void
  topicTags?: Record<string, string>
  onTopicTagChange?: (accountId: string, value: string) => void
  disabled?: boolean
  workspaceId: string
}) {
  const { access } = useAuth()
  const firstCommentLocked = useFirstCommentLocked()
  if (accounts.length === 0) return null
  return (
    <div className="flex flex-col gap-3 border-t border-rule px-4 py-3" data-testid="post-replies">
      {accounts.map(account => {
        const platform = account.platform.toLowerCase()
        const logo = getPlatformLogo(account.platform)
        return (
          <div key={account.id} className="flex flex-col gap-1.5">
            {showAccountNames && (
              <span className="flex items-center gap-1.5 font-sans text-[11.5px] text-ink-muted">
                {logo && <Image src={logo} alt="" width={12} height={12} className="h-3 w-3 object-contain" />}
                <span className="truncate">{account.accountName}</span>
              </span>
            )}
            {supportsThreadChain(platform) ? (
              <ThreadReplies
                parts={threadParts[account.id] ?? []}
                onChange={(parts) => onThreadPartsChange?.(account.id, parts)}
                disabled={disabled}
              />
            ) : (
              <FirstComment
                platform={platform}
                value={firstComments[account.id]}
                onChange={(text) => onFirstCommentChange?.(account.id, text)}
                disabled={disabled}
                locked={firstCommentLocked}
                available={access.firstCommentPlatforms.includes(firstCommentAccessKey(account))}
                needsReconnect={account.firstCommentNeedsReconnect === true}
                accountName={account.accountName || account.accountHandle || getPlatformDisplayName(platform)}
                workspaceId={workspaceId}
              />
            )}
            {platform === 'threads' && (
              <ReplyControl
                value={replyControls[account.id]}
                onChange={(value) => onReplyControlChange?.(account.id, value)}
                disabled={disabled}
              />
            )}
            {platform === 'threads' && (
              <TopicTag
                value={topicTags[account.id]}
                onChange={(value) => onTopicTagChange?.(account.id, value)}
                disabled={disabled}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}

/** The sidebar preview: what follows the post on this account, as it will read. */
export function PreviewReplies({
  account,
  firstComment,
  threadParts,
}: {
  account: SocialAccount
  firstComment?: string
  threadParts?: string[]
}) {
  const t = useTranslations('compose.actions')
  const platform = account.platform.toLowerCase()
  const items = supportsThreadChain(platform)
    ? (threadParts ?? []).filter(part => part.trim()).map((text, i) => ({ label: t('thread.partLabel', { number: i + 2 }), text }))
    : firstComment?.trim() ? [{ label: t('firstComment'), text: firstComment }] : []
  if (items.length === 0) return null
  return (
    <div className="mt-2 flex flex-col gap-2" data-testid="preview-replies">
      {items.map((item, i) => (
        <div key={i} className="flex gap-2 rounded-[6px] border border-rule bg-white px-3 py-2">
          <CornerDownRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden />
          <div className="min-w-0">
            <p className="font-sans text-[11px] font-semibold text-ink-muted">{item.label}</p>
            <p className="whitespace-pre-wrap break-words font-sans text-[13px] leading-5 text-ink">{item.text}</p>
          </div>
        </div>
      ))}
    </div>
  )
}
