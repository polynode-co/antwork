'use client'

import React, { useState, useRef, useEffect, useCallback } from 'react'
import { Button } from '@/components/ui/button'
import { ChatbotInput, TextModelType, ImageModelType } from '@/components/ui/chatbot-input'
import { Loader2, Check, X, Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { getAuth } from 'firebase/auth'
import { useAICreditToast } from '@/hooks/use-ai-credit-toast'
import { MediaPreviewDialog } from '@/components/posts/dialogs/media-preview-dialog'
import { StorageService } from '@/services/storage-service'
import { TextSuggestions, hasPendingChanges } from '@/lib/text-refinement'
import {
  syncChatHistoryToFirestore,
  loadChatHistoryFromFirestore,
  mergeChatHistories,
  shouldUseLocalCache
} from '@/lib/chat-history-sync'
import { ChatMessage } from '@/types/database'
import { DatabaseService } from '@/services/database-service'
import { SuggestedContentBox } from './suggested-content-box'

const SUGGESTED_POST_DELIMITER = '<<<SUGGESTED_POST>>>'

/**
 * Parse AI response to separate reasoning from suggested content.
 * During streaming (isComplete=false), text before the delimiter is reasoning.
 * When complete (isComplete=true) and no delimiter found, entire text is content (fallback).
 */
function parseAIResponse(text: string, isComplete: boolean): { reasoning: string | null; content: string } {
  const delimiterIndex = text.indexOf(SUGGESTED_POST_DELIMITER)
  if (delimiterIndex === -1) {
    if (isComplete) {
      // Stream complete, no delimiter found - treat entire text as content (backward compatible)
      return { reasoning: null, content: text }
    }
    // Still streaming, no delimiter yet - everything is reasoning so far
    return { reasoning: text, content: '' }
  }
  const reasoning = text.substring(0, delimiterIndex).trim()
  const content = text.substring(delimiterIndex + SUGGESTED_POST_DELIMITER.length).trim()
  return {
    reasoning: reasoning || null,
    content,
  }
}

interface Message {
  role: 'user' | 'assistant'
  content: string
  reasoning?: string // AI reasoning/explanation (displayed in chat, not applied to post)
  imageUrl?: string // For image generation results
  mode?: 'text' | 'image' // Track what mode was used
  mentionedPages?: string[] // URLs of pages mentioned for context
  status?: 'accepted' | 'discarded' | null // Track if the suggestion was accepted or discarded
}

interface AIChatTabProps {
  workspaceId: string
  postId?: string | null // Optional post ID for per-post chat history
  currentPost: string
  onAcceptSuggestion: (text: string) => void
  onApplySuggestionWithDiff?: (text: string) => void
  onMediaUpdate?: (mediaUrls: string[]) => void // For adding generated images to post
  currentMediaUrls?: string[] // Current media in the post
  textSuggestions?: TextSuggestions // Current text suggestions for the post
  onAcceptAll?: () => void // Accept all pending suggestions
  onDiscardAll?: () => void // Discard all pending suggestions
  // Platform optimization context
  activePlatformTab?: string | null // Currently selected platform tab when platform optimization is enabled
  // Validation context
  validationErrors?: string[] // Current validation errors for the post
  platformCharacterLimit?: number // Character limit for the active platform
  isReadOnly?: boolean
}

// Props for memoized message item
interface MessageItemProps {
  message: Message
  isLast: boolean
  textSuggestions?: TextSuggestions
  onAcceptAll?: () => void
  onDiscardAll?: () => void
  handleAcceptAllWithStatus: () => Promise<void>
  handleDiscardAllWithStatus: () => Promise<void>
  setPreviewImageUrl: (url: string | null) => void
}

// Memoized message item component to prevent unnecessary re-renders
const MessageItem = React.memo(function MessageItem({
  message,
  isLast,
  textSuggestions,
  onAcceptAll,
  onDiscardAll,
  handleAcceptAllWithStatus,
  handleDiscardAllWithStatus,
  setPreviewImageUrl
}: MessageItemProps) {
  const isLastAssistantMessage = isLast && message.role === 'assistant'
  const hasPending = hasPendingChanges(textSuggestions)
  const shouldShowButtonsOnMessage = isLastAssistantMessage && !!textSuggestions && hasPending && !!onAcceptAll && !!onDiscardAll && message.mode === 'text'
  const [imageLoaded, setImageLoaded] = React.useState(false)

  return (
    <div className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`max-w-[85%] rounded-lg px-4 py-3 relative ${
          message.role === 'user'
            ? 'bg-palette-dark dark:bg-palette-orange text-white'
            : 'bg-gray-100 dark:bg-palette-dark text-gray-900 dark:text-palette-cream border border-gray-200 dark:border-palette-cream/10'
        }`}
      >
        {/* Status indicator for accepted/discarded suggestions */}
        {message.role === 'assistant' && message.status && (
          <div className={`absolute -top-2 -right-2 h-5 w-5 rounded-full flex items-center justify-center ${
            message.status === 'accepted'
              ? 'bg-green-500'
              : 'bg-red-500'
          }`}>
            {message.status === 'accepted' ? (
              <Check className="h-3 w-3 text-white" />
            ) : (
              <X className="h-3 w-3 text-white" />
            )}
          </div>
        )}
        {message.imageUrl ? (
          <div className="space-y-2">
            <div
              className="relative w-full h-48 rounded-md overflow-hidden cursor-pointer hover:opacity-90 transition-opacity"
              onClick={() => imageLoaded ? setPreviewImageUrl(message.imageUrl || null) : undefined}
            >
              {!imageLoaded && (
                <div className="absolute inset-0 bg-gray-200 dark:bg-palette-dark-lighter animate-pulse rounded-md" />
              )}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={message.imageUrl}
                alt="Generated image"
                className={`w-full h-full object-cover transition-opacity duration-200 ${imageLoaded ? 'opacity-100' : 'opacity-0'}`}
                onLoad={() => setImageLoaded(true)}
                onError={(e) => {
                  console.error('Image load error:', e);
                  setImageLoaded(true)
                }}
              />
            </div>
            {message.content && (
              <p className="text-sm whitespace-pre-wrap">{message.content}</p>
            )}
          </div>
        ) : message.role === 'assistant' && message.reasoning ? (
          <div>
            <p className="text-sm whitespace-pre-wrap text-gray-600 dark:text-palette-cream/80">{message.reasoning}</p>
            {message.content && (
              <SuggestedContentBox content={message.content} />
            )}
          </div>
        ) : (
          <p className="text-sm whitespace-pre-wrap">{message.content}</p>
        )}
        {/* Show Apply All / Discard All buttons on last assistant message when there are pending text suggestions */}
        {shouldShowButtonsOnMessage && (
          <div className="flex gap-2 mt-3 pt-3 border-t border-gray-200 dark:border-palette-cream/10">
            <Button
              size="sm"
              onClick={handleAcceptAllWithStatus}
              className="bg-green-600 hover:bg-green-600 text-white flex-1"
            >
              <Check className="h-4 w-4 mr-1" />
              Apply All Changes
            </Button>
            <Button
              size="sm"
              onClick={handleDiscardAllWithStatus}
              className="bg-gray-500 hover:bg-gray-600 text-white flex-1"
            >
              <X className="h-4 w-4 mr-1" />
              Discard All
            </Button>
          </div>
        )}
      </div>
    </div>
  )
})

