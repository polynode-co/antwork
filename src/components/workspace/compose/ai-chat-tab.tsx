'use client'

import React, { useState, useRef, useEffect, useCallback } from 'react'
import { Button } from '@/components/ui/button'
import { ChatbotInput } from '@/components/ui/chatbot-input'
import { Loader2, Check, X, Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { getAuth } from 'firebase/auth'
import Image from 'next/image'
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog'
import { StorageService } from '@/services/storage-service'
import { useIndexedPages } from '@/hooks/use-indexed-pages'
import { type MentionItem } from '@/components/ui/mention-input'
import { CitationText } from '@/components/ui/citation-text'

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
}

interface AIChatTabProps {
  workspaceId: string
  postId?: string | null // Optional post ID for per-post chat history
  currentPost: string
  onAcceptSuggestion: (text: string) => void
  onApplySuggestionWithDiff?: (text: string) => void
  onMediaUpdate?: (mediaUrls: string[]) => void // For adding generated images to post
  currentMediaUrls?: string[] // Current media in the post
}

export function AIChatTab({ 
  workspaceId, 
  postId,
  currentPost, 
  onAcceptSuggestion,
  onApplySuggestionWithDiff,
  onMediaUpdate,
  currentMediaUrls = []
}: AIChatTabProps) {
  const t = useTranslations('compose.aiChat')
  // Use post-specific storage key if postId is provided, otherwise use workspace-level key
  const storageKey = postId ? `ai-chat-messages-${workspaceId}-${postId}` : `ai-chat-messages-${workspaceId}`
  const pendingSuggestionKey = postId ? `ai-chat-pending-${workspaceId}-${postId}` : `ai-chat-pending-${workspaceId}`
  
  // #region agent log
  fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:component-render',message:'Component render - postId and storageKey',data:{postId,storageKey,workspaceId},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A'})}).catch(()=>{});
  // #endregion
  
  // Fetch indexed pages for mentions
  const { pages: indexedPages, isLoading: pagesLoading } = useIndexedPages(workspaceId)
  
  // Load messages from localStorage on mount
  const [messages, setMessages] = useState<Message[]>(() => {
    // #region agent log
    fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:useState-init',message:'useState initializer - loading messages',data:{storageKey,postId},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A'})}).catch(()=>{});
    // #endregion
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem(storageKey)
        // #region agent log
        fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:useState-init-stored',message:'localStorage.getItem result',data:{storageKey,hasStored:!!stored,storedLength:stored?.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A'})}).catch(()=>{});
        // #endregion
        if (stored) {
          const parsed = JSON.parse(stored)
          // #region agent log
          fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:useState-init-parsed',message:'Parsed messages from localStorage',data:{storageKey,messageCount:parsed?.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A'})}).catch(()=>{});
          // #endregion
          return parsed
        }
      } catch (error) {
        console.error('Error loading chat messages:', error)
        // #region agent log
        fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:useState-init-error',message:'Error loading messages',data:{storageKey,error:String(error)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A'})}).catch(()=>{});
        // #endregion
      }
    }
    // #region agent log
    fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:useState-init-empty',message:'Returning empty messages array',data:{storageKey},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A'})}).catch(()=>{});
    // #endregion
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
    // #region agent log
    fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:useEffect-postId',message:'useEffect triggered - postId changed',data:{postId,storageKey,pendingSuggestionKey,currentMessageCount:messages.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B'})}).catch(()=>{});
    // #endregion
    // Set flag to prevent save effect from overwriting during reload
    isReloadingRef.current = true
    if (typeof window !== 'undefined') {
      try {
        // Reload messages for the new postId
        const stored = localStorage.getItem(storageKey)
        // #region agent log
        fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:useEffect-postId-stored',message:'Loading messages for new postId',data:{storageKey,hasStored:!!stored},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B'})}).catch(()=>{});
        // #endregion
        if (stored) {
          const parsed = JSON.parse(stored)
          setMessages(parsed)
          // #region agent log
          fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:useEffect-postId-setMessages',message:'setMessages called with loaded messages',data:{storageKey,messageCount:parsed.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B'})}).catch(()=>{});
          // #endregion
        } else {
          setMessages([])
          // #region agent log
          fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:useEffect-postId-empty',message:'No stored messages, setting empty array',data:{storageKey},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B'})}).catch(()=>{});
          // #endregion
        }

        // Reload pending text suggestion
        const pendingStored = localStorage.getItem(pendingSuggestionKey)
        if (pendingStored) {
          const pendingParsed = JSON.parse(pendingStored)
          if (pendingParsed.type === 'text') {
            setCurrentSuggestion(pendingParsed.content)
            // #region agent log
            fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:useEffect-postId-pending-text',message:'Loaded pending text suggestion',data:{pendingSuggestionKey},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B'})}).catch(()=>{});
            // #endregion
          }
        } else {
          setCurrentSuggestion(null)
          // #region agent log
          fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:useEffect-postId-pending-empty',message:'No pending suggestion, clearing',data:{pendingSuggestionKey},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B'})}).catch(()=>{});
          // #endregion
        }

        // Reload pending image (post-specific)
        const imageKey = postId ? `pending-image-${workspaceId}-${postId}` : `pending-image-${workspaceId}`
        loadImageFromIndexedDB(imageKey).then((imageUrl) => {
          if (imageUrl) {
            setCurrentImageUrl(imageUrl)
            setCurrentMode('image')
            // #region agent log
            fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:useEffect-postId-pending-image',message:'Loaded pending image',data:{imageKey},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B'})}).catch(()=>{});
            // #endregion
          } else {
            setCurrentImageUrl(null)
            setCurrentMode('text')
            // #region agent log
            fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:useEffect-postId-pending-image-empty',message:'No pending image, clearing',data:{imageKey},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B'})}).catch(()=>{});
            // #endregion
          }
        })
      } catch (error) {
        console.error('Error reloading chat data:', error)
        // #region agent log
        fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:useEffect-postId-error',message:'Error reloading chat data',data:{storageKey,error:String(error)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B'})}).catch(()=>{});
        // #endregion
      } finally {
        // Reset reload flag and update storage key ref at the end of reload
        isReloadingRef.current = false
        previousStorageKeyRef.current = storageKey
        // #region agent log
        fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:useEffect-postId-complete',message:'Reload complete, resetting flags',data:{storageKey},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B'})}).catch(()=>{});
        // #endregion
      }
    }
  }, [postId, storageKey, pendingSuggestionKey, workspaceId, loadImageFromIndexedDB])
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null)
  const [isAccepting, setIsAccepting] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const previousStorageKeyRef = useRef<string>(storageKey)

  // Save messages to localStorage whenever they change (but not when storageKey changes)
  useEffect(() => {
    // Skip saving if we're currently reloading messages due to storageKey change
    if (isReloadingRef.current) {
      // #region agent log
      fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:useEffect-save-messages-skip-reload',message:'Skipping save - reloading messages',data:{storageKey},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'C'})}).catch(()=>{});
      // #endregion
      return
    }

    // Only save if storageKey hasn't changed (i.e., only when messages actually change)
    if (previousStorageKeyRef.current === storageKey && typeof window !== 'undefined') {
      try {
        localStorage.setItem(storageKey, JSON.stringify(messages))
        // #region agent log
        fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:useEffect-save-messages',message:'Saving messages to localStorage',data:{storageKey,messageCount:messages.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'C'})}).catch(()=>{});
        // #endregion
      } catch (error) {
        console.error('Error saving chat messages:', error)
        // #region agent log
        fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:useEffect-save-messages-error',message:'Error saving messages',data:{storageKey,error:String(error)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'C'})}).catch(()=>{});
        // #endregion
      }
    } else if (previousStorageKeyRef.current !== storageKey) {
      // StorageKey changed but we're not reloading (shouldn't happen, but handle it)
      // Don't update ref here - reload effect will do it
      // #region agent log
      fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:useEffect-save-messages-skip',message:'Skipping save - storageKey changed',data:{oldStorageKey:previousStorageKeyRef.current,newStorageKey:storageKey},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'C'})}).catch(()=>{});
      // #endregion
    }
  }, [messages, storageKey])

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

  // Convert indexed pages to mention items
  const mentionItems: MentionItem[] = React.useMemo(() => {
    return indexedPages.map(page => ({
      id: page.id,
      label: page.title || page.uri,
      value: page.uri,
      description: page.uri,
    }))
  }, [indexedPages])

  const handleSend = async (prompt: string, mentionedPageUrls?: string[], selectedTool?: string | null) => {
    if (!prompt.trim() || isGenerating) return

    // Determine mode from selected tool
    const sendMode: 'text' | 'image' = selectedTool === 'image-generation' ? 'image' : 'text'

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
    }
    
    // If there's a pending image suggestion, add it to history
    if (currentImageUrl && currentMode === 'image') {
      const assistantMessage: Message = {
        role: 'assistant',
        content: '', // Image messages can have empty content
        imageUrl: currentImageUrl,
        mode: 'image'
      }
      updatedMessages.push(assistantMessage)
    }

    const userMessage: Message = { 
      role: 'user', 
      content: prompt.trim(), 
      mode: sendMode,
      mentionedPages: mentionedPageUrls 
    }
    updatedMessages.push(userMessage)
    
    setMessages(updatedMessages)
    
    // #region agent log
    fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:handleSend:before-setInput',message:'Before setInput empty string',data:{currentInput:input},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'E'})}).catch(()=>{});
    // #endregion
    
    setInput('')
    
    // #region agent log
    fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:handleSend:after-setInput',message:'After setInput empty string',data:{},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'E'})}).catch(()=>{});
    // #endregion
    
    setIsGenerating(true)
    setCurrentSuggestion(null)
    setCurrentImageUrl(null)
    setCurrentMode(sendMode)

    try {
      // Get Firebase auth token
      const auth = getAuth()
      const token = await auth.currentUser?.getIdToken()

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
          toast.success(t('imageGenerated'))
        } else {
          throw new Error('No image generated')
        }
      } else {
        // Handle text generation/refinement
        // Find the most recent assistant text message for base text
        let baseText = currentPost
        for (let i = updatedMessages.length - 1; i >= 0; i--) {
          if (updatedMessages[i].role === 'assistant' && updatedMessages[i].mode === 'text' && updatedMessages[i].content) {
            baseText = updatedMessages[i].content
            break
          }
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
            messages: updatedMessages,
            mentionedPages: mentionedPageUrls,
        }),
      })
      if (!response.ok) {
        throw new Error('Failed to get response')
      }

      // Handle streaming response
      const reader = response.body?.getReader()
      const decoder = new TextDecoder()
      let accumulatedText = ''
        let buffer = ''

      if (!reader) {
        throw new Error('No reader available')
      }
      
      while (true) {
        const { done, value } = await reader.read()
        
        if (done) break

        const chunk = decoder.decode(value, { stream: true })
        buffer += chunk
        
        const lines = buffer.split('\n\n')
        buffer = lines.pop() || ''

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            try {
              const dataStr = line.slice(6).trim()
              const data = JSON.parse(dataStr)
              
              if (data.error) {
                throw new Error(data.error)
              }
              
              if (data.text) {
                accumulatedText += data.text
                setCurrentSuggestion(accumulatedText)
              }
              
              // Handle text with citations (replaces previous accumulated text)
              if (data.textWithCitations) {
                accumulatedText = data.textWithCitations
                setCurrentSuggestion(accumulatedText)              }
              
              // Capture citations from final message
              if (data.done && data.citations) {
                setCurrentCitations(data.citations)
              } else if (data.done) {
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
      toast.error(error instanceof Error ? error.message : 'Failed to send message')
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
        await fetch(`/api/workspace/${workspaceId}/media`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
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
        
        const assistantMessage: Message = { 
          role: 'assistant', 
          content: 'Image generated',
          imageUrl: currentImageUrl,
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

  const handleClearChat = async () => {
    if (messages.length > 0 || currentSuggestion || currentImageUrl) {
      const confirmed = window.confirm(t('clearChatConfirm'))
      if (confirmed) {
      setMessages([])
      setCurrentSuggestion(null)
      setCurrentImageUrl(null)
      // Clear both messages and pending suggestion from storage
      if (typeof window !== 'undefined') {
        localStorage.removeItem(storageKey)
        localStorage.removeItem(pendingSuggestionKey)
        await clearImageFromIndexedDB(`pending-image-${workspaceId}`)
      }
        toast.success(t('conversationCleared'))
      }
    }
  }

  return (
    <div className="flex flex-col h-full">
      {/* Header with Clear Button */}
      {(messages.length > 0 || currentSuggestion || currentImageUrl) && (
        <div className="border-b border-gray-200 px-6 py-3 flex justify-end">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleClearChat}
            className="text-gray-500 dark:text-palette-cream/70 hover:text-gray-700 dark:hover:text-palette-cream"
          >
            <Trash2 className="h-4 w-4 mr-1" />
            {t('clearChat')}
          </Button>
        </div>
      )}
      
      {/* Chat Messages */}
      <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4 scrollbar-thin">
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

        {messages.map((message, index) => {
          
          return (
          <div
            key={index}
            className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            <div
              className={`max-w-[85%] rounded-lg px-4 py-3 ${
                message.role === 'user'
                  ? 'bg-palette-orange text-white'
                  : 'bg-gray-100 dark:bg-[#222222] text-gray-900 dark:text-palette-cream border border-gray-200 dark:border-palette-cream/10'
              }`}
            >
              {message.imageUrl ? (
                <div className="space-y-2">
                  <div 
                    className="relative w-full h-48 rounded-md overflow-hidden cursor-pointer hover:opacity-90 transition-opacity bg-gray-100"
                    onClick={() => setPreviewImageUrl(message.imageUrl || null)}
                  >
                    {message.imageUrl.startsWith('data:') ? (
                      // Use img tag for data URLs instead of Next Image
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
            </div>
          </div>
        )})}

        {/* Current streaming text suggestion */}
        {currentSuggestion && currentMode === 'text' && (
          <div className="flex justify-start">
            <div className="max-w-[85%] rounded-lg px-4 py-3 bg-purple-50 dark:bg-purple-900/30 text-gray-900 dark:text-palette-cream border border-purple-200 dark:border-purple-800">
              <CitationText text={currentSuggestion} citations={currentCitations} />
              {!isGenerating && (
                <div className="flex gap-2 mt-3 pt-3 border-t border-purple-200">
                  <Button
                    size="sm"
                    onClick={handleAccept}
                    className="bg-palette-orange hover:bg-palette-orange/90 text-white"
                  >
                    <Check className="h-4 w-4 mr-1" />
                    {t('accept')}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleReject}
                    className="border-gray-300"
                  >
                    <X className="h-4 w-4 mr-1" />
                    {t('reject')}
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Current image suggestion */}
        {currentImageUrl && currentMode === 'image' && (
          <div className="flex justify-start">
            <div className="max-w-[85%] rounded-lg px-4 py-3 bg-purple-50 dark:bg-purple-900/30 text-gray-900 dark:text-palette-cream border border-purple-200 dark:border-purple-800">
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
                <div className="flex gap-2 pt-2 border-t border-purple-200">
                  <Button
                    size="sm"
                    onClick={handleAccept}
                    disabled={isAccepting}
                    className="bg-palette-orange hover:bg-palette-orange/90 text-white"
                  >
                    {isAccepting ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                        Uploading...
                      </>
                    ) : (
                      <>
                        <Check className="h-4 w-4 mr-1" />
                        {t('accept')}
                      </>
                    )}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleReject}
                    disabled={isAccepting}
                    className="border-gray-300"
                  >
                    <X className="h-4 w-4 mr-1" />
                    {t('reject')}
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}

        {isGenerating && !currentSuggestion && !currentImageUrl && (
          <div className="flex justify-start">
            <div className="max-w-[85%] rounded-lg px-4 py-3 bg-gray-100 dark:bg-[#222222] border border-gray-200 dark:border-palette-cream/10">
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
      <div className="border-t border-gray-200 dark:border-palette-cream/10 p-4 bg-gray-50 dark:bg-[#222222]">
        <ChatbotInput
            value={input}
          onChange={setInput}
          onSend={handleSend}
          isGenerating={isGenerating}
            disabled={isGenerating}
          placeholder={t('placeholder')}
          mentionItems={mentionItems}
          mentionLoading={pagesLoading}
        />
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

