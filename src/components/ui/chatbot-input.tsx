"use client"

import * as React from "react"
import { useTranslations } from 'next-intl'
import { Image as ImageIcon, Search, Database } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { MentionInput, type MentionItem } from "@/components/ui/mention-input"

export type ToolType = 'brand-search' | 'web-search' | 'image-generation' | null

export interface ChatbotInputProps
  extends Omit<React.ComponentProps<"div">, "value" | "onChange"> {
  value?: string
  onChange?: (value: string) => void
  onSend?: (prompt: string, mentionedPages?: string[], selectedTool?: ToolType) => void
  onAutoClick?: () => void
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
      isGenerating = false,
      disabled = false,
      placeholder,
      mentionItems = [],
      mentionLoading = false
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
    const [mentionChips, setMentionChips] = React.useState<MentionChip[]>([])
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const [textContent, setTextContent] = React.useState(value)
    const [selectedTool, setSelectedTool] = React.useState<ToolType>(null)
    const [isCleared, setIsCleared] = React.useState(false) // Track if we manually cleared
    const contentEditableRef = React.useRef<HTMLDivElement | null>(null)
    const elementRef = React.useRef<HTMLDivElement | null>(null) // Store actual element for reliable access

    // Helper function to completely clear the input
    const clearInput = React.useCallback(() => {
      // #region agent log
      fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'chatbot-input.tsx:clearInput:entry',message:'clearInput called',data:{hasContentEditableRef:!!contentEditableRef.current,hasElementRef:!!elementRef.current},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B'})}).catch(()=>{});
      // #endregion
      
      const element = contentEditableRef.current || elementRef.current
      if (element) {
        // Remove all child nodes
        while (element.firstChild) {
          element.removeChild(element.firstChild)
        }
        element.innerHTML = ""
        element.textContent = ""
        
        // #region agent log
        fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'chatbot-input.tsx:clearInput:after-clear',message:'DOM cleared',data:{innerHTML:element.innerHTML,textContent:element.textContent,childCount:element.childNodes.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B'})}).catch(()=>{});
        // #endregion
      } else {
        // #region agent log
        fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'chatbot-input.tsx:clearInput:no-element',message:'No element found to clear',data:{},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B'})}).catch(()=>{});
        // #endregion
      }
      setMentionChips([])
      setTextContent("")
      setIsCleared(true)
      
      // #region agent log
      fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'chatbot-input.tsx:clearInput:exit',message:'clearInput complete, state updated',data:{isCleared:true},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B'})}).catch(()=>{});
      // #endregion
    }, [])

    // Sync textContent state with value prop and update DOM
    React.useEffect(() => {
      const newValue = value || ""
      
      // #region agent log
      fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'chatbot-input.tsx:useEffect:entry',message:'useEffect triggered',data:{newValue:newValue,valueProp:value,isCleared:isCleared,currentTextContent:contentEditableRef.current?.textContent||''},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'C'})}).catch(()=>{});
      // #endregion
      
      // If we manually cleared and value is still empty, keep it cleared
      if (isCleared && !newValue) {
        // #region agent log
        fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'chatbot-input.tsx:useEffect:early-return',message:'Early return - isCleared and empty value',data:{isCleared:isCleared,newValue:newValue},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'D'})}).catch(()=>{});
        // #endregion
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
            // #region agent log
            fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'chatbot-input.tsx:useEffect:clearing-dom',message:'useEffect clearing DOM because value is empty',data:{currentText:currentText,innerHTML:contentEditableRef.current.innerHTML},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'C'})}).catch(()=>{});
            // #endregion
            clearInput()
          }
        } else if (currentText !== newValue) {
          // Update with new value
          // #region agent log
          fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'chatbot-input.tsx:useEffect:updating-dom',message:'useEffect updating DOM with new value',data:{currentText:currentText,newValue:newValue},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'C'})}).catch(()=>{});
          // #endregion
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

    // Handle keyboard events
    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault()
        
        // #region agent log
        fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'chatbot-input.tsx:handleKeyDown:enter',message:'Enter key pressed',data:{},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A',runId:'post-fix'})}).catch(()=>{});
        // #endregion
        
        // Use currentTarget from the event - guaranteed to be the element that fired the event
        const element = e.currentTarget
        const text = element.textContent?.trim() || ""
        const pageUrls = mentionChips.map(c => c.value)
        
        // #region agent log
        fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'chatbot-input.tsx:handleKeyDown:before-send',message:'Extracted text before send',data:{text:text,textLength:text.length,hasElement:!!element,isGenerating:isGenerating,disabled:disabled,willSend:!!(text&&!isGenerating&&!disabled)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A',runId:'post-fix'})}).catch(()=>{});
        // #endregion
        
        if (text && !isGenerating && !disabled) {
          // Clear the element directly using currentTarget
          while (element.firstChild) {
            element.removeChild(element.firstChild)
          }
          element.innerHTML = ""
          element.textContent = ""
          
          // #region agent log
          fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'chatbot-input.tsx:handleKeyDown:after-clear',message:'After clearing element',data:{innerHTML:element.innerHTML,textContent:element.textContent,childCount:element.childNodes.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B',runId:'post-fix'})}).catch(()=>{});
          // #endregion
          
          // Clear state
          setMentionChips([])
          setTextContent("")
          setIsCleared(true)
          
          // Notify parent that input is empty
          onChange?.("")
          
          // #region agent log
          fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'chatbot-input.tsx:handleKeyDown:after-onChange',message:'After onChange called with empty string',data:{},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'E',runId:'post-fix'})}).catch(()=>{});
          // #endregion
          
          // #region agent log
          fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'chatbot-input.tsx:handleKeyDown:calling-onSend',message:'About to call onSend callback',data:{textLength:text.length,textPreview:text.substring(0,50),pageUrlsCount:pageUrls.length,selectedTool,stackTrace:new Error().stack?.split('\n').slice(1,6).join('|')},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H8'})}).catch(()=>{});
          // #endregion
          
          // Send the message
          onSend?.(text, pageUrls, selectedTool)
          
          // #region agent log
          fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'chatbot-input.tsx:handleKeyDown:after-onSend',message:'After onSend callback completed',data:{},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H8'})}).catch(()=>{});
          // #endregion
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
      if (selectedTool === tool) {
        setSelectedTool(null) // Disable if already selected
      } else {
        setSelectedTool(tool) // Enable if not selected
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
              ? "bg-gray-200 dark:bg-[#2a2a2a] border-gray-300 dark:border-palette-cream/10" 
              : "bg-gray-100 dark:bg-[#2a2a2a] border-gray-300 dark:border-palette-cream/10 hover:border-palette-orange/40 dark:hover:border-palette-orange/40 hover:shadow-md",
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
            <MentionInput
              items={mentionItems}
              isLoading={mentionLoading}
              onMentionSelect={handleMentionSelect}
              triggerChar="@"
            >
              <div
                ref={(node) => {
                  // #region agent log
                  fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'chatbot-input.tsx:ref-callback',message:'Ref callback called',data:{hasNode:!!node,nodeType:node?.nodeName,willSet:!!node},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B',runId:'investigation'})}).catch(()=>{});
                  // #endregion
                  
                  if (node) {
                    elementRef.current = node // Store in reliable ref
                    contentEditableRef.current = node
                    
                    // #region agent log
                    fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'chatbot-input.tsx:ref-set',message:'Refs set to node',data:{elementRefSet:!!elementRef.current,contentEditableRefSet:!!contentEditableRef.current},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B',runId:'investigation'})}).catch(()=>{});
                    // #endregion
                  } else {
                    elementRef.current = null
                    contentEditableRef.current = null
                    
                    // #region agent log
                    fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'chatbot-input.tsx:ref-cleared',message:'Refs cleared to null',data:{},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B',runId:'investigation'})}).catch(()=>{});
                    // #endregion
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
            </MentionInput>
          </div>

          {/* Bottom bar with tools (icon only) */}
          <div className="absolute bottom-3 left-3 flex items-center gap-2">
            {/* Brand Search */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn(
                "h-8 w-8 rounded-md transition-all duration-200",
                selectedTool === 'brand-search'
                  ? "bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 ring-2 ring-blue-300 dark:ring-blue-700"
                  : "text-gray-500 dark:text-palette-cream/70 hover:bg-blue-50 dark:hover:bg-blue-900/20 hover:text-blue-700 dark:hover:text-blue-400"
              )}
              onClick={() => toggleTool('brand-search')}
              disabled={disabled || isGenerating}
              title="Brand Search"
            >
              <Database className="h-4 w-4" />
            </Button>

            {/* Web Search */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn(
                "h-8 w-8 rounded-md transition-all duration-200",
                selectedTool === 'web-search'
                  ? "bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 ring-2 ring-green-300 dark:ring-green-700"
                  : "text-gray-500 dark:text-palette-cream/70 hover:bg-green-50 dark:hover:bg-green-900/20 hover:text-green-700 dark:hover:text-green-400"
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
                  : "text-gray-500 dark:text-palette-cream/70 hover:bg-purple-50 dark:hover:bg-purple-900/20 hover:text-purple-700 dark:hover:text-purple-400"
              )}
              onClick={() => toggleTool('image-generation')}
              disabled={disabled || isGenerating}
              title="Create Images"
            >
              <ImageIcon className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </>
    )
  }
)

ChatbotInput.displayName = "ChatbotInput"

export { ChatbotInput }


