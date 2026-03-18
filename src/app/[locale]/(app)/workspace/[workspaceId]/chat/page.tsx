'use client'

import React, { useState, useEffect, useCallback, useRef } from 'react'
import { AgentChat, type Message } from '@/components/agent/agent-chat'
import { ChatConversationSidebar } from '@/components/agent/chat-conversation-sidebar'
import { DatabaseService } from '@/services/database-service'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import type { AgentConversation, AgentConversationMessage } from '@/types/database'

function generateTitle(content: string): string {
  // Use first sentence if short enough
  const firstSentence = content.split(/[.!?\n]/)[0]?.trim() || content.trim()
  if (firstSentence.length <= 80) return firstSentence
  // Otherwise truncate at word boundary
  const truncated = firstSentence.slice(0, 60)
  const lastSpace = truncated.lastIndexOf(' ')
  return (lastSpace > 20 ? truncated.slice(0, lastSpace) : truncated) + '...'
}

function toConversationMessages(messages: Message[]): AgentConversationMessage[] {
  return messages.map(({ role, content, toolCalls, draftPost, imagePreview, contentPlan, attachments }) => {
    const msg: AgentConversationMessage = { role, content }
    if (toolCalls?.length) msg.toolCalls = toolCalls
    // JSON round-trip strips undefined values which Firestore rejects
    if (draftPost) msg.draftPost = JSON.parse(JSON.stringify(draftPost))
    if (imagePreview) {
      msg.imagePreview = JSON.parse(JSON.stringify({
        url: imagePreview.savedUrl || imagePreview.url,
        mimeType: imagePreview.mimeType,
        status: imagePreview.status,
        savedUrl: imagePreview.savedUrl,
      }))
    }
    if (contentPlan) msg.contentPlan = JSON.parse(JSON.stringify(contentPlan))
    if (attachments?.length) msg.attachments = attachments
    return msg
  })
}

function fromConversationMessages(messages: AgentConversationMessage[]): Message[] {
  return messages.map((msg, i) => ({
    id: `loaded-${i}`,
    role: msg.role,
    content: msg.content,
    toolCalls: msg.toolCalls,
    draftPost: msg.draftPost,
    imagePreview: msg.imagePreview ? {
      url: msg.imagePreview.url,
      mimeType: msg.imagePreview.mimeType,
      status: msg.imagePreview.status as 'preview' | 'saving' | 'saved',
      savedUrl: msg.imagePreview.savedUrl,
    } : undefined,
    contentPlan: msg.contentPlan,
    attachments: msg.attachments,
  }))
}

