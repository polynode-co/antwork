"use client"

import * as React from "react"
import { File } from "lucide-react"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@/components/ui/command"

export interface MentionItem {
  id: string
  label: string
  value: string
  description?: string
}

export interface MentionInputProps {
  items: MentionItem[]
  isLoading?: boolean
  onMentionSelect: (item: MentionItem, triggerPos: number, cursorPos?: number) => void
  triggerChar?: string
  children: React.ReactNode
}

/**
 * MentionInput - A wrapper component that adds mention/autocomplete functionality
 * to any input element. When the trigger character is typed (default: "@"),
 * it shows a dropdown with filterable suggestions.
 * 
 * Usage:
 * <MentionInput items={pages} onMentionSelect={handleSelect}>
 *   <textarea />
 * </MentionInput>
 */
export function MentionInput({
  items,
  isLoading = false,
  onMentionSelect,
  triggerChar = "@",
  children,
}: MentionInputProps) {
  const [open, setOpen] = React.useState(false)
  const [search, setSearch] = React.useState("")
  const [position, setPosition] = React.useState<{ top: number; left: number } | null>(null)
  const [mentionStartPos, setMentionStartPos] = React.useState<number | null>(null)
  const inputRef = React.useRef<HTMLElement | null>(null)
  const popoverRef = React.useRef<HTMLDivElement>(null)
  const [refUpdateCount, setRefUpdateCount] = React.useState(0)

  // Get the input element from children
  React.useEffect(() => {
    if (React.isValidElement(children)) {
      const childElement = children as React.ReactElement<{ ref?: React.Ref<HTMLElement> }>
      if (childElement.props?.ref) {
        const ref = childElement.props.ref
        if (typeof ref === 'function') {
          // Function ref - can't access .current
        } else if (ref && 'current' in ref) {
          inputRef.current = ref.current
        }
      }
    }
  }, [children])

  const handleInputChange = React.useCallback((e: Event) => {
    const target = e.target as HTMLTextAreaElement | HTMLInputElement | HTMLDivElement
    
    // Handle both textarea/input and contentEditable
    const value = target instanceof HTMLDivElement 
      ? (target.textContent || "")
      : target.value
    
    const cursorPos = target instanceof HTMLDivElement
      ? getContentEditableCursorPosition(target)
      : (target.selectionStart || 0)

    // Find the last trigger character before cursor
    const textBeforeCursor = value.substring(0, cursorPos)
    const lastTriggerIndex = textBeforeCursor.lastIndexOf(triggerChar)

    if (lastTriggerIndex !== -1) {
      // Check if there's a space between the trigger and cursor (if so, close the mention menu)
      const textAfterTrigger = textBeforeCursor.substring(lastTriggerIndex + 1)
      if (textAfterTrigger.includes(' ') || textAfterTrigger.includes('\n')) {
        setOpen(false)
        setMentionStartPos(null)
        return
      }

      // Open mention dropdown and set search query
      setSearch(textAfterTrigger)
      setMentionStartPos(lastTriggerIndex)
      
      // Calculate position for the dropdown (render just above the caret)
      const coords = target instanceof HTMLDivElement
        ? getContentEditableCaretCoordinates(target)
        : getCaretCoordinates(target, lastTriggerIndex)
      
      // Position dropdown just above the caret (40px above for padding)
      setPosition({
        top: coords.top - 40,
        left: coords.left,
      })
      setOpen(true)
    } else {
      setOpen(false)
      setMentionStartPos(null)
    }
  }, [triggerChar])

  // Add event listener to the input
  React.useEffect(() => {
    const inputElement = inputRef.current as HTMLTextAreaElement | HTMLInputElement | HTMLDivElement
    if (!inputElement) return

    inputElement.addEventListener('input', handleInputChange)
    return () => {
      inputElement.removeEventListener('input', handleInputChange)
    }
  }, [handleInputChange, refUpdateCount])

  const handleSelect = React.useCallback((item: MentionItem) => {
    const inputElement = inputRef.current
    if (!inputElement || mentionStartPos === null) return

    // Get current cursor position for contentEditable
    const cursorPos = inputElement instanceof HTMLDivElement
      ? getContentEditableCursorPosition(inputElement)
      : (inputElement instanceof HTMLInputElement || inputElement instanceof HTMLTextAreaElement)
      ? (inputElement.selectionStart || 0)
      : 0
    // Close popover
    setOpen(false)
    setSearch("")

    // Call the callback with trigger position and cursor position (parent will handle insertion for contentEditable)
    onMentionSelect(item, mentionStartPos, cursorPos)

    // For regular inputs, handle the replacement here
    if (inputElement instanceof HTMLTextAreaElement || inputElement instanceof HTMLInputElement) {
      const value = inputElement.value
      const cursorPos = inputElement.selectionStart || 0

      // Replace the mention trigger and search text with the selected item
      const before = value.substring(0, mentionStartPos)
      const after = value.substring(cursorPos)
      const newValue = `${before}${triggerChar}${item.label} ${after}`

      inputElement.value = newValue
      
      // Move cursor after the mention
      const newCursorPos = mentionStartPos + triggerChar.length + item.label.length + 1
      inputElement.selectionStart = newCursorPos
      inputElement.selectionEnd = newCursorPos

      // Trigger change event to update parent state
      const event = new Event('input', { bubbles: true })
      inputElement.dispatchEvent(event)
    }

    setMentionStartPos(null)

    // Focus back to input
    inputElement.focus()
  }, [mentionStartPos, onMentionSelect, triggerChar])

  // Filter items based on search
  const filteredItems = React.useMemo(() => {
    if (!search) return items
    const lowerSearch = search.toLowerCase()
    return items.filter(
      item =>
        item.label.toLowerCase().includes(lowerSearch) ||
        item.value.toLowerCase().includes(lowerSearch) ||
        item.description?.toLowerCase().includes(lowerSearch)
    )
  }, [items, search])

  // Clone children and attach ref
  const childWithRef = React.useMemo(() => {
    if (!React.isValidElement(children)) return children

    type ChildProps = { ref?: React.Ref<HTMLElement> }
    const childElement = children as React.ReactElement<ChildProps>
    const originalRef = childElement.props?.ref

    return React.cloneElement(childElement, {
      ref: (node: HTMLElement) => {
        inputRef.current = node
        // Trigger effect to re-attach event listener when ref changes
        if (node) {
          setRefUpdateCount(prev => prev + 1)
        }
        // Call original ref if it exists
        if (typeof originalRef === 'function') {
          originalRef(node)
        } else if (originalRef && 'current' in originalRef) {
          (originalRef as React.MutableRefObject<HTMLElement | null>).current = node
        }
      },
    })
  }, [children])

  return (
    <>
      {childWithRef}
      {open && position && (
        <div
          ref={popoverRef}
          className="fixed z-50"
          style={{
            top: `${position.top}px`,
            left: `${position.left}px`,
            transform: 'translateY(-100%)', // Position above by translating up by its own height
          }}
        >
          <div className="w-[320px] max-w-[90vw] rounded-lg border bg-white dark:bg-[#2a2a2a] border-gray-200 dark:border-palette-cream/10 shadow-lg">
            <Command>
              <CommandList className="max-h-[240px] overflow-y-auto mention-dropdown-scrollbar">
                {isLoading && (
                  <div className="py-6 text-center text-sm text-gray-500">
                    Loading pages...
                  </div>
                )}
                {!isLoading && filteredItems.length === 0 && (
                  <CommandEmpty>No pages found</CommandEmpty>
                )}
                {!isLoading && filteredItems.length > 0 && (
                  <CommandGroup heading="Indexed Pages">
                    {filteredItems.map((item) => (
                      <CommandItem
                        key={item.id}
                        value={item.value}
                        onSelect={() => handleSelect(item)}
                        className="cursor-pointer"
                      >
                        <File className="mr-2 h-4 w-4 flex-shrink-0 text-gray-400" />
                        <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
                          <span className="text-sm font-medium truncate">
                            {item.label || item.value}
                          </span>
                          {item.description && item.description !== item.label && (
                            <span className="text-xs text-gray-500 truncate">
                              {item.description}
                            </span>
                          )}
                        </div>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}
              </CommandList>
            </Command>
          </div>
        </div>
      )}
    </>
  )
}

/**
 * Get caret coordinates in a textarea or input
 * Returns the position where the caret should appear relative to the viewport
 */
function getCaretCoordinates(
  element: HTMLTextAreaElement | HTMLInputElement,
  position: number
): { top: number; left: number; height: number } {
  const div = document.createElement('div')
  const style = getComputedStyle(element)
  const properties = [
    'boxSizing',
    'width',
    'height',
    'overflowX',
    'overflowY',
    'borderTopWidth',
    'borderRightWidth',
    'borderBottomWidth',
    'borderLeftWidth',
    'paddingTop',
    'paddingRight',
    'paddingBottom',
    'paddingLeft',
    'fontStyle',
    'fontVariant',
    'fontWeight',
    'fontStretch',
    'fontSize',
    'lineHeight',
    'fontFamily',
    'textAlign',
    'textTransform',
    'textIndent',
    'textDecoration',
    'letterSpacing',
    'wordSpacing',
  ]

  properties.forEach(prop => {
    // @ts-expect-error - prop is a valid CSS property key but TypeScript can't infer it
    div.style[prop] = style[prop]
  })

  div.style.position = 'absolute'
  div.style.visibility = 'hidden'
  div.style.whiteSpace = 'pre-wrap'
  div.style.wordWrap = 'break-word'

  const textBeforeCursor = element.value.substring(0, position)
  const textAfterCursor = element.value.substring(position)

  const span = document.createElement('span')
  span.textContent = textBeforeCursor
  div.appendChild(span)

  const marker = document.createElement('span')
  marker.textContent = textAfterCursor || '.'
  div.appendChild(marker)

  document.body.appendChild(div)

  const rect = element.getBoundingClientRect()
  const coordinates = {
    top: rect.top + span.offsetTop + parseInt(style.borderTopWidth) + window.scrollY,
    left: rect.left + span.offsetWidth + parseInt(style.borderLeftWidth) + window.scrollX,
    height: parseInt(style.lineHeight),
  }

  document.body.removeChild(div)

  return coordinates
}

/**
 * Get cursor position in contentEditable element
 */
function getContentEditableCursorPosition(element: HTMLDivElement): number {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0) return 0

  const range = selection.getRangeAt(0)
  const preCaretRange = range.cloneRange()
  preCaretRange.selectNodeContents(element)
  preCaretRange.setEnd(range.endContainer, range.endOffset)
  
  return preCaretRange.toString().length
}

/**
 * Get caret coordinates in contentEditable element
 */
function getContentEditableCaretCoordinates(
  element: HTMLDivElement
): { top: number; left: number; height: number } {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0) {
    const rect = element.getBoundingClientRect()
    return {
      top: rect.top + window.scrollY,
      left: rect.left + window.scrollX,
      height: 20,
    }
  }

  const range = selection.getRangeAt(0)
  const rect = range.getBoundingClientRect()
  
  return {
    top: rect.top + window.scrollY,
    left: rect.left + window.scrollX,
    height: rect.height || 20,
  }
}

