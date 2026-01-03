"use client"

import * as React from "react"
import { useTranslations } from 'next-intl'
import { ArrowUp, Image as ImageIcon, Type } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { MentionInput, type MentionItem } from "@/components/ui/mention-input"

export interface ChatbotInputProps
  extends Omit<React.ComponentProps<"div">, "value" | "onChange"> {
  value?: string
  onChange?: (value: string) => void
  onSend?: (prompt: string, mode: 'text' | 'image', mentionedPages?: string[]) => void
  onAutoClick?: () => void
  mode?: 'text' | 'image'
  onModeChange?: (mode: 'text' | 'image') => void
  isGenerating?: boolean
  disabled?: boolean
  mentionItems?: MentionItem[]
  mentionLoading?: boolean
  placeholder?: string
}

interface MentionChip {
  id: string
  label: string
  value: string
}

const ChatbotInput = React.forwardRef<HTMLDivElement, ChatbotInputProps>(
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
      mentionItems = [],
      mentionLoading = false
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
    const [currentPromptIndex, setCurrentPromptIndex] = React.useState(0)
    const [isAnimating, setIsAnimating] = React.useState(false)
    const [mentionChips, setMentionChips] = React.useState<MentionChip[]>([])
    const [textContent, setTextContent] = React.useState(value)
    const contentEditableRef = React.useRef<HTMLDivElement | null>(null)
    const elementRef = React.useRef<HTMLDivElement | null>(null) // Store actual element for reliable access

    // Sync textContent state with value prop
    React.useEffect(() => {
      setTextContent(value || "")
    }, [value])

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

    // Handle keyboard events
    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault()
        const text = textContent.trim() // Use state instead of DOM
        const pageUrls = mentionChips.map(c => c.value)        
        if (text && !isGenerating && !disabled) {
          onSend?.(text, mode, pageUrls)
          // Clear content
          if (elementRef.current) {
            elementRef.current.innerHTML = ""
          }
          setMentionChips([])
          setTextContent("")
          onChange?.("")
        }
      }
    }

    const handleSend = () => {
      const text = textContent.trim() // Use state instead of DOM
      const pageUrls = mentionChips.map(c => c.value)
      if (text && !isGenerating && !disabled) {
        onSend?.(text, mode, pageUrls)
        // Clear content
        if (elementRef.current) {
          elementRef.current.innerHTML = ""
        }
        setMentionChips([])
        setTextContent("")
        onChange?.("")
      }
    }

    // Handle mention selection - insert chip inline
    const handleMentionSelect = React.useCallback((item: MentionItem, triggerPos: number, cursorPos?: number) => {      
      const chip: MentionChip = {
        id: item.id,
        label: item.label,
        value: item.value,
      }
      
      // Add to chips array (avoid duplicates)
      setMentionChips(prev => {
        if (prev.some(c => c.value === item.value)) {
          return prev;
        }
        const newChips = [...prev, chip];
        return newChips;
      })

      // Insert chip into contentEditable at the trigger position      
      if (contentEditableRef.current) {
        const chipElement = document.createElement('span')
        chipElement.contentEditable = 'false'
        chipElement.className = 'inline-flex items-center gap-1 px-2 py-0.5 mx-0.5 bg-palette-orange/10 text-palette-orange rounded-md text-sm border border-palette-orange/20'
        chipElement.setAttribute('data-mention-id', item.id)
        chipElement.setAttribute('data-mention-value', item.value)
        
        const labelSpan = document.createElement('span')
        labelSpan.textContent = item.label || item.value
        chipElement.appendChild(labelSpan)

        const removeButton = document.createElement('button')
        removeButton.type = 'button'
        removeButton.className = 'hover:bg-palette-orange/20 rounded-sm p-0.5 ml-1'
        removeButton.innerHTML = '×'
        removeButton.onclick = (e) => {
          e.preventDefault()
          e.stopPropagation()
          chipElement.remove()
          setMentionChips(prev => prev.filter(c => c.id !== item.id))
        }
        chipElement.appendChild(removeButton)

        // Get current text content and insert chip
        const fullText = contentEditableRef.current.textContent || ""
        
        // triggerPos is where @ starts, so @ should be at that position
        // We need to find @ at or near triggerPos and replace it + any search text after it
        const textFromTrigger = fullText.substring(triggerPos)
        const atIndex = textFromTrigger.indexOf('@')
        const actualAtPosition = atIndex !== -1 ? triggerPos + atIndex : triggerPos        
        if (actualAtPosition !== -1 && fullText[actualAtPosition] === '@') {
          // Use current selection to delete from @ to cursor, then insert chip
          const selection = window.getSelection()
          if (!selection) return
          
          const range = document.createRange()
          
          // Helper to find node and offset for a given text position
          const findNodeAtPosition = (pos: number): { node: Node; offset: number } | null => {
            const walker = document.createTreeWalker(
              contentEditableRef.current!,
              NodeFilter.SHOW_TEXT,
              null
            )
            
            let currentPos = 0
            while (walker.nextNode()) {
              const node = walker.currentNode
              const nodeLength = node.textContent?.length || 0
              
              if (currentPos + nodeLength >= pos) {
                return { node, offset: pos - currentPos }
              }
              
              currentPos += nodeLength
            }
            return null
          }
          
          const startNode = findNodeAtPosition(actualAtPosition)
          const endPos = cursorPos !== undefined ? cursorPos : fullText.length
          const endNode = findNodeAtPosition(endPos)          
          if (startNode && endNode) {
            // Set range to select from @ to cursor
            range.setStart(startNode.node, startNode.offset)
            range.setEnd(endNode.node, endNode.offset)
            range.deleteContents()
            
            // Insert chip and a space
            range.insertNode(chipElement)
            range.collapse(false)
            
            const spaceNode = document.createTextNode(' ')
            range.insertNode(spaceNode)
            range.setStartAfter(spaceNode)
            range.collapse(true)
            
            selection.removeAllRanges()
            selection.addRange(range)
          }
        }

        // Trigger change
        setTextContent(contentEditableRef.current.textContent || "")
        onChange?.(contentEditableRef.current.textContent || "")
      }
    }, [onChange])

    const hasContent = (textContent.trim().length > 0) || (mentionChips.length > 0)

    return (
      <>
        <style dangerouslySetInnerHTML={{
          __html: `
            .chatbot-input-contenteditable:empty:before {
              content: attr(data-placeholder);
              color: rgb(156 163 175);
              pointer-events: none;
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

          {/* Middle: ContentEditable field with inline mention chips */}
          <div className="flex-1">
            <MentionInput
              items={mentionItems}
              isLoading={mentionLoading}
              onMentionSelect={handleMentionSelect}
              triggerChar="@"
            >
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
                onKeyDown={handleKeyDown}
                onInput={(e) => {
                  const target = e.target as HTMLDivElement
                  const text = target.textContent || ""
                  setTextContent(text)
                  onChange?.(text)
                }}
                data-placeholder={displayPlaceholder}
                className={cn(
                  "chatbot-input-contenteditable min-h-[60px] max-h-[150px] overflow-y-auto border-0 bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0 text-sm py-2",
                  isAnimating ? "chatbot-input-placeholder-animating" : "chatbot-input-placeholder-normal",
                  disabled || isGenerating ? "opacity-50 cursor-not-allowed" : ""
                )}
                role="textbox"
                aria-multiline="true"
                aria-label="Chat input"
              />
            </MentionInput>
          </div>

          {/* Right side: Send button */}
          <div className="flex items-center pt-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn(
                "h-9 w-9 rounded-full transition-all duration-200",
                hasContent && !isGenerating && !disabled
                  ? "bg-palette-orange hover:bg-palette-orange/90 text-white shadow-md hover:shadow-lg"
                  : "bg-gray-300 text-gray-500 cursor-not-allowed"
              )}
              onClick={handleSend}
              disabled={!hasContent || isGenerating || disabled}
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