export default function AgentPage() {
  const { currentWorkspace } = useWorkspace()
  const { user } = useAuth()
  const workspaceId = currentWorkspace?.id

  const [conversations, setConversations] = useState<AgentConversation[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [migrated, setMigrated] = useState(false)

  // Track if we're currently creating a conversation (to avoid duplicate creates)
  const creatingRef = useRef(false)
  // Debounce timer for saving
  const saveTimerRef = useRef<NodeJS.Timeout | null>(null)
  // Track the active ID for debounced save closure
  const activeIdRef = useRef<string | null>(null)
  activeIdRef.current = activeId
  // Track latest messages synchronously (updated directly in handleMessagesChange,
  // NOT from React state which can be stale due to batched updates)
  const latestMessagesRef = useRef<Message[]>([])
  // Track whether we've done the initial selection
  const initialSelectedRef = useRef(false)

  // Immediately save current messages to Firestore (cancel any pending debounce)
  const flushSave = useCallback(() => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
    const id = activeIdRef.current
    const msgs = latestMessagesRef.current
    if (!id || msgs.length === 0) return
    DatabaseService.updateAgentConversation(id, {
      messages: toConversationMessages(msgs),
    }).catch(console.error)
  }, [])

  // Subscribe to conversations (real-time)
  useEffect(() => {
    if (!workspaceId) return
    const unsub = DatabaseService.subscribeToAgentConversations(workspaceId, (convs) => {
      setConversations(convs)
      // Auto-select the most recent conversation on first load only.
      // Mark as done on the very first callback so that later subscription
      // updates (e.g. after creating a new conversation) don't overwrite
      // in-flight messages.
      if (!initialSelectedRef.current) {
        initialSelectedRef.current = true
        if (convs.length > 0) {
          const latest = convs[0]
          const loaded = fromConversationMessages(latest.messages)
          setActiveId(latest.id)
          setMessages(loaded)
          latestMessagesRef.current = loaded
        }
      }
    })
    return () => unsub()
  }, [workspaceId])

  // localStorage migration (one-time)
  useEffect(() => {
    if (!workspaceId || !user?.uid || migrated) return
    setMigrated(true)

    const storageKey = `agent-chat:${workspaceId}`
    try {
      const saved = localStorage.getItem(storageKey)
      if (!saved) return
      const parsed = JSON.parse(saved)
      if (!Array.isArray(parsed) || parsed.length === 0) return

      const title = generateTitle(parsed.find((m: Message) => m.role === 'user')?.content || 'Chat')
      const convMessages = toConversationMessages(parsed)
      DatabaseService.createAgentConversation(workspaceId, user.uid, title, convMessages).then((id) => {
        setActiveId(id)
        setMessages(fromConversationMessages(convMessages))
        localStorage.removeItem(storageKey)
      })
    } catch {
      // Skip if migration fails
    }
  }, [workspaceId, user?.uid, migrated])

  // Load messages when switching conversations
  const handleSelect = useCallback(async (id: string) => {
    // Flush any pending save before switching
    flushSave()
    setActiveId(id)
    const conv = conversations.find((c) => c.id === id)
    if (conv) {
      const loaded = fromConversationMessages(conv.messages)
      setMessages(loaded)
      latestMessagesRef.current = loaded
    } else {
      const fetched = await DatabaseService.getAgentConversation(id)
      if (fetched) {
        const loaded = fromConversationMessages(fetched.messages)
        setMessages(loaded)
        latestMessagesRef.current = loaded
      }
    }
  }, [conversations, flushSave])

  // Debounced save on message changes
  const handleMessagesChange = useCallback((newMessages: Message[]) => {
    // Update ref synchronously so flushSave always sees the latest,
    // even if React hasn't re-rendered yet (batched state updates)
    latestMessagesRef.current = newMessages
    setMessages(newMessages)

    if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    saveTimerRef.current = setTimeout(() => {
      const id = activeIdRef.current
      if (!id || newMessages.length === 0) return
      DatabaseService.updateAgentConversation(id, {
        messages: toConversationMessages(newMessages),
      }).catch(console.error)
    }, 1000)
  }, [])

  // Handle first user message — create conversation
  const handleFirstUserMessage = useCallback(async (content: string) => {
    if (!workspaceId || !user?.uid || creatingRef.current) return
    creatingRef.current = true
    try {
      const title = generateTitle(content)
      const id = await DatabaseService.createAgentConversation(workspaceId, user.uid, title, [])
      setActiveId(id)
    } finally {
      creatingRef.current = false
    }
  }, [workspaceId, user?.uid])

  const handleNewChat = useCallback(() => {
    flushSave()
    setActiveId(null)
    setMessages([])
    latestMessagesRef.current = []
  }, [flushSave])

  const handleDelete = useCallback(async (id: string) => {
    await DatabaseService.deleteAgentConversation(id)
    if (activeId === id) {
      setActiveId(null)
      setMessages([])
    }
  }, [activeId])

  // Flush pending save on unmount (e.g. navigating away)
  useEffect(() => {
    return () => flushSave()
  }, [flushSave])

  return (
    <div data-tour="chat-page" className="flex w-full h-[calc(100svh-3.5rem)] overflow-hidden">
      <ChatConversationSidebar
        conversations={conversations}
        activeId={activeId}
        onSelect={handleSelect}
        onNew={handleNewChat}
        onDelete={handleDelete}
        isOpen={sidebarOpen}
        onToggle={() => setSidebarOpen((v) => !v)}
      />
      <div className="flex-1 flex flex-col min-w-0">
        <AgentChat
          conversationId={activeId}
          externalMessages={messages}
          onMessagesChange={handleMessagesChange}
          onFirstUserMessage={handleFirstUserMessage}
          initialAgentSessionId={conversations.find(c => c.id === activeId)?.agentSessionId}
          onAgentSessionIdChange={(sessionId) => {
            const id = activeIdRef.current
            if (id) {
              DatabaseService.updateAgentConversation(id, { agentSessionId: sessionId }).catch(console.error)
            }
          }}
        />
      </div>
    </div>
  )
}
