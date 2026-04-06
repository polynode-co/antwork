'use client'

import React, { useMemo } from 'react'
import { Plus, Trash2, PanelLeftClose, PanelLeft } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { AgentConversation } from '@/types/database'

interface ChatConversationSidebarProps {
  conversations: AgentConversation[]
  activeId: string | null
  onSelect: (id: string) => void
  onNew: () => void
  onDelete: (id: string) => void
  isOpen: boolean
  onToggle: () => void
}

function groupByDate(conversations: AgentConversation[]) {
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const yesterday = new Date(today.getTime() - 86400000)
  const week = new Date(today.getTime() - 7 * 86400000)

  const groups: { label: string; items: AgentConversation[] }[] = [
    { label: 'today', items: [] },
    { label: 'yesterday', items: [] },
    { label: 'previous7Days', items: [] },
    { label: 'older', items: [] },
  ]

  for (const c of conversations) {
    const d = c.updatedAt
    if (d >= today) groups[0].items.push(c)
    else if (d >= yesterday) groups[1].items.push(c)
    else if (d >= week) groups[2].items.push(c)
    else groups[3].items.push(c)
  }

  return groups.filter((g) => g.items.length > 0)
}

export function ChatConversationSidebar({
  conversations,
  activeId,
  onSelect,
  onNew,
  onDelete,
  isOpen,
  onToggle,
}: ChatConversationSidebarProps) {
  const t = useTranslations('agent')
  const groups = useMemo(() => groupByDate(conversations), [conversations])

  const groupLabels: Record<string, string> = {
    today: t('today'),
    yesterday: t('yesterday'),
    previous7Days: t('previous7Days'),
    older: t('older'),
  }

  return (
    <>
      {/* Sidebar panel */}
      <div
        className={`${
          isOpen ? 'w-64' : 'w-10'
        } transition-all duration-200 flex-shrink-0 border-r border-gray-200/60 dark:border-[#1a1a1a] bg-gray-50/50 dark:bg-[#111111] h-full overflow-hidden`}
      >
        {/* Collapsed state — just the toggle button */}
        {!isOpen && (
          <div className="flex items-center justify-center pt-3">
            <button
              onClick={onToggle}
              className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-[#1a1a1a] transition-colors"
            >
              <PanelLeft className="h-5 w-5" />
            </button>
          </div>
        )}
        {/* Open state — full sidebar content */}
        {isOpen && (
        <div className="w-64 h-full flex flex-col">
          {/* Header */}
          <div className="flex items-center gap-2 px-3 py-3">
            <button
              onClick={onNew}
              className="flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-gray-200/60 dark:border-[#222222] text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-[#1a1a1a] transition-colors"
            >
              <Plus className="h-4 w-4" />
              {t('newChat')}
            </button>
            <button
              onClick={onToggle}
              className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-[#1a1a1a] transition-colors"
            >
              <PanelLeftClose className="h-5 w-5" />
            </button>
          </div>

          {/* Conversation list */}
          <div className="flex-1 overflow-y-auto px-2 pb-4 agent-chat-scrollbar">
            {groups.map((group) => (
              <div key={group.label} className="mb-3">
                <div className="px-2 py-1.5 text-[11px] font-medium text-gray-400 dark:text-gray-500 uppercase tracking-wider">
                  {groupLabels[group.label] || group.label}
                </div>
                {group.items.map((conv) => (
                  <button
                    key={conv.id}
                    onClick={() => onSelect(conv.id)}
                    className={`group w-full flex items-center gap-2 px-2 py-2 rounded-lg text-left text-sm transition-colors ${
                      conv.id === activeId
                        ? 'bg-gray-100 dark:bg-[#1a1a1a] text-gray-900 dark:text-gray-100'
                        : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100/60 dark:hover:bg-[#1a1a1a]/60'
                    }`}
                  >
                    <span className="flex-1 truncate">{conv.title}</span>
                    <span
                      role="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onDelete(conv.id)
                      }}
                      className="flex-shrink-0 p-1 rounded opacity-0 group-hover:opacity-100 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-400 dark:text-gray-500 transition-opacity"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
        )}
      </div>
    </>
  )
}