export function AIChatTab({
  workspaceId,
  postId,
  currentPost,
  onAcceptSuggestion,
  onApplySuggestionWithDiff,
  onMediaUpdate,
  currentMediaUrls = [],
  textSuggestions,
  onAcceptAll,
  onDiscardAll,
  activePlatformTab,
  validationErrors = [],
  platformCharacterLimit,
  isReadOnly = false,
}: AIChatTabProps) {
  const t = useTranslations('compose.aiChat')
  const { showCreditErrorToast } = useAICreditToast()

  // Chat history is always post-specific (1:1 with posts)
  // postId is required - validate it
  if (!postId) {
    console.warn('AIChatTab: postId is required for chat history')
  }
  
  const storageKey = postId ? `ai-chat-messages-${workspaceId}-${postId}` : `ai-chat-messages-${workspaceId}`
  const pendingSuggestionKey = postId ? `ai-chat-pending-${workspaceId}-${postId}` : `ai-chat-pending-${workspaceId}`
  
  // Track sync state
  const syncTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const isSyncingRef = useRef<boolean>(false)
  const lastSyncTimestampRef = useRef<number>(0)

  // Cache auth token to avoid fetching on every request (tokens valid for 1 hour)
  const cachedTokenRef = useRef<{ token: string; expiry: number } | null>(null)

  const getCachedToken = useCallback(async () => {
    const now = Date.now()
    // Token valid for 55 minutes (Firebase tokens last 1 hour)
    if (cachedTokenRef.current && cachedTokenRef.current.expiry > now) {
      return cachedTokenRef.current.token
    }

    const auth = getAuth()
    const token = await auth.currentUser?.getIdToken()
    if (token) {
      cachedTokenRef.current = {
        token,
        expiry: now + 55 * 60 * 1000 // 55 minutes
      }
    }
    return token
  }, [])
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [isLoadingFromFirestore, setIsLoadingFromFirestore] = useState(false)
  
  // Load messages from localStorage on mount (initial state)
  const [messages, setMessages] = useState<Message[]>(() => {
    if (typeof window !== 'undefined' && postId) {
      try {
        const stored = localStorage.getItem(storageKey)
        if (stored) {
          const parsed = JSON.parse(stored)
          // Store timestamp for cache freshness check
          if (parsed.messages && parsed.timestamp) {
            lastSyncTimestampRef.current = parsed.timestamp
            return parsed.messages
          }
          return parsed
        }
      } catch (error) {
        console.error('Error loading chat messages from localStorage:', error)
      }
    }
    return []
  })
  
  // IndexedDB helper for storing large image data
  const openImageDB = (): Promise<IDBDatabase> => {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('AIChatImages', 1)
      request.onerror = () => reject(request.error)
      request.onsuccess = () => resolve(request.result)
      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result
        if (!db.objectStoreNames.contains('images')) {
          db.createObjectStore('images')
        }
      }
    })
  }

  const saveImageToIndexedDB = useCallback(async (key: string, imageUrl: string) => {
    try {
      const db = await openImageDB()
      const transaction = db.transaction(['images'], 'readwrite')
      const store = transaction.objectStore('images')
      store.put({ url: imageUrl, timestamp: Date.now() }, key)
      return new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve()
        transaction.onerror = () => reject(transaction.error)
      })
    } catch (error) {
      console.error('Error saving image to IndexedDB:', error)
    }
  }, [])

  const loadImageFromIndexedDB = useCallback(async (key: string): Promise<string | null> => {
    try {
      const db = await openImageDB()
      const transaction = db.transaction(['images'], 'readonly')
      const store = transaction.objectStore('images')
      const request = store.get(key)
      return new Promise((resolve, reject) => {
        request.onsuccess = () => {
          const result = request.result
          resolve(result?.url || null)
        }
        request.onerror = () => reject(request.error)
      })
    } catch (error) {
      console.error('Error loading image from IndexedDB:', error)
      return null
    }
  }, [])

  const clearImageFromIndexedDB = useCallback(async (key: string) => {
    try {
      const db = await openImageDB()
      const transaction = db.transaction(['images'], 'readwrite')
      const store = transaction.objectStore('images')
      store.delete(key)
    } catch (error) {
      console.error('Error clearing image from IndexedDB:', error)
    }
  }, [])

  // Helper function to upload base64 image to Firebase Storage and return the URL
  const uploadBase64ImageToStorage = useCallback(async (base64DataUrl: string): Promise<string> => {
    try {
      // Extract base64 and mime type from data URL
      const matches = base64DataUrl.match(/^data:([^;]+);base64,(.+)$/)
      if (!matches) {
        throw new Error('Invalid base64 data URL format')
      }
      
      const mimeType = matches[1] || 'image/png'
      const base64Data = matches[2]
      
      // Convert base64 to File
      const byteCharacters = atob(base64Data)
      const byteNumbers = new Array(byteCharacters.length)
      for (let i = 0; i < byteCharacters.length; i++) {
        byteNumbers[i] = byteCharacters.charCodeAt(i)
      }
      const byteArray = new Uint8Array(byteNumbers)
      const blob = new Blob([byteArray], { type: mimeType })
      const file = new File([blob], `ai-generated-${Date.now()}.${mimeType.split('/')[1] || 'png'}`, { type: mimeType })
      
      // Upload to Firebase Storage
      const firebaseUrl = await StorageService.uploadWorkspaceMedia(workspaceId, file)
      return firebaseUrl
    } catch (error) {
      console.error('Error uploading base64 image to Firebase Storage:', error)
      throw error
    }
  }, [workspaceId])

  // Load pending text suggestion from localStorage on mount
  const loadPendingTextSuggestion = (): { content: string | null; reasoning: string | null } => {
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem(pendingSuggestionKey)
        if (stored) {
          const parsed = JSON.parse(stored)
          if (parsed.type === 'text') {
            return { content: parsed.content, reasoning: parsed.reasoning || null }
          }
        }
      } catch (error) {
        console.error('Error loading pending text suggestion:', error)
      }
    }
    return { content: null, reasoning: null }
  }

  const pendingTextSuggestion = loadPendingTextSuggestion()

  const [input, setInput] = useState('')
  const [isGenerating, setIsGenerating] = useState(false)
  const [currentSuggestion, setCurrentSuggestion] = useState<string | null>(pendingTextSuggestion.content)
  const [currentReasoning, setCurrentReasoning] = useState<string | null>(pendingTextSuggestion.reasoning)

  const [currentImageUrl, setCurrentImageUrl] = useState<string | null>(null)
  const [currentMode, setCurrentMode] = useState<'text' | 'image'>('text')
  const isReloadingRef = useRef<boolean>(false)
  const isRestoringFromStorageRef = useRef<boolean>(true) // Track if we're restoring from localStorage on mount

  // Load chat history from Firestore on mount (if postId is available)
  useEffect(() => {
    if (!postId) {
      return // postId is required
    }

    const loadFromFirestore = async () => {
      setIsLoadingFromFirestore(true)
      try {
        const remoteMessages = await loadChatHistoryFromFirestore(workspaceId, postId)
        
        // Get current local messages from state
        const currentLocalMessages = messages
        
        if (remoteMessages.length > 0) {
          // Get local cache timestamp
          const localCache = localStorage.getItem(storageKey)
          let localTimestamp: number | undefined
          if (localCache) {
            try {
              const parsed = JSON.parse(localCache)
              localTimestamp = parsed.timestamp
            } catch {
              // Ignore parse errors
            }
          }

          // Merge with local cache
          const merged = mergeChatHistories(
            currentLocalMessages as ChatMessage[],
            remoteMessages as ChatMessage[],
            localTimestamp,
            Date.now() // Remote timestamp (we don't have exact timestamp, use current time)
          )

          // Update state if merged is different
          if (JSON.stringify(merged) !== JSON.stringify(currentLocalMessages)) {
            setMessages(merged as Message[])
            // Update localStorage with merged data and timestamp
            if (typeof window !== 'undefined') {
              localStorage.setItem(storageKey, JSON.stringify({
                messages: merged,
                timestamp: Date.now()
              }))
            }
          }
        } else if (currentLocalMessages.length > 0) {
          // No remote data, but we have local - sync local to Firestore
          try {
            await syncChatHistoryToFirestore(workspaceId, postId, currentLocalMessages as ChatMessage[])
            lastSyncTimestampRef.current = Date.now()
          } catch (error) {
            console.error('Error syncing local messages to Firestore:', error)
            // Continue with local messages - offline mode
          }
        }
      } catch (error) {
        console.error('Error loading chat history from Firestore:', error)
        // Fall back to localStorage-only mode
      } finally {
        setIsLoadingFromFirestore(false)
      }
    }

    // Only load from Firestore if cache is not fresh (older than 5 minutes) or if we have no local messages
    const localCache = localStorage.getItem(storageKey)
    if (!localCache || !shouldUseLocalCache(lastSyncTimestampRef.current)) {
      loadFromFirestore()
    }
    // When cache is fresh, skip redundant Firestore sync to reduce latency
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, postId, storageKey]) // Only run on mount or when postId changes
  
  // Track whether textSuggestions previously had pending changes
  // This helps detect when chunks are resolved externally (in compose-canvas)
  const prevHadPendingChangesRef = React.useRef<boolean>(false)

  // Clear currentSuggestion when textSuggestions transitions from having pending changes to not having them
  // This handles both cases:
  // 1. textSuggestions exists but all chunks are resolved (hasPendingChanges returns false)
  // 2. textSuggestions becomes undefined after chunks were resolved in compose-canvas
  React.useEffect(() => {
    const currentHasPending = hasPendingChanges(textSuggestions)

    // Don't clear while streaming
    if (isGenerating) {
      prevHadPendingChangesRef.current = currentHasPending
      return
    }

    // Detect transition: previously had pending changes, now doesn't
    // This happens when user resolves chunks in the post text box
    const wasResolved = prevHadPendingChangesRef.current && !currentHasPending

    if (currentSuggestion && wasResolved) {
      // All chunks have been processed externally, clear the current suggestion
      // Move to chat history with accepted status
      const assistantMessage: Message = {
        role: 'assistant',
        content: currentSuggestion,
        reasoning: currentReasoning || undefined,
        mode: 'text',
        status: 'accepted'
      }
      setMessages(prev => [...prev, assistantMessage])
      setCurrentSuggestion(null)
      setCurrentReasoning(null)

      // Clear from storage
      if (typeof window !== 'undefined') {
        localStorage.removeItem(pendingSuggestionKey)
      }
    }

    // Update ref for next render
    prevHadPendingChangesRef.current = currentHasPending
  }, [currentSuggestion, currentReasoning, textSuggestions, pendingSuggestionKey, isGenerating])

  // Load pending image from IndexedDB on mount
  useEffect(() => {
    const loadPendingImage = async () => {
      const imageUrl = await loadImageFromIndexedDB(`pending-image-${workspaceId}`)
      if (imageUrl) {
        setCurrentImageUrl(imageUrl)
        setCurrentMode('image')
      }
    }
    loadPendingImage()
  }, [workspaceId, loadImageFromIndexedDB])

  // Reload messages and pending suggestions when postId changes
  useEffect(() => {
    if (!postId) {
      // postId is required - clear messages if not available
      setMessages([])
      return
    }

    // Set flag to prevent save effect from overwriting during reload
    isReloadingRef.current = true
    setIsLoadingFromFirestore(true)

    const reloadChatData = async () => {
      if (typeof window !== 'undefined') {
        try {
          // First, try to load from localStorage (fast)
          const stored = localStorage.getItem(storageKey)
          let localMessages: Message[] = []
          let localTimestamp: number | undefined

          if (stored) {
            try {
              const parsed = JSON.parse(stored)
              localMessages = parsed.messages || parsed
              localTimestamp = parsed.timestamp
            } catch (error) {
              console.error('Error parsing localStorage data:', error)
            }
          }

          // Load from Firestore (background sync)
          try {
            const remoteMessages = await loadChatHistoryFromFirestore(workspaceId, postId)
            
            if (remoteMessages.length > 0) {
              // Merge local and remote
              const merged = mergeChatHistories(
                localMessages as ChatMessage[],
                remoteMessages,
                localTimestamp,
                Date.now()
              )
              setMessages(merged as Message[])
              
              // Update localStorage with merged data
              localStorage.setItem(storageKey, JSON.stringify({
                messages: merged,
                timestamp: Date.now()
              }))
              lastSyncTimestampRef.current = Date.now()
            } else if (localMessages.length > 0) {
              // No remote data, use local and sync to Firestore
              setMessages(localMessages)
              try {
                await syncChatHistoryToFirestore(workspaceId, postId, localMessages as ChatMessage[])
                lastSyncTimestampRef.current = Date.now()
              } catch (error) {
                console.error('Error syncing local messages to Firestore:', error)
                // Continue with local messages
              }
            } else {
              // No data anywhere
              setMessages([])
            }
          } catch (error) {
            console.error('Error loading from Firestore, using localStorage:', error)
            // Fall back to localStorage
            setMessages(localMessages)
          }

          // Reload pending text suggestion (including reasoning)
          const pendingStored = localStorage.getItem(pendingSuggestionKey)
          if (pendingStored) {
            const pendingParsed = JSON.parse(pendingStored)
            if (pendingParsed.type === 'text') {
              setCurrentSuggestion(pendingParsed.content)
              setCurrentReasoning(pendingParsed.reasoning || null)
            }
          } else {
            setCurrentSuggestion(null)
            setCurrentReasoning(null)
          }

          // Reload pending image (post-specific)
          const imageKey = postId ? `pending-image-${workspaceId}-${postId}` : `pending-image-${workspaceId}`
          loadImageFromIndexedDB(imageKey).then((imageUrl) => {
            if (imageUrl) {
              setCurrentImageUrl(imageUrl)
              setCurrentMode('image')
            } else {
              setCurrentImageUrl(null)
              setCurrentMode('text')
            }
          })
        } catch (error) {
          console.error('Error reloading chat data:', error)
          setMessages([])
        } finally {
          // Reset reload flag and update storage key ref at the end of reload
          isReloadingRef.current = false
          previousStorageKeyRef.current = storageKey
          setIsLoadingFromFirestore(false)
        }
      }
    }

    reloadChatData()
  }, [postId, storageKey, pendingSuggestionKey, workspaceId, loadImageFromIndexedDB])

  // Note: We don't prepopulate currentPost as a suggestion. The AI chat always uses currentPost
  // as the base reference for iteration, but it's not shown as a prepopulated suggestion.
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null)
  const [isAccepting, setIsAccepting] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const previousStorageKeyRef = useRef<string>(storageKey)

  // Save messages to localStorage and sync to Firestore whenever they change
  useEffect(() => {
    // Skip saving if we're currently reloading messages due to storageKey change
    // BUT: Always save if we have messages (don't skip if messages were just added)
    // This ensures assistant messages are persisted even during reload
    if (isReloadingRef.current && messages.length === 0) {
      return
    }

    // Only save if storageKey hasn't changed (i.e., only when messages actually change)
    if (previousStorageKeyRef.current === storageKey && typeof window !== 'undefined') {
      // Immediate save to localStorage
      try {
        localStorage.setItem(storageKey, JSON.stringify({
          messages,
          timestamp: Date.now()
        }))
      } catch (error) {
        console.error('Error saving chat messages to localStorage:', error)
      }

      // Debounced sync to Firestore (only if postId is available)
      if (postId && !isSyncingRef.current) {
        // Clear existing timeout
        if (syncTimeoutRef.current) {
          clearTimeout(syncTimeoutRef.current)
        }

        // Set new timeout for Firestore sync (500ms debounce)
        syncTimeoutRef.current = setTimeout(async () => {
          if (isSyncingRef.current) {
            return // Already syncing
          }

          isSyncingRef.current = true
          try {
            await syncChatHistoryToFirestore(workspaceId, postId, messages as ChatMessage[])
            lastSyncTimestampRef.current = Date.now()
          } catch (error) {
            console.error('Error syncing chat history to Firestore:', error)
            // Don't show error to user - silent fail, will retry on next change
            // Queue for retry on next message change
          } finally {
            isSyncingRef.current = false
          }
        }, 500)
      } else {
      }
    } else {
    }

    // Cleanup timeout on unmount
    return () => {
      if (syncTimeoutRef.current) {
        clearTimeout(syncTimeoutRef.current)
      }
    }
  }, [messages, storageKey, workspaceId, postId])

  // Save pending suggestion to localStorage whenever it changes
  // Save pending suggestions - text to localStorage, images to IndexedDB
  useEffect(() => {
    const savePending = async () => {
      if (typeof window !== 'undefined') {
        try {
          // Save text suggestions to localStorage (including reasoning)
    if (currentSuggestion) {
            const pending = {
              type: 'text',
              content: currentSuggestion,
              reasoning: currentReasoning || undefined,
              timestamp: Date.now()
            }
            localStorage.setItem(pendingSuggestionKey, JSON.stringify(pending))
          } else {
            localStorage.removeItem(pendingSuggestionKey)
          }

          // Save image suggestions to IndexedDB
          if (currentImageUrl) {
            await saveImageToIndexedDB(`pending-image-${workspaceId}`, currentImageUrl)
          } else {
            await clearImageFromIndexedDB(`pending-image-${workspaceId}`)
          }
        } catch (error) {
          console.error('Error saving pending suggestion:', error)
        }
      }
    }
    savePending()
  }, [currentSuggestion, currentReasoning, currentImageUrl, pendingSuggestionKey, workspaceId, saveImageToIndexedDB, clearImageFromIndexedDB])

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  useEffect(() => {
    scrollToBottom()
  }, [messages, currentSuggestion, currentReasoning, currentImageUrl])

  // Auto-apply to create text refinement chunks (diff view)
  // This doesn't finalize the changes - user must click "Apply All Changes" to accept
  const lastAutoAppliedSuggestionRef = useRef<string | null>(null)
  const autoApplyCallCountRef = useRef(0);
  useEffect(() => {
    // Auto-apply to create diff chunks when:
    // 1. Streaming is complete (!isGenerating)
    // 2. We have a text suggestion
    // 3. We're in text mode
    // 4. We have the callback function
    // 5. We haven't already auto-applied this exact suggestion
    // 6. We're NOT restoring from localStorage (to prevent auto-applying restored unresolved suggestions)
    if (!isGenerating && currentSuggestion && currentMode === 'text' && onApplySuggestionWithDiff && lastAutoAppliedSuggestionRef.current !== currentSuggestion && !isRestoringFromStorageRef.current) {
      autoApplyCallCountRef.current += 1;

      // Mark this suggestion as auto-applied
      lastAutoAppliedSuggestionRef.current = currentSuggestion

      // Auto-apply creates diff chunks - user must still click "Apply All Changes" to finalize
      onApplySuggestionWithDiff(currentSuggestion)
    } else {
    }
  }, [isGenerating, currentSuggestion, currentMode, onApplySuggestionWithDiff])

  // Reset auto-applied ref when suggestion changes (new suggestion generated)
  useEffect(() => {
    if (!currentSuggestion) {
      lastAutoAppliedSuggestionRef.current = null
    }
  }, [currentSuggestion])

  // Mark that we've finished restoring from storage after initial mount
  useEffect(() => {
    // After initial mount, mark that we're no longer restoring
    // This allows auto-apply to work for new suggestions, but not for restored ones
    const timer = setTimeout(() => {
      isRestoringFromStorageRef.current = false
    }, 100) // Small delay to ensure all initial effects have run
    
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []) // Only run once on mount

  const handleSendCallCountRef = useRef(0);
  
  const handleSend = async (prompt: string, mentionedPageUrls?: string[], selectedTool?: string | null, textModel?: TextModelType, imageModel?: ImageModelType) => {
    // mentionedPageUrls parameter kept for backward compatibility but no longer used
    if (!prompt.trim() || isGenerating || isReadOnly) return

    // Determine mode from selected tool
    const sendMode: 'text' | 'image' = selectedTool === 'image-generation' ? 'image' : 'text'

    handleSendCallCountRef.current += 1;

    // Preserve pending suggestions in chat history before clearing them
    const updatedMessages = [...messages]
    
    // If there's a pending text suggestion, add it to history
    if (currentSuggestion && currentMode === 'text') {
      const assistantMessage: Message = {
        role: 'assistant',
        content: currentSuggestion,
        reasoning: currentReasoning || undefined,
        mode: 'text'
      }
      updatedMessages.push(assistantMessage)
    } else {
    }
    
    // If there's a pending image suggestion, add it to history
    // Upload to Firebase Storage first if it's a base64 data URL
    // IMPORTANT: Extract base64 BEFORE uploading so we can pass it to the image generation API for iteration
    let pendingImageBase64: string | undefined
    let pendingImageMimeType: string | undefined

    if (currentImageUrl && currentMode === 'image' && sendMode === 'image') {
      if (currentImageUrl.startsWith('data:')) {
        const matches = currentImageUrl.match(/^data:([^;]+);base64,(.+)$/)
        if (matches) {
          pendingImageMimeType = matches[1]
          pendingImageBase64 = matches[2]
        }
      }
    }

    if (currentImageUrl && currentMode === 'image') {
      let imageUrlToStore = currentImageUrl

      // If it's a base64 data URL, upload to Firebase Storage first
      if (currentImageUrl.startsWith('data:')) {
        try {
          imageUrlToStore = await uploadBase64ImageToStorage(currentImageUrl)
        } catch (error) {
          console.error('Error uploading image before adding to history:', error)
          toast.error('Failed to save image. It may not persist after reload.')
          // Continue with base64 URL as fallback
        }
      }
      
      const assistantMessage: Message = {
        role: 'assistant',
        content: '', // Image messages can have empty content
        imageUrl: imageUrlToStore,
        mode: 'image'
      }
      updatedMessages.push(assistantMessage)
    }

    const userMessage: Message = { 
      role: 'user', 
      content: prompt.trim(), 
      mode: sendMode
    }
    updatedMessages.push(userMessage)
    setMessages(updatedMessages)
    
    
    setInput('')
    
    // Ensure auto-apply is enabled when starting a new generation
    // (in case we were still in restore mode)
    isRestoringFromStorageRef.current = false
    
    setIsGenerating(true)
    setCurrentSuggestion(null)
    setCurrentReasoning(null)
    setCurrentImageUrl(null)
    setCurrentMode(sendMode)

    // Declare variables outside try block so they're accessible in finally
    // Use array for efficient string accumulation (avoid O(n²) string concatenation)
    let textChunks: string[] = []
    let accumulatedText = ''

    try {
      // Get cached Firebase auth token
      const token = await getCachedToken()

      if (!token) {
        throw new Error('Not authenticated')
      }

      if (sendMode === 'image') {

        // Use the base64 extracted before Firebase upload (pendingImageBase64/pendingImageMimeType)
        // This avoids the issue where the image URL in updatedMessages is already a Firebase URL
        // (which can't be parsed for base64 data)
        const existingImageBase64 = pendingImageBase64
        const existingImageMimeType = pendingImageMimeType


        // Handle image generation
        const response = await fetch('/api/ai/generate-image', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
          body: JSON.stringify({
            workspaceId,
            brandName: 'Brand', // This will be fetched from brand DNA in the API
            postText: currentPost || prompt,
            refinementPrompt: prompt,
            messages: updatedMessages, // Include full conversation history with preserved suggestions
            existingImageBase64: existingImageBase64, // Pass previous image for iteration
            existingImageMimeType: existingImageMimeType,
            model: imageModel || 'gemini-2.5-flash-image', // Pass selected image model
          }),
        })

        if (!response.ok) {
          const errorData = await response.json()
          throw new Error(errorData.error || 'Failed to generate image')
        }

        const result = await response.json()
        if (result.success && result.image?.base64Data) {
          const imageUrl = `data:${result.image.mimeType || 'image/png'};base64,${result.image.base64Data}`
          setCurrentImageUrl(imageUrl)
        } else {
          throw new Error('No image generated')
        }
      } else {
        // Handle text generation/refinement
        // Determine the base text to send to the AI for refinement
        //
        // IMPORTANT: When platform optimization is enabled (activePlatformTab is set),
        // ALWAYS use currentPost as the base. This is because:
        // - Each platform has its own text version
        // - Chat history is shared across platforms
        // - Using assistant messages from history would mix content from different platforms
        //
        // When platform optimization is NOT enabled, we can use the most recent
        // assistant message to allow iterative refinement within the same conversation.
        let baseText = currentPost

        // Only use assistant messages from chat history if:
        // 1. Platform optimization is NOT enabled (no activePlatformTab)
        // 2. There are accepted assistant messages in the conversation
        // 3. There are user messages (meaning this is a continuation)
        const isPlatformOptimized = !!activePlatformTab

        if (!isPlatformOptimized) {
          const hasAcceptedAssistantMessages = messages.some(m => m.role === 'assistant' && m.mode === 'text' && m.content)
          const hasUserMessages = messages.some(m => m.role === 'user')

          if (hasAcceptedAssistantMessages && hasUserMessages) {
            // Only for non-platform-optimized posts: use the most recent assistant message
            for (let i = messages.length - 1; i >= 0; i--) {
              if (messages[i].role === 'assistant' && messages[i].mode === 'text' && messages[i].content) {
                baseText = messages[i].content
                break
              }
            }
          }
        }
        // For platform-optimized posts OR first iteration, baseText remains as currentPost
        
      // Use base endpoint - it automatically uses Vertex AI Search if datastore available,
      // otherwise falls back to Google Web Search
      const endpoint = '/api/ai/chat/base'

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          workspaceId,
          currentPost: baseText,
          messages: updatedMessages.slice(-5), // Only send last 5 messages for context
          activePlatform: activePlatformTab, // Pass active platform for context
          model: textModel || 'gemini-2.5-flash', // Pass selected text model
          // Validation context for AI to understand constraints
          validationContext: {
            errors: validationErrors,
            characterLimit: platformCharacterLimit,
            currentCharacterCount: baseText.length,
          },
        }),
      })
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({ error: 'Failed to get response' }))
        const errorMessage = errorData.error || 'Failed to get response'
        // Check if it's a credits error (403 status or message contains 'credit')
        const isCreditsError = response.status === 403 || errorMessage.toLowerCase().includes('credit')
        throw new Error(isCreditsError ? `CREDITS_ERROR:${errorMessage}` : errorMessage)
      }

      // Handle streaming response
      const reader = response.body?.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      // accumulatedText is already declared outside try block


      // Simplified duplicate detection - just check if we already end with this text
      const isDuplicateChunk = (newText: string, accumulated: string): boolean => {
        if (!accumulated || !newText) return false
        // Simple check: if accumulated already ends with this text, skip it
        return accumulated.endsWith(newText)
      }

      // Parse accumulated text into reasoning + suggested content
      // During streaming: text before delimiter is reasoning, after is suggested content
      // When complete: if no delimiter, treat entire text as content (backward compatible)
      const updateFromAccumulated = (text: string, isComplete: boolean) => {
        const parsed = parseAIResponse(text, isComplete)
        setCurrentReasoning(parsed.reasoning)
        setCurrentSuggestion(parsed.content || null)
      }

      if (!reader) {
        throw new Error('No reader available')
      }


      while (true) {
        const { done, value } = await reader.read()


        if (done) {
          // Process remaining buffer before breaking
          if (buffer.trim()) {
            const lines = buffer.split('\n\n')
            for (const line of lines) {
              if (line.startsWith('data: ')) {
                try {
                  const dataStr = line.slice(6).trim()
                  const data = JSON.parse(dataStr)


                  if (data.error) {
                    throw new Error(data.error)
                  }

                  if (data.text) {
                    // Check for duplicate chunks before adding
                    if (isDuplicateChunk(data.text, accumulatedText)) {
                      continue
                    }
                    textChunks.push(data.text)
                    accumulatedText = textChunks.join('')
                    updateFromAccumulated(accumulatedText, false)
                  }

                  if (data.correctedText) {
                    textChunks = [data.correctedText]
                    accumulatedText = data.correctedText
                    updateFromAccumulated(accumulatedText, true)
                  }

                  if (data.done && data.finalText) {
                    textChunks = [data.finalText]
                    accumulatedText = data.finalText
                    updateFromAccumulated(accumulatedText, true)
                  }
                } catch (parseError) {
                  console.error('Failed to parse SSE message:', line, parseError)
                }
              }
            }
          } else {
          }
          // Ensure final state is set when stream completes
          if (accumulatedText) {
            updateFromAccumulated(accumulatedText, true)
          } else {
          }
          break
        }

        const chunk = decoder.decode(value, { stream: true })
        buffer += chunk


        const lines = buffer.split('\n\n')
        const incompleteLine = lines.pop() || ''
        buffer = incompleteLine


        for (const line of lines) {
          if (line.startsWith('data: ')) {
            try {
              const dataStr = line.slice(6).trim()
              const data = JSON.parse(dataStr)


              if (data.error) {
                throw new Error(data.error)
              }

              if (data.text) {
                // Check for duplicate chunks before adding
                if (isDuplicateChunk(data.text, accumulatedText)) {
                  continue
                }
                textChunks.push(data.text)
                accumulatedText = textChunks.join('')
                updateFromAccumulated(accumulatedText, false)
              }

              if (data.correctedText) {
                textChunks = [data.correctedText]
                accumulatedText = data.correctedText
                updateFromAccumulated(accumulatedText, true)
              }

              if (data.done && data.finalText) {
                textChunks = [data.finalText]
                accumulatedText = data.finalText
                updateFromAccumulated(accumulatedText, true)
              }
              } catch (parseError) {
                console.error('Failed to parse SSE message:', line, parseError)
              }
            }
          }
        }
      }
    } catch (error) {
      console.error('Error sending message:', error)
      const errorMessage = error instanceof Error ? error.message : 'Failed to send message'

      // Check if it's a credits error - show persistent toast with pay-as-you-go option
      if (errorMessage.startsWith('CREDITS_ERROR:')) {
        const actualMessage = errorMessage.replace('CREDITS_ERROR:', '')
        const isTrialing = actualMessage.toLowerCase().includes('trial')
        showCreditErrorToast({ isTrialing })
      } else {
        toast.error(errorMessage)
      }
      setMessages(prev => prev.slice(0, -1))
    } finally {
      setIsGenerating(false)
    }
  }

  const handleAccept = async () => {
    if (currentMode === 'text' && currentSuggestion) {
      // Handle text suggestion - only apply the suggested content, not reasoning
    if (onApplySuggestionWithDiff) {
      onApplySuggestionWithDiff(currentSuggestion)
    } else {
      onAcceptSuggestion(currentSuggestion)
    }

      const assistantMessage: Message = {
        role: 'assistant',
        content: currentSuggestion,
        reasoning: currentReasoning || undefined,
        mode: 'text',
      }
    setMessages(prev => [...prev, assistantMessage])
    setCurrentSuggestion(null)
    setCurrentReasoning(null)
      // Clear pending suggestion from storage when accepted
      if (typeof window !== 'undefined') {
        localStorage.removeItem(pendingSuggestionKey)
      }

    } else if (currentMode === 'image' && currentImageUrl && onMediaUpdate) {
      // Handle image suggestion - show immediately, upload in background
      setIsAccepting(true)
      const imageToUpload = currentImageUrl

      // Immediately move image to chat history using base64 (instant, no flicker)
      const tempMessage: Message = {
        role: 'assistant',
        content: 'Image generated',
        imageUrl: imageToUpload,
        mode: 'image',
        status: 'accepted'
      }
      setMessages(prev => [...prev, tempMessage])
      setCurrentImageUrl(null)

      // Clear pending suggestion from storage
      if (typeof window !== 'undefined') {
        localStorage.removeItem(pendingSuggestionKey)
        clearImageFromIndexedDB(`pending-image-${workspaceId}`)
      }

      // Upload to Firebase in background and update message URL
      try {
        const auth = getAuth()
        const userId = auth.currentUser?.uid
        if (!userId) throw new Error('Not authenticated')

        const firebaseUrl = await uploadBase64ImageToStorage(imageToUpload)

        // Save metadata to Firestore
        const mediaToken = await getCachedToken()
        await fetch(`/api/workspace/${workspaceId}/media`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${mediaToken}`,
          },
          body: JSON.stringify({
            url: firebaseUrl,
            name: `ai-generated-${Date.now()}.png`,
            type: 'image',
            size: 0,
            userId,
            tags: ['ai-generated', 'compose']
          })
        })

        // Add to post media
        onMediaUpdate([...currentMediaUrls, firebaseUrl])

        // Swap base64 URL with Firebase URL in the message (for persistence)
        setMessages(prev => prev.map(m =>
          m === tempMessage ? { ...m, imageUrl: firebaseUrl } : m
        ))
      } catch (error) {
        console.error('Error uploading image:', error)
        toast.error('Failed to upload image')
      } finally {
        setIsAccepting(false)
      }
    }
  }

  const handleReject = async () => {
    // For images, move to chat history with 'discarded' status instantly, upload in background
    if (currentMode === 'image' && currentImageUrl) {
      const imageToUpload = currentImageUrl

      // Immediately move to history with base64 (no flicker)
      const tempMessage: Message = {
        role: 'assistant',
        content: '',
        imageUrl: imageToUpload,
        mode: 'image',
        status: 'discarded'
      }
      setMessages(prev => [...prev, tempMessage])
      setCurrentImageUrl(null)

      // Clear pending suggestion from storage
      if (typeof window !== 'undefined') {
        localStorage.removeItem(pendingSuggestionKey)
        clearImageFromIndexedDB(`pending-image-${workspaceId}`)
      }

      // Upload to Firebase in background for persistence
      uploadBase64ImageToStorage(imageToUpload).then(firebaseUrl => {
        setMessages(prev => prev.map(m =>
          m === tempMessage ? { ...m, imageUrl: firebaseUrl } : m
        ))
      }).catch(error => {
        console.error('Error uploading discarded image:', error)
      })
    } else {
      setCurrentSuggestion(null)
      setCurrentReasoning(null)
      setCurrentImageUrl(null)
      if (typeof window !== 'undefined') {
        localStorage.removeItem(pendingSuggestionKey)
        await clearImageFromIndexedDB(`pending-image-${workspaceId}`)
      }
    }
  }

  // Wrapper for onAcceptAll that moves currentSuggestion to messages with accepted status
  const handleAcceptAllWithStatus = async () => {

    if (currentSuggestion && currentMode === 'text') {
      // Move the suggestion to chat history with accepted status
      const assistantMessage: Message = {
        role: 'assistant',
        content: currentSuggestion,
        reasoning: currentReasoning || undefined,
        mode: 'text',
        status: 'accepted'
      }


      setMessages(prev => [...prev, assistantMessage])
      setCurrentSuggestion(null)
      setCurrentReasoning(null)

      // Clear pending suggestion from storage
      if (typeof window !== 'undefined') {
        localStorage.removeItem(pendingSuggestionKey)
      }
    }

    // Call the original onAcceptAll
    if (onAcceptAll) {
      await onAcceptAll()
    }
  }

  // Wrapper for onDiscardAll that moves currentSuggestion to messages with discarded status
  const handleDiscardAllWithStatus = async () => {

    if (currentSuggestion && currentMode === 'text') {
      // Move the suggestion to chat history with discarded status
      const assistantMessage: Message = {
        role: 'assistant',
        content: currentSuggestion,
        reasoning: currentReasoning || undefined,
        mode: 'text',
        status: 'discarded'
      }


      setMessages(prev => [...prev, assistantMessage])
      setCurrentSuggestion(null)
      setCurrentReasoning(null)

      // Clear pending suggestion from storage
      if (typeof window !== 'undefined') {
        localStorage.removeItem(pendingSuggestionKey)
      }
    }

    // Call the original onDiscardAll
    if (onDiscardAll) {
      await onDiscardAll()
    }
  }

  const handleClearChat = async () => {
    if (messages.length > 0 || currentSuggestion || currentImageUrl) {
      setMessages([])
      setCurrentSuggestion(null)
      setCurrentReasoning(null)
      setCurrentImageUrl(null)
      
      // Clear from localStorage
      if (typeof window !== 'undefined') {
        localStorage.removeItem(storageKey)
        localStorage.removeItem(pendingSuggestionKey)
        
        // Clear pending image from IndexedDB (post-specific if postId available)
        const imageKey = postId ? `pending-image-${workspaceId}-${postId}` : `pending-image-${workspaceId}`
        await clearImageFromIndexedDB(imageKey)
      }

      // Clear from Firestore if postId is available (required for chat history)
      if (postId) {
        try {
          const chatId = `${workspaceId}_${postId}`
          await DatabaseService.deleteChatHistory(chatId)
          console.log('Chat history cleared from Firestore:', chatId)
        } catch (error) {
          console.error('Error deleting chat history from Firestore:', error)
          // Show error to user since this is an explicit action
          toast.error('Failed to clear chat history from server. Local chat cleared.')
        }
      } else {
        console.warn('Cannot clear chat from Firestore: postId is required')
      }
    }
  }

  return (
    <div className="flex flex-col h-full">
      {/* Chat Messages */}
      <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4 compose-sidebar-scrollbar">
        {messages.length === 0 && !currentSuggestion && !currentImageUrl && (
          <div className="flex items-center justify-center h-full">
            <div className="text-center px-6 max-w-sm">
              <p className="text-gray-700 dark:text-palette-cream text-base font-medium mb-2">
                {t('welcome')}
              </p>
              <p className="text-gray-400 dark:text-palette-cream/70 text-sm">
                {t('description')}
              </p>
            </div>
          </div>
        )}

        {messages.map((message, index) => (
          <MessageItem
            key={index}
            message={message}
            isLast={index === messages.length - 1}
            textSuggestions={textSuggestions}
            onAcceptAll={onAcceptAll}
            onDiscardAll={onDiscardAll}
            handleAcceptAllWithStatus={handleAcceptAllWithStatus}
            handleDiscardAllWithStatus={handleDiscardAllWithStatus}
            setPreviewImageUrl={setPreviewImageUrl}
          />
        ))}

        {/* Current streaming reasoning (shown while AI is still generating before delimiter) */}
        {currentReasoning && !currentSuggestion && currentMode === 'text' && (
          <div className="flex justify-start">
            <div className="max-w-[85%] rounded-lg px-4 py-3 bg-gray-100 dark:bg-palette-dark text-gray-900 dark:text-palette-cream border border-gray-200 dark:border-palette-cream/10">
              <p className="text-sm whitespace-pre-wrap text-gray-600 dark:text-palette-cream/80">{currentReasoning}</p>
              {isGenerating && (
                <div className="flex items-center gap-1.5 mt-2">
                  <Loader2 className="h-3 w-3 animate-spin text-gray-400 dark:text-palette-cream/50" />
                  <span className="text-xs text-gray-400 dark:text-palette-cream/50">Generating suggestion...</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Current streaming text suggestion with reasoning */}
        {currentSuggestion && currentMode === 'text' && (
          <div className="flex justify-start">
            <div className="max-w-[85%] rounded-lg px-4 py-3 bg-gray-100 dark:bg-palette-dark text-gray-900 dark:text-palette-cream border border-gray-200 dark:border-palette-cream/10">
              {/* Show reasoning text above the suggested content box */}
              {currentReasoning && (
                <p className="text-sm whitespace-pre-wrap text-gray-600 dark:text-palette-cream/80 mb-1">{currentReasoning}</p>
              )}
              {/* Show suggested content in a distinct box */}
              <SuggestedContentBox content={currentSuggestion} isStreaming={isGenerating} />
              {/* Show Apply All / Discard All buttons when textSuggestions has pending changes */}
              {(() => {
                const hasPending = hasPendingChanges(textSuggestions)
                const shouldShowApplyAllButtons = !isGenerating && !!textSuggestions && hasPending && !!onAcceptAll && !!onDiscardAll
                return shouldShowApplyAllButtons
              })() && (
                <div className="flex gap-2 mt-3 pt-3 border-t border-gray-200 dark:border-palette-cream/10">
                  <Button
                    size="sm"
                    onClick={handleAcceptAllWithStatus}
                    className="bg-green-600 hover:bg-green-600 text-white flex-1"
                  >
                    <Check className="h-4 w-4 mr-1" />
                    Apply All Changes
                  </Button>
                  <Button
                    size="sm"
                    onClick={handleDiscardAllWithStatus}
                    className="bg-gray-500 hover:bg-gray-600 text-white flex-1"
                  >
                    <X className="h-4 w-4 mr-1" />
                    Discard All
                  </Button>
                </div>
              )}
              {/* Show Accept/Discard buttons ONLY when textSuggestions doesn't exist (normal chat flow).
                  When textSuggestions exists (diff flow), we don't show these - either the diff buttons
                  are shown (if pending), or no buttons are shown (if all resolved). */}
              {!isGenerating && !textSuggestions && (
                <div className="flex gap-2 mt-3 pt-3 border-t border-gray-200 dark:border-palette-cream/10">
                  <Button
                    size="sm"
                    onClick={handleAccept}
                    className="bg-green-600 hover:bg-green-600 text-white flex-1"
                  >
                    <Check className="h-4 w-4 mr-1" />
                    Apply All Changes
                  </Button>
                  <Button
                    size="sm"
                    onClick={handleReject}
                    className="bg-gray-500 hover:bg-gray-600 text-white flex-1"
                  >
                    <X className="h-4 w-4 mr-1" />
                    Discard All
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Current image suggestion */}
        {currentImageUrl && currentMode === 'image' && (
          <div className="flex justify-start">
            <div className="max-w-[85%] rounded-lg px-4 py-3 bg-gray-100 dark:bg-palette-dark-lighter text-gray-900 dark:text-palette-cream border border-gray-200 dark:border-palette-cream/10">
              <div 
                className="relative w-full h-48 rounded-md overflow-hidden mb-2 cursor-pointer hover:opacity-90 transition-opacity bg-gray-100"
                onClick={() => setPreviewImageUrl(currentImageUrl)}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={currentImageUrl}
                  alt="Generated image"
                  className="w-full h-full object-cover"
                />
              </div>
              {!isGenerating && (
                <div className="pt-2 border-t border-gray-200 dark:border-palette-cream/10 space-y-1.5">
                  <Button
                    size="sm"
                    onClick={handleAccept}
                    disabled={isAccepting}
                    className="bg-green-600 hover:bg-green-600 text-white w-full"
                  >
                    {isAccepting ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                        Uploading...
                      </>
                    ) : (
                      <>
                        <Check className="h-4 w-4 mr-1" />
                        {t('addToPost')}
                      </>
                    )}
                  </Button>
                  <button
                    onClick={handleReject}
                    disabled={isAccepting}
                    className="w-full text-xs text-gray-400 dark:text-palette-cream/50 hover:text-gray-600 dark:hover:text-palette-cream/80 transition-colors py-1"
                  >
                    {t('startFresh')}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {isGenerating && !currentSuggestion && !currentReasoning && !currentImageUrl && (
          <div className="flex justify-start">
            {currentMode === 'image' ? (
              <div className="max-w-[85%] rounded-lg px-4 py-3 bg-gray-100 dark:bg-palette-dark border border-gray-200 dark:border-palette-cream/10">
                <div className="w-48 h-48 rounded-md bg-gray-200 dark:bg-palette-dark-lighter animate-pulse" />
              </div>
            ) : (
              <div className="max-w-[85%] rounded-lg px-4 py-3 bg-gray-100 dark:bg-palette-dark border border-gray-200 dark:border-palette-cream/10">
                <div className="flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin text-gray-500 dark:text-palette-cream/70" />
                  <p className="text-sm text-gray-500 dark:text-palette-cream/70">
                    {t('thinking')}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input Area */}
      <div className="border-t border-gray-200 dark:border-palette-cream/10 p-4 bg-gray-50 dark:bg-palette-dark relative">
        <ChatbotInput
            value={input}
          onChange={setInput}
          onSend={handleSend}
          isGenerating={isGenerating}
          disabled={isGenerating || isReadOnly}
          placeholder={t('placeholder')}
        />
        {/* Clear Chat Button - Bottom Right */}
        {(messages.length > 0 || currentSuggestion || currentImageUrl) && (
          <Button
            variant="ghost"
            size="icon"
            onClick={handleClearChat}
            className="absolute bottom-6 right-6 h-8 w-8 text-gray-500 dark:text-palette-cream/70 hover:text-gray-700 dark:hover:text-palette-cream"
            title={t('clearChat')}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        )}
      </div>

      {/* Image Preview Dialog */}
      <MediaPreviewDialog
        mediaUrls={previewImageUrl ? [previewImageUrl] : []}
        open={!!previewImageUrl}
        onOpenChange={(open) => !open && setPreviewImageUrl(null)}
      />
    </div>
  )
}

