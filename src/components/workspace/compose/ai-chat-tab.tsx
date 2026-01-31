'use client'

import React, { useState, useRef, useEffect, useCallback } from 'react'
import { Button } from '@/components/ui/button'
import { ChatbotInput } from '@/components/ui/chatbot-input'
import { Loader2, Check, X, Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { getAuth } from 'firebase/auth'
import { useAICreditToast } from '@/hooks/use-ai-credit-toast'
import Image from 'next/image'
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog'
import { StorageService } from '@/services/storage-service'
import { CitationText } from '@/components/ui/citation-text'
import { TextSuggestions, hasPendingChanges } from '@/lib/text-refinement'
import {
  syncChatHistoryToFirestore,
  loadChatHistoryFromFirestore,
  mergeChatHistories,
  shouldUseLocalCache
} from '@/lib/chat-history-sync'
import { ChatMessage } from '@/types/database'
import { DatabaseService } from '@/services/database-service'
import { useWorkspace } from '@/contexts/workspace-context'

interface Citation {
  index: number
  uri: string
  title?: string
}

interface Message {
  role: 'user' | 'assistant'
  content: string
  imageUrl?: string // For image generation results
  mode?: 'text' | 'image' // Track what mode was used
  mentionedPages?: string[] // URLs of pages mentioned for context
  citations?: Citation[] // Grounding citations from Gemini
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
          <div className="absolute top-2 right-2">
            {message.status === 'accepted' ? (
              <Check className="h-4 w-4 text-green-600 dark:text-green-400" />
            ) : (
              <X className="h-4 w-4 text-red-600 dark:text-red-400" />
            )}
          </div>
        )}
        {message.imageUrl ? (
          <div className="space-y-2">
            <div
              className="relative w-full h-48 rounded-md overflow-hidden cursor-pointer hover:opacity-90 transition-opacity bg-gray-100"
              onClick={() => setPreviewImageUrl(message.imageUrl || null)}
            >
              {message.imageUrl.startsWith('data:') ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={message.imageUrl}
                  alt="Generated image"
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    console.error('Image load error:', e);
                  }}
                  onLoad={() => {
                  }}
                />
              ) : (
                <Image
                  src={message.imageUrl}
                  alt="Generated image"
                  fill
                  className="object-cover"
                  unoptimized={message.imageUrl.startsWith('data:')}
                  onError={(e) => {
                    console.error('Image load error:', e);
                  }}
                />
              )}
            </div>
            {message.content && (
              <CitationText text={message.content} citations={message.citations} />
            )}
          </div>
        ) : (
          <CitationText text={message.content} citations={message.citations} />
        )}
        {/* Show Apply All / Discard All buttons on last assistant message when there are pending text suggestions */}
        {shouldShowButtonsOnMessage && (
          <div className="flex gap-2 mt-3 pt-3 border-t border-gray-200 dark:border-palette-cream/10">
            <Button
              size="sm"
              onClick={handleAcceptAllWithStatus}
              className="bg-green-600 hover:bg-green-700 text-white flex-1"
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
}: AIChatTabProps) {
  const t = useTranslations('compose.aiChat')
  const { currentWorkspace } = useWorkspace()
  const { showCreditErrorToast } = useAICreditToast()
  
  // Check if brand search (datastore) is active for this workspace
  const isBrandSearchEnabled = currentWorkspace?.searchConfig?.status === 'active'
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
  const loadPendingTextSuggestion = (): string | null => {
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem(pendingSuggestionKey)
        if (stored) {
          const parsed = JSON.parse(stored)
          if (parsed.type === 'text') {
            return parsed.content
          }
        }
      } catch (error) {
        console.error('Error loading pending text suggestion:', error)
      }
    }
    return null
  }
  
  const pendingTextSuggestion = loadPendingTextSuggestion()
  
  const [input, setInput] = useState('')
  const [isGenerating, setIsGenerating] = useState(false)
  const [currentSuggestion, setCurrentSuggestion] = useState<string | null>(pendingTextSuggestion)
  
  const [currentCitations, setCurrentCitations] = useState<Citation[]>([])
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
  
  // Clear currentSuggestion when textSuggestions has no more pending changes
  // This allows the "Apply All"/"Discard All" buttons to show when chunks are individually processed
  // NOTE: Only moves to messages when textSuggestions exists (text refinement flow).
  // For normal chat flow (textSuggestions undefined), suggestions remain unresolved until user accepts/discards.
  React.useEffect(() => {
    // Don't clear currentSuggestion while streaming is in progress
    // Move to messages ONLY if:
    // 1. We have a currentSuggestion
    // 2. Streaming is complete (!isGenerating)
    // 3. textSuggestions exists (text refinement flow) AND has no pending changes
    // For normal chat flow (textSuggestions undefined), suggestion stays unresolved until user accepts/discards
    const shouldMoveToMessages = currentSuggestion && 
      !isGenerating && 
      textSuggestions && // Only move when textSuggestions exists (text refinement flow)
      !hasPendingChanges(textSuggestions)
    
    if (shouldMoveToMessages) {
      // All chunks have been processed, clear the current suggestion
      // Move to chat history
      const assistantMessage: Message = { 
        role: 'assistant', 
        content: currentSuggestion,
        mode: 'text',
        citations: currentCitations.length > 0 ? currentCitations : undefined
      }
      setMessages(prev => {
        return [...prev, assistantMessage]
      })
      setCurrentSuggestion(null)
      setCurrentCitations([])
      
      // Clear from storage
      if (typeof window !== 'undefined') {
        localStorage.removeItem(pendingSuggestionKey)
      }
    } else {
    }
  }, [currentSuggestion, textSuggestions, currentCitations, pendingSuggestionKey, isGenerating, messages.length])
  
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

          // Reload pending text suggestion
          const pendingStored = localStorage.getItem(pendingSuggestionKey)
          if (pendingStored) {
            const pendingParsed = JSON.parse(pendingStored)
            if (pendingParsed.type === 'text') {
              setCurrentSuggestion(pendingParsed.content)
            }
          } else {
            setCurrentSuggestion(null)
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
          // Save text suggestions to localStorage
    if (currentSuggestion) {
            const pending = {
              type: 'text',
              content: currentSuggestion,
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
  }, [currentSuggestion, currentImageUrl, pendingSuggestionKey, workspaceId, saveImageToIndexedDB, clearImageFromIndexedDB])

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  useEffect(() => {
    scrollToBottom()
  }, [messages, currentSuggestion, currentImageUrl])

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
      // Strip citation markers from the text before applying to post
      const textWithoutCitations = currentSuggestion.replace(/\s*\[cite:\s*\d+(?:\s+[^\]]+)?\]/gi, '')
      
      // Mark this suggestion as auto-applied
      lastAutoAppliedSuggestionRef.current = currentSuggestion
      
      // Auto-apply creates diff chunks - user must still click "Apply All Changes" to finalize
      onApplySuggestionWithDiff(textWithoutCitations)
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
  
  const handleSend = async (prompt: string, mentionedPageUrls?: string[], selectedTool?: string | null) => {
    // mentionedPageUrls parameter kept for backward compatibility but no longer used
    if (!prompt.trim() || isGenerating) return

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
        mode: 'text'
      }
      updatedMessages.push(assistantMessage)
    } else {
    }
    
    // If there's a pending image suggestion, add it to history
    // Upload to Firebase Storage first if it's a base64 data URL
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

        // Find the most recent generated image for iteration
        let existingImageBase64: string | undefined
        let existingImageMimeType: string | undefined
        
        // Look for the most recent assistant image message in the updated messages
        // (which now includes any pending suggestion that was just added)
        for (let i = updatedMessages.length - 1; i >= 0; i--) {
          if (updatedMessages[i].role === 'assistant' && updatedMessages[i].imageUrl && updatedMessages[i].mode === 'image') {
            const imageUrl = updatedMessages[i].imageUrl!
            
            // Extract base64 and mime type from data URL
            if (imageUrl.startsWith('data:')) {
              const matches = imageUrl.match(/^data:([^;]+);base64,(.+)$/)
              if (matches) {
                existingImageMimeType = matches[1]
                existingImageBase64 = matches[2]
              } else {
              }
            }
            break
          }
        }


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
        // Find the most recent assistant text message for base text
        // Always default to currentPost - it's the original post content that should be the base reference
        let baseText = currentPost
        // Only use assistant messages from the conversation history (not pending suggestions that were just added)
        // Look for accepted assistant messages that are already in the messages array (before we added the pending suggestion)
        // Search only in the original messages array, not in updatedMessages which may include the pending suggestion
        // IMPORTANT: For the first user-initiated iteration, always use currentPost as the base reference
        // This ensures the AI always iterates on the original post content, not on any stored suggestions
        const hasAcceptedAssistantMessages = messages.some(m => m.role === 'assistant' && m.mode === 'text' && m.content)
        const hasUserMessages = messages.some(m => m.role === 'user')
        
        
        // Only use assistant messages if:
        // 1. There are accepted assistant messages in the conversation
        // 2. AND there are user messages (meaning this is a continuation of an existing conversation)
        // For the first user message (no user messages in stored history), always use currentPost
        if (hasAcceptedAssistantMessages && hasUserMessages) {
          // Only search for assistant messages if there are already accepted ones in the conversation
          // AND there are user messages, meaning this is a continuation, not the first iteration
          for (let i = messages.length - 1; i >= 0; i--) {
            if (messages[i].role === 'assistant' && messages[i].mode === 'text' && messages[i].content) {
              baseText = messages[i].content
              break
            }
          }
        }
        // If no user messages in history (first iteration) OR no accepted assistant messages, baseText remains as currentPost (already set above)
        if (baseText === currentPost) {
        }
        
      // Determine endpoint based on selected tool
      let endpoint = '/api/ai/chat/base' // Default to base (no tools)
      if (selectedTool === 'brand-search') {
        endpoint = '/api/ai/chat/brand-search'
      } else if (selectedTool === 'web-search') {
        endpoint = '/api/ai/chat/web-search'
      }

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
                    setCurrentSuggestion(accumulatedText)
                  }

                  if (data.textWithCitations) {
                    textChunks = [data.textWithCitations]
                    accumulatedText = data.textWithCitations
                    setCurrentSuggestion(accumulatedText)
                  }

                  if (data.done) {
                    if (data.citations) {
                      setCurrentCitations(data.citations)
                    }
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
            setCurrentSuggestion(accumulatedText)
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
                setCurrentSuggestion(accumulatedText)
              }

              // Handle text with citations (replaces previous accumulated text)
              if (data.textWithCitations) {
                textChunks = [data.textWithCitations]
                accumulatedText = data.textWithCitations
                setCurrentSuggestion(accumulatedText)
              }

              // Capture citations from final message
              if (data.done) {
                if (data.citations) {
                  setCurrentCitations(data.citations)
                }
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
      // Strip citation markers from the text before applying to post
      // This removes [cite: N] patterns so they don't appear in the post text area
      const textWithoutCitations = currentSuggestion.replace(/\s*\[cite:\s*\d+(?:\s+[^\]]+)?\]/gi, '')
      
      
      // Handle text suggestion
    if (onApplySuggestionWithDiff) {
      onApplySuggestionWithDiff(textWithoutCitations)
    } else {
      onAcceptSuggestion(textWithoutCitations)
    }
    
      const assistantMessage: Message = { 
        role: 'assistant', 
        content: currentSuggestion, // Keep citations in chat history
        mode: 'text',
        citations: currentCitations.length > 0 ? currentCitations : undefined
      }
    setMessages(prev => [...prev, assistantMessage])
    setCurrentSuggestion(null)
    setCurrentCitations([])
      // Clear pending suggestion from storage when accepted
      if (typeof window !== 'undefined') {
        localStorage.removeItem(pendingSuggestionKey)
      }
      
    } else if (currentMode === 'image' && currentImageUrl && onMediaUpdate) {
      // Handle image suggestion - upload to Firebase Storage first
      setIsAccepting(true)
      try {
        const auth = getAuth()
        const userId = auth.currentUser?.uid
        
        if (!userId) {
          throw new Error('Not authenticated')
        }
        
        toast.info('Uploading image...')
        
        // Convert base64 to File
        const base64Data = currentImageUrl.split(',')[1]
        const mimeType = currentImageUrl.match(/data:([^;]+);/)?.[1] || 'image/png'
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
            name: file.name,
            type: 'image',
            size: file.size,
            userId: userId,
            tags: ['ai-generated', 'compose']
          })
        })
        
        // Add the Firebase URL to the post's media
        onMediaUpdate([...currentMediaUrls, firebaseUrl])
        
        // Store the Firebase URL in the message instead of base64
        const assistantMessage: Message = { 
          role: 'assistant', 
          content: 'Image generated',
          imageUrl: firebaseUrl, // Use Firebase Storage URL instead of base64
          mode: 'image'
        }
        setMessages(prev => [...prev, assistantMessage])
        setCurrentImageUrl(null)
        // Clear pending suggestion from storage when accepted
        if (typeof window !== 'undefined') {
          localStorage.removeItem(pendingSuggestionKey)
          await clearImageFromIndexedDB(`pending-image-${workspaceId}`)
        }
      } catch (error) {
        console.error('Error uploading image:', error)
        toast.error('Failed to upload image')
      } finally {
        setIsAccepting(false)
      }
    }
  }

  const handleReject = async () => {
    setCurrentSuggestion(null)
    setCurrentCitations([])
    setCurrentImageUrl(null)
    // Clear pending suggestion from storage when rejected
    if (typeof window !== 'undefined') {
      localStorage.removeItem(pendingSuggestionKey)
      await clearImageFromIndexedDB(`pending-image-${workspaceId}`)
    }
  }

  // Wrapper for onAcceptAll that moves currentSuggestion to messages with accepted status
  const handleAcceptAllWithStatus = async () => {
    
    if (currentSuggestion && currentMode === 'text') {
      // Move the suggestion to chat history with accepted status
      const assistantMessage: Message = {
        role: 'assistant',
        content: currentSuggestion,
        mode: 'text',
        citations: currentCitations.length > 0 ? currentCitations : undefined,
        status: 'accepted'
      }
      
      
      setMessages(prev => [...prev, assistantMessage])
      setCurrentSuggestion(null)
      setCurrentCitations([])
      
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
        mode: 'text',
        citations: currentCitations.length > 0 ? currentCitations : undefined,
        status: 'discarded'
      }
      
      
      setMessages(prev => [...prev, assistantMessage])
      setCurrentSuggestion(null)
      setCurrentCitations([])
      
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

        {/* Current streaming text suggestion */}
        {currentSuggestion && currentMode === 'text' && (
          <div className="flex justify-start">
            <div className="max-w-[85%] rounded-lg px-4 py-3 bg-gray-100 dark:bg-palette-dark-lighter text-gray-900 dark:text-palette-cream border border-gray-200 dark:border-palette-cream/10">
              <CitationText text={currentSuggestion} citations={currentCitations} />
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
                    className="bg-green-600 hover:bg-green-700 text-white flex-1"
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
              {/* Show Accept/Discard buttons when there are no pending textSuggestions.
                  When textSuggestions exists with pending changes, those buttons are shown instead. */}
              {!isGenerating && !hasPendingChanges(textSuggestions) && (
                <div className="flex gap-2 mt-3 pt-3 border-t border-gray-200 dark:border-palette-cream/10">
                  <Button
                    size="sm"
                    onClick={handleAccept}
                    className="bg-green-600 hover:bg-green-700 text-white flex-1"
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
                className="relative w-full h-64 rounded-md overflow-hidden mb-2 cursor-pointer hover:opacity-90 transition-opacity bg-gray-100"
                onClick={() => setPreviewImageUrl(currentImageUrl)}
              >
                {currentImageUrl.startsWith('data:') ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={currentImageUrl}
                    alt="Generated image"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Image
                    src={currentImageUrl}
                    alt="Generated image"
                    fill
                    className="object-cover"
                    unoptimized={currentImageUrl.startsWith('data:')}
                  />
                )}
              </div>
              {!isGenerating && (
                <div className="flex gap-2 pt-2 border-t border-gray-200 dark:border-palette-cream/10">
                  <Button
                    size="sm"
                    onClick={handleAccept}
                    disabled={isAccepting}
                    className="bg-green-600 hover:bg-green-700 text-white flex-1"
                  >
                    {isAccepting ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                        Uploading...
                      </>
                    ) : (
                      <>
                        <Check className="h-4 w-4 mr-1" />
                        Apply All Changes
                      </>
                    )}
                  </Button>
                  <Button
                    size="sm"
                    onClick={handleReject}
                    disabled={isAccepting}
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

        {isGenerating && !currentSuggestion && !currentImageUrl && (
          <div className="flex justify-start">
            <div className="max-w-[85%] rounded-lg px-4 py-3 bg-gray-100 dark:bg-palette-dark border border-gray-200 dark:border-palette-cream/10">
              <div className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin text-gray-500 dark:text-palette-cream/70" />
                <p className="text-sm text-gray-500 dark:text-palette-cream/70">
                  {currentMode === 'image' ? t('generatingImage') : t('thinking')}
                </p>
              </div>
            </div>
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
            disabled={isGenerating}
          placeholder={t('placeholder')}
          isBrandSearchEnabled={isBrandSearchEnabled}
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
      <Dialog open={!!previewImageUrl} onOpenChange={(open) => !open && setPreviewImageUrl(null)}>
        <DialogContent className="max-w-4xl w-[90vw] max-h-[90vh] p-0">
          <DialogTitle className="sr-only">Image Preview</DialogTitle>
          {previewImageUrl && (
            <div className="relative w-full h-[80vh] bg-gray-100">
              {previewImageUrl.startsWith('data:') ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={previewImageUrl}
                  alt="Image preview"
                  className="w-full h-full object-contain"
                />
              ) : (
                <Image
                  src={previewImageUrl}
                  alt="Image preview"
                  fill
                  className="object-contain"
                  unoptimized={previewImageUrl.startsWith('data:')}
                />
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

