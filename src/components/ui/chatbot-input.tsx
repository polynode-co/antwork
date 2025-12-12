"use client"

import * as React from "react"
import { ArrowUp, Plus, Image as ImageIcon, Type } from "lucide-react"
import { cn } from "@/lib/utils"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"

export interface ChatbotInputProps
  extends Omit<React.ComponentProps<"input">, "value" | "onChange"> {
  value?: string
  onChange?: (value: string) => void
  usagePercentage?: number
  usageLabel?: string
  onSend?: (prompt: string, mode: 'text' | 'image') => void
  onAutoClick?: () => void
  mode?: 'text' | 'image'
  onModeChange?: (mode: 'text' | 'image') => void
  isGenerating?: boolean
  disabled?: boolean
}

const SAMPLE_PROMPTS = [
  "Make this more engaging and professional...",
  "Rewrite with a friendly, casual tone...",
  "Create a more concise version...",
  "Add more details and context...",
  "Make this more persuasive and action-oriented...",
  "Transform this into a question format...",
  "Add a call-to-action at the end...",
  "Make it more conversational and relatable...",
  "Create a version with emojis...",
  "Rewrite for a younger audience...",
  "Make it more formal and corporate...",
  "Add storytelling elements...",
]

const ChatbotInput = React.forwardRef<HTMLInputElement, ChatbotInputProps>(
  (
    {
      className,
      value = "",
      onChange,
      usagePercentage = 52,
      usageLabel = "used",
      onSend,
      onAutoClick,
      mode = 'text',
      onModeChange,
      isGenerating = false,
      disabled = false,
      placeholder,
      ...props
    },
    ref
  ) => {
    const [inputValue, setInputValue] = React.useState(value)
    const [currentPromptIndex, setCurrentPromptIndex] = React.useState(0)
    const [isAnimating, setIsAnimating] = React.useState(false)

    React.useEffect(() => {
      setInputValue(value)
    }, [value])

    // Cycle through sample prompts when input is empty
    React.useEffect(() => {
      if (inputValue.trim() || disabled || isGenerating) {
        return
      }

      const interval = setInterval(() => {
        setIsAnimating(true)
        setTimeout(() => {
          setCurrentPromptIndex((prev) => (prev + 1) % SAMPLE_PROMPTS.length)
          setTimeout(() => {
            setIsAnimating(false)
          }, 50)
        }, 200) // Animation out duration
      }, 3000) // Change prompt every 3 seconds

      return () => clearInterval(interval)
    }, [inputValue, disabled, isGenerating])

    const displayPlaceholder = placeholder || SAMPLE_PROMPTS[currentPromptIndex]

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault()
        if (inputValue.trim() && !isGenerating && !disabled) {
          onSend?.(inputValue.trim(), mode)
          setInputValue("")
          onChange?.("")
        }
      }
    }

    const handleSend = () => {
      if (inputValue.trim() && !isGenerating && !disabled) {
        onSend?.(inputValue.trim(), mode)
        setInputValue("")
        onChange?.("")
      }
    }

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const newValue = e.target.value
      setInputValue(newValue)
      onChange?.(newValue)
    }

    return (
      <>
        <style dangerouslySetInnerHTML={{
          __html: `
            .chatbot-input-placeholder-animating::placeholder {
              opacity: 0 !important;
              transform: translateY(10px) !important;
              transition: opacity 0.3s ease-in-out, transform 0.3s ease-in-out !important;
            }
            .chatbot-input-placeholder-normal::placeholder {
              opacity: 1 !important;
              transform: translateY(0) !important;
              transition: opacity 0.3s ease-in-out, transform 0.3s ease-in-out !important;
            }
          `
        }} />
        <div
          className={cn(
            "flex items-center gap-2 rounded-lg border border-gray-300 p-2",
            isGenerating ? "bg-gray-200" : "bg-gray-100",
            className
          )}
        >
          {/* Left side: Mode selector (Text/Image) */}
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={cn(
              "h-8 w-8 rounded-full",
              mode === 'text' ? "bg-purple-100 text-purple-700" : "text-gray-600"
            )}
            onClick={() => onModeChange?.('text')}
            disabled={disabled || isGenerating}
            title="Text mode"
          >
            <Type className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={cn(
              "h-8 w-8 rounded-full",
              mode === 'image' ? "bg-purple-100 text-purple-700" : "text-gray-600"
            )}
            onClick={() => onModeChange?.('image')}
            disabled={disabled || isGenerating}
            title="Image mode"
          >
            <ImageIcon className="h-4 w-4" />
          </Button>
        </div>

          {/* Middle: Input field */}
          <div className="flex-1 relative">
            <Input
              ref={ref}
              value={inputValue}
              onChange={handleChange}
              placeholder={displayPlaceholder}
              className={cn(
                "flex-1 border-0 bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0 placeholder:text-gray-400 shadow-none",
                isAnimating ? "chatbot-input-placeholder-animating" : "chatbot-input-placeholder-normal"
              )}
              onKeyDown={handleKeyDown}
              disabled={disabled || isGenerating}
              {...props}
            />
          </div>

          {/* Right side: Usage percentage and send button */}
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">
              {usagePercentage}% {usageLabel}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 rounded-full bg-gray-200 hover:bg-gray-300 disabled:opacity-50"
              onClick={handleSend}
              disabled={!inputValue.trim() || isGenerating || disabled}
            >
              <ArrowUp className="h-4 w-4 text-gray-700" />
            </Button>
          </div>
        </div>
      </>
    )
  }
)

ChatbotInput.displayName = "ChatbotInput"

export { ChatbotInput }

