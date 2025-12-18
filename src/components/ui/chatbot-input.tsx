"use client"

import * as React from "react"
import { useTranslations } from 'next-intl'
import { ArrowUp, Image as ImageIcon, Type } from "lucide-react"
import { cn } from "@/lib/utils"
import { Textarea } from "@/components/ui/textarea"
import { Button } from "@/components/ui/button"

export interface ChatbotInputProps
  extends Omit<React.ComponentProps<"textarea">, "value" | "onChange"> {
  value?: string
  onChange?: (value: string) => void
  onSend?: (prompt: string, mode: 'text' | 'image') => void
  onAutoClick?: () => void
  mode?: 'text' | 'image'
  onModeChange?: (mode: 'text' | 'image') => void
  isGenerating?: boolean
  disabled?: boolean
}

const ChatbotInput = React.forwardRef<HTMLTextAreaElement, ChatbotInputProps>(
  (
    {
      className,
      value = "",
      onChange,
      onSend,
      mode = 'text',
      onModeChange,
      isGenerating = false,
      disabled = false,
      placeholder,
      ...props
    },
    ref
  ) => {
    const t = useTranslations('compose.editor.refinementPrompts')
    const tTooltips = useTranslations('compose.editor.tooltips')
    const samplePrompts = React.useMemo(() => [
      t('moreEngaging'),
      t('friendlyCasual'),
      t('concise'),
      t('addDetails'),
      t('persuasive'),
      t('questionFormat'),
      t('addCTA'),
      t('conversational'),
      t('withEmojis'),
      t('youngerAudience'),
      t('formalCorporate'),
      t('storytelling'),
    ], [t])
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
          setCurrentPromptIndex((prev) => (prev + 1) % samplePrompts.length)
          setTimeout(() => {
            setIsAnimating(false)
          }, 50)
        }, 200) // Animation out duration
      }, 3000) // Change prompt every 3 seconds

      return () => clearInterval(interval)
    }, [inputValue, disabled, isGenerating, samplePrompts.length])

    const displayPlaceholder = placeholder || samplePrompts[currentPromptIndex]

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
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

    const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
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
            "flex items-start gap-3 rounded-xl border p-3 shadow-sm transition-all duration-200",
            isGenerating ? "bg-gray-200 border-gray-300" : "bg-gray-100 border-gray-300 hover:border-palette-orange/40 hover:shadow-md",
            className
          )}
        >
          {/* Left side: Mode selector (Text/Image) */}
        <div className="flex flex-col items-center gap-1.5 pt-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={cn(
              "h-9 w-9 rounded-full transition-all duration-200",
              mode === 'text' 
                ? "bg-palette-orange/10 text-palette-orange hover:bg-palette-orange/20 ring-2 ring-palette-orange/20" 
                : "text-gray-500 hover:bg-gray-200 hover:text-gray-700"
            )}
            onClick={() => onModeChange?.('text')}
            disabled={disabled || isGenerating}
            title={tTooltips('textMode')}
          >
            <Type className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={cn(
              "h-9 w-9 rounded-full transition-all duration-200",
              mode === 'image' 
                ? "bg-palette-orange/10 text-palette-orange hover:bg-palette-orange/20 ring-2 ring-palette-orange/20" 
                : "text-gray-500 hover:bg-gray-200 hover:text-gray-700"
            )}
            onClick={() => onModeChange?.('image')}
            disabled={disabled || isGenerating}
            title={tTooltips('imageMode')}
          >
            <ImageIcon className="h-4 w-4" />
          </Button>
        </div>

          {/* Middle: Textarea field */}
          <div className="flex-1 relative">
            <Textarea
              ref={ref}
              value={inputValue}
              onChange={handleChange}
              placeholder={displayPlaceholder}
              className={cn(
                "min-h-[80px] max-h-[200px] border-0 bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0 placeholder:text-gray-400 shadow-none resize-none text-sm",
                isAnimating ? "chatbot-input-placeholder-animating" : "chatbot-input-placeholder-normal"
              )}
              onKeyDown={handleKeyDown}
              disabled={disabled || isGenerating}
              rows={3}
              {...props}
            />
          </div>

          {/* Right side: Send button */}
          <div className="flex items-center pt-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn(
                "h-9 w-9 rounded-full transition-all duration-200",
                inputValue.trim() && !isGenerating && !disabled
                  ? "bg-palette-orange hover:bg-palette-orange/90 text-white shadow-md hover:shadow-lg"
                  : "bg-gray-300 text-gray-500 cursor-not-allowed"
              )}
              onClick={handleSend}
              disabled={!inputValue.trim() || isGenerating || disabled}
            >
              <ArrowUp className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </>
    )
  }
)

ChatbotInput.displayName = "ChatbotInput"

export { ChatbotInput }

