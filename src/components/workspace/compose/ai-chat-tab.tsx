'use client'

import React, { useState, useRef, useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Send, Loader2, Check, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { getAuth } from 'firebase/auth'

interface Message {
  role: 'user' | 'assistant'
  content: string
}

interface AIChatTabProps {
  workspaceId: string
  currentPost: string
  onAcceptSuggestion: (text: string) => void
  onApplySuggestionWithDiff?: (text: string) => void
}

export function AIChatTab({ 
  workspaceId, 
  currentPost, 
  onAcceptSuggestion,
  onApplySuggestionWithDiff
}: AIChatTabProps) {
  const t = useTranslations('compose.aiChat')
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [isGenerating, setIsGenerating] = useState(false)
  const [currentSuggestion, setCurrentSuggestion] = useState<string | null>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // #region agent log
  useEffect(() => {
    if (currentSuggestion) {
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:36',message:'currentSuggestion changed',data:{hasSuggestion:!!currentSuggestion,suggestionLength:currentSuggestion?.length,suggestionPreview:currentSuggestion?.substring(0,100),isGenerating},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'O'})}).catch(()=>{});
    }
  }, [currentSuggestion, isGenerating])
  // #endregion

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  useEffect(() => {
    scrollToBottom()
  }, [messages, currentSuggestion])

  const handleSend = async () => {
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:62',message:'handleSend called',data:{hasInput:!!input.trim(),isGenerating,inputPreview:input.substring(0,50)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'AA'})}).catch(()=>{});
    // #endregion
    
    if (!input.trim() || isGenerating) return

    const userMessage: Message = { role: 'user', content: input.trim() }
    setMessages(prev => [...prev, userMessage])
    setInput('')
    setIsGenerating(true)
    setCurrentSuggestion(null)

    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:75',message:'About to fetch API',data:{workspaceId,currentPostLength:currentPost?.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'AB'})}).catch(()=>{});
    // #endregion

    try {
      // Get Firebase auth token
      const auth = getAuth()
      const token = await auth.currentUser?.getIdToken()

      if (!token) {
        throw new Error('Not authenticated')
      }

      const response = await fetch('/api/ai/chat-refine', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          workspaceId,
          currentPost,
          messages: [...messages, userMessage]
        }),
      })

      if (!response.ok) {
        throw new Error('Failed to get response')
      }

      // Handle streaming response
      const reader = response.body?.getReader()
      const decoder = new TextDecoder()
      let accumulatedText = ''
      let buffer = '' // Buffer for incomplete SSE messages

      if (!reader) {
        throw new Error('No reader available')
      }

      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:106',message:'Starting stream read loop',data:{hasReader:!!reader},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'P'})}).catch(()=>{});
      // #endregion
      
      while (true) {
        const { done, value } = await reader.read()
        
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:113',message:'Reader read',data:{done,hasValue:!!value,valueLength:value?.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'Q'})}).catch(()=>{});
        // #endregion
        
        if (done) break

        const chunk = decoder.decode(value, { stream: true })
        buffer += chunk
        
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:124',message:'Chunk decoded',data:{chunkLength:chunk.length,bufferLength:buffer.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'R'})}).catch(()=>{});
        // #endregion
        
        // Split by SSE message delimiter, but keep the last incomplete part
        const lines = buffer.split('\n\n')
        // The last element might be incomplete, so keep it in buffer
        buffer = lines.pop() || ''

        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:136',message:'Lines split',data:{linesCount:lines.length,remainingBufferLength:buffer.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'S'})}).catch(()=>{});
        // #endregion

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            try {
              const dataStr = line.slice(6).trim()
              const data = JSON.parse(dataStr)
              
              // #region agent log
              fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:148',message:'SSE data parsed',data:{hasText:!!data.text,textLength:data.text?.length,isDone:!!data.done,hasError:!!data.error,accumulatedLength:accumulatedText.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'T'})}).catch(()=>{});
              // #endregion
              
              if (data.error) {
                throw new Error(data.error)
              }
              
              if (data.text) {
                accumulatedText += data.text
                setCurrentSuggestion(accumulatedText)
                // #region agent log
                fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:161',message:'Accumulated text updated',data:{newAccumulatedLength:accumulatedText.length,textPreview:accumulatedText.substring(0,100)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'U'})}).catch(()=>{});
                // #endregion
              }
              
              if (data.done) {
                // #region agent log
                fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:169',message:'Stream done',data:{finalTextLength:accumulatedText.length,finalTextPreview:accumulatedText.substring(0,100)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'V'})}).catch(()=>{});
                // #endregion
                // Stream complete - keep as current suggestion (don't auto-add to messages)
                // User must explicitly accept or reject
                // currentSuggestion already has the accumulated text, just break
              }
            } catch (parseError) {
              // #region agent log
              fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:183',message:'Parse error',data:{error:parseError instanceof Error ? parseError.message : 'Unknown',line:line.substring(0,100)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'W'})}).catch(()=>{});
              // #endregion
              console.error('Failed to parse SSE message:', line, parseError)
            }
          }
        }
      }
      
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:193',message:'Stream loop exited',data:{finalAccumulatedLength:accumulatedText.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'X'})}).catch(()=>{});
      // #endregion
    } catch (error) {
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:196',message:'Error caught',data:{error:error instanceof Error ? error.message : 'Unknown'},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'Y'})}).catch(()=>{});
      // #endregion
      console.error('Error sending message:', error)
      toast.error(error instanceof Error ? error.message : 'Failed to send message')
      // Remove the user message if there was an error
      setMessages(prev => prev.slice(0, -1))
    } finally {
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:206',message:'Setting isGenerating to false',data:{previousValue:true},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'Z'})}).catch(()=>{});
      // #endregion
      setIsGenerating(false)
    }
  }

  const handleAccept = () => {
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:143',message:'handleAccept called',data:{hasCurrentSuggestion:!!currentSuggestion,suggestionLength:currentSuggestion?.length,hasOnApplySuggestionWithDiff:!!onApplySuggestionWithDiff,hasOnAcceptSuggestion:!!onAcceptSuggestion},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'L'})}).catch(()=>{});
    // #endregion
    
    if (!currentSuggestion) return
    
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:150',message:'About to call callback',data:{suggestionPreview:currentSuggestion.substring(0,100)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'M'})}).catch(()=>{});
    // #endregion
    
    // Use the diff-based suggestion if available, otherwise use simple acceptance
    if (onApplySuggestionWithDiff) {
      onApplySuggestionWithDiff(currentSuggestion)
    } else {
      onAcceptSuggestion(currentSuggestion)
    }
    
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-tab.tsx:161',message:'Callback completed',data:{success:true},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'N'})}).catch(()=>{});
    // #endregion
    
    const assistantMessage: Message = { role: 'assistant', content: currentSuggestion }
    setMessages(prev => [...prev, assistantMessage])
    setCurrentSuggestion(null)
    toast.success(t('suggestionAccepted'))
  }

  const handleReject = () => {
    setCurrentSuggestion(null)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  return (
    <div className="flex flex-col h-full">
      {/* Chat Messages */}
      <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
        {messages.length === 0 && !currentSuggestion && (
          <div className="flex items-center justify-center h-full">
            <div className="text-center px-6 max-w-sm">
              <p className="text-gray-700 text-base font-medium mb-2">
                {t('welcome')}
              </p>
              <p className="text-gray-400 text-sm">
                {t('description')}
              </p>
            </div>
          </div>
        )}

        {messages.map((message, index) => (
          <div
            key={index}
            className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            <div
              className={`max-w-[85%] rounded-lg px-4 py-3 ${
                message.role === 'user'
                  ? 'bg-palette-orange text-white'
                  : 'bg-gray-100 text-gray-900 border border-gray-200'
              }`}
            >
              <p className="text-sm whitespace-pre-wrap">{message.content}</p>
            </div>
          </div>
        ))}

        {/* Current streaming suggestion */}
        {currentSuggestion && (
          <div className="flex justify-start">
            <div className="max-w-[85%] rounded-lg px-4 py-3 bg-purple-50 text-gray-900 border border-purple-200">
              <p className="text-sm whitespace-pre-wrap">{currentSuggestion}</p>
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

        {isGenerating && !currentSuggestion && (
          <div className="flex justify-start">
            <div className="max-w-[85%] rounded-lg px-4 py-3 bg-gray-100 border border-gray-200">
              <div className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin text-gray-500" />
                <p className="text-sm text-gray-500">{t('thinking')}</p>
              </div>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input Area */}
      <div className="border-t border-gray-200 p-4 bg-gray-50">
        <div className="flex gap-2">
          <Textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t('placeholder')}
            disabled={isGenerating}
            className="min-h-[80px] max-h-[120px] resize-none bg-white border-gray-300 focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20"
          />
          <Button
            onClick={handleSend}
            disabled={!input.trim() || isGenerating}
            className="bg-palette-orange hover:bg-palette-orange/90 text-white self-end"
            size="icon"
          >
            {isGenerating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
          </Button>
        </div>
      </div>
    </div>
  )
}

