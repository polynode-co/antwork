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
}

export function AIChatTab({ 
  workspaceId, 
  currentPost, 
  onAcceptSuggestion
}: AIChatTabProps) {
  const t = useTranslations('compose.aiChat')
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [isGenerating, setIsGenerating] = useState(false)
  const [currentSuggestion, setCurrentSuggestion] = useState<string | null>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  useEffect(() => {
    scrollToBottom()
  }, [messages, currentSuggestion])

  const handleSend = async () => {
    if (!input.trim() || isGenerating) return

    const userMessage: Message = { role: 'user', content: input.trim() }
    setMessages(prev => [...prev, userMessage])
    setInput('')
    setIsGenerating(true)
    setCurrentSuggestion(null)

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

      if (!reader) {
        throw new Error('No reader available')
      }

      while (true) {
        const { done, value } = await reader.read()
        
        if (done) break

        const chunk = decoder.decode(value, { stream: true })
        
        const lines = chunk.split('\n\n')

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const dataStr = line.slice(6)
            const data = JSON.parse(dataStr)
            
            if (data.error) {
              throw new Error(data.error)
            }
            
            if (data.text) {
              accumulatedText += data.text
              setCurrentSuggestion(accumulatedText)
            }
            
            if (data.done) {
              // Final message - add to messages
              const assistantMessage: Message = { 
                role: 'assistant', 
                content: accumulatedText 
              }
              setMessages(prev => [...prev, assistantMessage])
              setCurrentSuggestion(null)
            }
          }
        }
      }
    } catch (error) {
      console.error('Error sending message:', error)
      toast.error(error instanceof Error ? error.message : 'Failed to send message')
      // Remove the user message if there was an error
      setMessages(prev => prev.slice(0, -1))
    } finally {
      setIsGenerating(false)
    }
  }

  const handleAccept = () => {
    if (!currentSuggestion) return
    onAcceptSuggestion(currentSuggestion)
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

