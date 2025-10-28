/**
 * Status color constants for posts
 * Use these throughout the app for consistent styling
 */

export const POST_STATUS_COLORS = {
  draft: {
    bg: 'bg-gray-50',
    text: 'text-gray-700',
    border: 'border-gray-200',
    icon: 'text-gray-600',
    full: 'bg-gray-50 text-gray-700 border-gray-200'
  },
  scheduled: {
    bg: 'bg-blue-50',
    text: 'text-blue-700',
    border: 'border-blue-200',
    icon: 'text-blue-600',
    full: 'bg-blue-50 text-blue-700 border-blue-200'
  },
  published: {
    bg: 'bg-green-50',
    text: 'text-green-700',
    border: 'border-green-200',
    icon: 'text-green-600',
    full: 'bg-green-50 text-green-700 border-green-200'
  },
  failed: {
    bg: 'bg-red-50',
    text: 'text-red-700',
    border: 'border-red-200',
    icon: 'text-red-600',
    full: 'bg-red-50 text-red-700 border-red-200'
  }
} as const

export type PostStatus = keyof typeof POST_STATUS_COLORS

export function getStatusColor(status: PostStatus): string {
  return POST_STATUS_COLORS[status]?.full || POST_STATUS_COLORS.draft.full
}

export function getStatusIconColor(status: PostStatus): string {
  return POST_STATUS_COLORS[status]?.icon || POST_STATUS_COLORS.draft.icon
}

