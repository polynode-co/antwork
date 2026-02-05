"use client"

import * as React from "react"
import { useTranslations } from 'next-intl'
import { Image as ImageIcon, Search, Database, ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

export type ToolType = 'brand-search' | 'web-search' | 'image-generation' | null

// Model types for text and image generation
export type TextModelType = 'gemini-2.5-flash' | 'gemini-3-flash-preview'
export type ImageModelType = 'gemini-2.5-flash-image' | 'gemini-3-pro-image-preview'

export const TEXT_MODELS: { id: TextModelType; label: string }[] = [
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
  { id: 'gemini-3-flash-preview', label: 'Gemini 3 Flash' },
]

export const IMAGE_MODELS: { id: ImageModelType; label: string }[] = [
  { id: 'gemini-2.5-flash-image', label: 'Gemini 2.5 Flash Image' },
  { id: 'gemini-3-pro-image-preview', label: 'Gemini 3 Pro Image' },
]

export interface ChatbotInputProps
  extends Omit<React.ComponentProps<"div">, "value" | "onChange"> {
  value?: string
  onChange?: (value: string) => void
  onSend?: (prompt: string, mentionedPages?: string[], selectedTool?: ToolType, textModel?: TextModelType, imageModel?: ImageModelType) => void
  onAutoClick?: () => void
  isGenerating?: boolean
  disabled?: boolean
  placeholder?: string
  isBrandSearchEnabled?: boolean // Whether brand search (datastore) is active for this workspace
}


const ChatbotInput = React.forwardRef<HTMLDivElement, ChatbotInputProps>(
  (
    {
      className,
      value = "",
      onChange,
      onSend,
      isGenerating = false,
      disabled = false,
      placeholder,
      isBrandSearchEnabled = true // Default to true for backward compatibility
    },
    ref
  ) => {
    const t = useTranslations('compose.editor.refinementPrompts')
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
    const [currentPromptIndex, setCurrentPromptIndex] = React.useState(0)
    const [isAnimating, setIsAnimating] = React.useState(false)
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const [textContent, setTextContent] = React.useState(value)
    const [selectedTool, setSelectedTool] = React.useState<ToolType>(null)
    const [selectedTextModel, setSelectedTextModel] = React.useState<TextModelType>('gemini-2.5-flash')
    const [selectedImageModel, setSelectedImageModel] = React.useState<ImageModelType>('gemini-2.5-flash-image')
    const [isCleared, setIsCleared] = React.useState(false) // Track if we manually cleared
    const contentEditableRef = React.useRef<HTMLDivElement | null>(null)
    const elementRef = React.useRef<HTMLDivElement | null>(null) // Store actual element for reliable access

    // Helper function to completely clear the input
    const clearInput = React.useCallback(() => {
      
      const element = contentEditableRef.current || elementRef.current
      if (element) {
        // Remove all child nodes
        while (element.firstChild) {
          element.removeChild(element.firstChild)
        }
        element.innerHTML = ""
        element.textContent = ""
        
      } else {
      }
      setTextContent("")
      setIsCleared(true)
      
    }, [])

    // Sync textContent state with value prop and update DOM
    React.useEffect(() => {
      const newValue = value || ""
      
      
      // If we manually cleared and value is still empty, keep it cleared
      if (isCleared && !newValue) {
        return
      }
      
      // If we get a new non-empty value, reset the cleared flag
      if (newValue) {
        setIsCleared(false)
      }
      
      setTextContent(newValue)
      
      // Update the contentEditable element to keep it in sync
      if (contentEditableRef.current) {
        const currentText = contentEditableRef.current.textContent || ""
        
        // If value is empty, make sure DOM is cleared
        if (!newValue) {
          if (currentText || contentEditableRef.current.innerHTML.trim()) {
            clearInput()
          }
        } else if (currentText !== newValue) {
          // Update with new value
          contentEditableRef.current.innerHTML = ""
          contentEditableRef.current.textContent = newValue
        }
      }
    }, [value, clearInput, isCleared])

    // Cycle through sample prompts when input is empty
    React.useEffect(() => {
      const hasContent = contentEditableRef.current?.textContent?.trim()
      if (hasContent || disabled || isGenerating) {
        return
      }

      const interval = setInterval(() => {
        setIsAnimating(true)
        setTimeout(() => {
          setCurrentPromptIndex((prev) => (prev + 1) % samplePrompts.length)
          setTimeout(() => {
            setIsAnimating(false)
          }, 50)
        }, 200)
      }, 3000)

      return () => clearInterval(interval)
    }, [disabled, isGenerating, samplePrompts.length])

    const displayPlaceholder = placeholder || samplePrompts[currentPromptIndex]

    // Handle paste events to strip formatting
    const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
      e.preventDefault()
      
      // Get plain text from clipboard
      const pastedText = e.clipboardData.getData('text/plain')
      
      if (!pastedText) return
      
      const element = e.currentTarget
      const selection = window.getSelection()
      
      if (!selection || selection.rangeCount === 0) {
        // If no selection, append at the end
        element.textContent = (element.textContent || '') + pastedText
      } else {
        // Replace selected text with plain text
        const range = selection.getRangeAt(0)
        range.deleteContents()
        const textNode = document.createTextNode(pastedText)
        range.insertNode(textNode)
        
        // Move cursor to end of inserted text
        range.setStartAfter(textNode)
        range.collapse(true)
        selection.removeAllRanges()
        selection.addRange(range)
      }
      
      // Trigger input event to update state
      const text = element.textContent || ""
      setTextContent(text)
      onChange?.(text)
    }

    // Handle keyboard events
    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault()
        
        
        // Use currentTarget from the event - guaranteed to be the element that fired the event
        const element = e.currentTarget
        const text = element.textContent?.trim() || ""
        
        if (text && !isGenerating && !disabled) {
          // Clear the element directly using currentTarget
          while (element.firstChild) {
            element.removeChild(element.firstChild)
          }
          element.innerHTML = ""
          element.textContent = ""
          
          // Clear state
          setTextContent("")
          setIsCleared(true)
          
          // Notify parent that input is empty
          onChange?.("")

          // Send the message with selected models
          onSend?.(text, undefined, selectedTool, selectedTextModel, selectedImageModel)
          
        }
      }
    }
    
    const getToolConfig = (tool: ToolType) => {
      switch (tool) {
        case 'brand-search':
          return { label: 'Brand Search', icon: Database, color: 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30 border-blue-200 dark:border-blue-700' }
        case 'web-search':
          return { label: 'Web Search', icon: Search, color: 'text-green-600 dark:text-green-400 bg-green-50 dark:bg-green-900/30 border-green-200 dark:border-green-700' }
        case 'image-generation':
          return { label: 'Create Images', icon: ImageIcon, color: 'text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-900/30 border-purple-200 dark:border-purple-700' }
        default:
          return null
      }
    }
    
    const toolConfig = selectedTool ? getToolConfig(selectedTool) : null
    
    const toggleTool = (tool: 'brand-search' | 'web-search' | 'image-generation') => {
      // Prevent toggling brand-search if it's disabled
      if (tool === 'brand-search' && !isBrandSearchEnabled) {
        return
      }
      if (selectedTool === tool) {
        setSelectedTool(null) // Disable if already selected
      } else {
        setSelectedTool(tool) // Enable if not selected
      }
    }


    return (
      <>
        <style dangerouslySetInnerHTML={{
          __html: `
            .chatbot-input-contenteditable:empty:before {
              content: attr(data-placeholder);
              color: rgb(156 163 175);
              pointer-events: none;
            }
            .dark .chatbot-input-contenteditable:empty:before {
              color: rgba(250, 243, 225, 0.5);
            }
            .chatbot-input-placeholder-animating:empty:before {
              opacity: 0 !important;
              transform: translateY(10px) !important;
              transition: opacity 0.3s ease-in-out, transform 0.3s ease-in-out !important;
            }
            .chatbot-input-placeholder-normal:empty:before {
              opacity: 1 !important;
              transform: translateY(0) !important;
              transition: opacity 0.3s ease-in-out, transform 0.3s ease-in-out !important;
            }
            .chatbot-input-contenteditable:focus {
              outline: none;
            }
          `
        }} />
        <div
          className={cn(
            "relative rounded-xl border p-3 pb-12 shadow-sm transition-all duration-200",
            isGenerating 
              ? "bg-gray-200 dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10" 
              : "bg-gray-100 dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 hover:border-palette-orange/40 dark:hover:border-palette-orange/40 hover:shadow-md",
            className
          )}
        >
          {/* Main content area */}
          <div className="w-full">
            {/* Tool Chip - only show if a tool is selected (not null) */}
            {selectedTool && toolConfig && (
              <div className="mb-2">
                <span className={cn(
                  "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border",
                  toolConfig.color
                )}>
                  <toolConfig.icon className="h-3.5 w-3.5" />
                  {toolConfig.label}
                </span>
              </div>
            )}
            
            {/* Input Field */}
            <div
              ref={(node) => {
                if (node) {
                  elementRef.current = node // Store in reliable ref
                  contentEditableRef.current = node
                } else {
                  elementRef.current = null
                  contentEditableRef.current = null
                }
                // Forward ref to parent component
                const refValue = ref as React.Ref<HTMLDivElement>
                if (typeof refValue === 'function') {
                  refValue(node)
                } else if (refValue && 'current' in refValue) {
                  (refValue as React.MutableRefObject<HTMLDivElement | null>).current = node
                }
              }}
              contentEditable={!disabled && !isGenerating}
              onPaste={handlePaste}
              onKeyDown={handleKeyDown}
              onInput={(e) => {
                const target = e.target as HTMLDivElement
                const text = target.textContent || ""
                // If user starts typing after clearing, reset the cleared flag
                if (isCleared && text) {
                  setIsCleared(false)
                }
                setTextContent(text)
                onChange?.(text)
              }}
              data-placeholder={displayPlaceholder}
              className={cn(
                "chatbot-input-contenteditable min-h-[60px] max-h-[150px] overflow-y-auto border-0 bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0 text-sm py-2 text-gray-900 dark:text-palette-cream scrollbar-thin",
                isAnimating ? "chatbot-input-placeholder-animating" : "chatbot-input-placeholder-normal",
                disabled || isGenerating ? "opacity-50 cursor-not-allowed" : ""
              )}
              role="textbox"
              aria-multiline="true"
              aria-label="Chat input"
            />
          </div>

          {/* Bottom bar with tools (icon only) */}
          <TooltipProvider>
            <div className="absolute bottom-3 left-3 flex items-center gap-2">
              {/* Brand Search */}
              {!isBrandSearchEnabled ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className={cn(
                          "h-8 w-8 rounded-md transition-all duration-200 opacity-50 cursor-not-allowed text-gray-400 dark:text-gray-600"
                        )}
                        disabled={true}
                      >
                        <Database className="h-4 w-4" />
                      </Button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="max-w-xs">
                    <p className="text-xs">Brand Search requires an active datastore. Configure your workspace datastore to enable this feature.</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={cn(
                    "h-8 w-8 rounded-md transition-all duration-200",
                    selectedTool === 'brand-search'
                      ? "bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 ring-2 ring-blue-300 dark:ring-blue-700"
                      : "text-gray-500 dark:text-palette-cream/70"
                  )}
                  onClick={() => toggleTool('brand-search')}
                  disabled={disabled || isGenerating}
                  title="Brand Search"
                >
                  <Database className="h-4 w-4" />
                </Button>
              )}

            {/* Web Search */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn(
                "h-8 w-8 rounded-md transition-all duration-200",
                selectedTool === 'web-search'
                  ? "bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 ring-2 ring-green-300 dark:ring-green-700"
                  : "text-gray-500 dark:text-palette-cream/70"
              )}
              onClick={() => toggleTool('web-search')}
              disabled={disabled || isGenerating}
              title="Web Search"
            >
              <Search className="h-4 w-4" />
            </Button>

            {/* Create Images */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn(
                "h-8 w-8 rounded-md transition-all duration-200",
                selectedTool === 'image-generation'
                  ? "bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-400 ring-2 ring-purple-300 dark:ring-purple-700"
                  : "text-gray-500 dark:text-palette-cream/70"
              )}
              onClick={() => toggleTool('image-generation')}
              disabled={disabled || isGenerating}
              title="Create Images"
            >
              <ImageIcon className="h-4 w-4" />
            </Button>

            {/* Model Selector */}
            <div className="ml-2 pl-2 border-l border-gray-300 dark:border-palette-cream/20">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 px-2 text-xs text-gray-500 dark:text-palette-cream/70 hover:text-gray-700 dark:hover:text-palette-cream"
                    disabled={disabled || isGenerating}
                  >
                    {selectedTool === 'image-generation'
                      ? IMAGE_MODELS.find(m => m.id === selectedImageModel)?.label
                      : TEXT_MODELS.find(m => m.id === selectedTextModel)?.label}
                    <ChevronDown className="h-3 w-3 ml-1" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="min-w-[160px]">
                  {selectedTool === 'image-generation' ? (
                    // Image models
                    IMAGE_MODELS.map((model) => (
                      <DropdownMenuItem
                        key={model.id}
                        onClick={() => setSelectedImageModel(model.id)}
                        className={cn(
                          "text-xs cursor-pointer",
                          selectedImageModel === model.id && "bg-gray-100 dark:bg-palette-dark-lighter"
                        )}
                      >
                        {model.label}
                        {selectedImageModel === model.id && (
                          <span className="ml-auto text-palette-orange">✓</span>
                        )}
                      </DropdownMenuItem>
                    ))
                  ) : (
                    // Text models
                    TEXT_MODELS.map((model) => (
                      <DropdownMenuItem
                        key={model.id}
                        onClick={() => setSelectedTextModel(model.id)}
                        className={cn(
                          "text-xs cursor-pointer",
                          selectedTextModel === model.id && "bg-gray-100 dark:bg-palette-dark-lighter"
                        )}
                      >
                        {model.label}
                        {selectedTextModel === model.id && (
                          <span className="ml-auto text-palette-orange">✓</span>
                        )}
                      </DropdownMenuItem>
                    ))
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            </div>
          </TooltipProvider>
        </div>
      </>
    )
  }
)

ChatbotInput.displayName = "ChatbotInput"

export { ChatbotInput }


