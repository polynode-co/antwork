'use client'

import * as React from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { cn } from './utils'

interface TextareaWithAnimatedPlaceholderProps
  extends Omit<React.ComponentProps<'textarea'>, 'placeholder'> {
  placeholders: string[]
  intervalMs?: number
}

const TextareaWithAnimatedPlaceholder = React.forwardRef<
  HTMLTextAreaElement,
  TextareaWithAnimatedPlaceholderProps
>(({ className, placeholders, intervalMs = 3000, defaultValue, ...props }, ref) => {
  const [currentIndex, setCurrentIndex] = React.useState(0)
  const [hasValue, setHasValue] = React.useState(Boolean(defaultValue))
  const [isFocused, setIsFocused] = React.useState(false)
  const internalRef = React.useRef<HTMLTextAreaElement>(null)

  // Combine refs
  React.useImperativeHandle(ref, () => internalRef.current as HTMLTextAreaElement)

  // Rotate through placeholders
  React.useEffect(() => {
    if (hasValue || isFocused || placeholders.length <= 1) return

    const interval = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % placeholders.length)
    }, intervalMs)

    return () => clearInterval(interval)
  }, [placeholders.length, intervalMs, hasValue, isFocused])

  // Check initial value
  React.useEffect(() => {
    setHasValue(Boolean(defaultValue))
  }, [defaultValue])

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setHasValue(e.target.value.length > 0)
    props.onChange?.(e)
  }

  const showPlaceholder = !hasValue && !isFocused

  return (
    <div className="relative w-full">
      <textarea
        ref={internalRef}
        data-slot="textarea"
        defaultValue={defaultValue}
        className={cn(
          'resize-none border-input placeholder:text-muted-foreground focus-visible:border-palette-navy/20 focus-visible:ring-palette-navy/20 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:bg-input/30 flex field-sizing-content min-h-16 w-full rounded-md border bg-input-background px-3 py-2 text-base transition-[color,box-shadow] outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
          className
        )}
        {...props}
        onChange={handleChange}
        onFocus={(e) => {
          setIsFocused(true)
          props.onFocus?.(e)
        }}
        onBlur={(e) => {
          setIsFocused(false)
          props.onBlur?.(e)
        }}
      />
      <AnimatePresence mode="wait">
        {showPlaceholder && (
          <motion.div
            key={currentIndex}
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            transition={{ duration: 0.3, ease: 'easeOut' }}
            className="absolute left-3 top-2 pointer-events-none text-gray-500 dark:text-gray-400 text-xs md:text-sm"
          >
            {placeholders[currentIndex]}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
})

TextareaWithAnimatedPlaceholder.displayName = 'TextareaWithAnimatedPlaceholder'

export { TextareaWithAnimatedPlaceholder }
