"use client"

import * as React from "react"
import * as SelectPrimitive from "@radix-ui/react-select"
import { Check, ChevronDown, ChevronUp } from "lucide-react"

import { cn } from "@/lib/utils"

/**
 * The select, in the app's language.
 *
 * `dropdown-menu.tsx` was brought onto the design in #989; this primitive was
 * left on shadcn's default — grey panel, grey hairline, rounded corners, soft
 * drop shadow — so every select in the product opened a menu from a different
 * design system than the field that opened it. The compose sidebar shows it
 * best: four platform panels whose triggers are paper-and-ink and whose menus
 * are `bg-gray-100`.
 *
 * Every call site had already noticed. All four compose triggers shared a
 * hand-written class in `platform-option.tsx` and both posts-page triggers
 * wrote their own, each one re-stating the same field treatment on top of a
 * default that fought it: `h-9` does not merge with `py-2.5` (different
 * Tailwind groups), so those triggers were pinned to 36px and their padding
 * was decoration. Nothing overrode `shadow-sm` or `focus:ring-1` at all.
 *
 * The treatment now lives here: paper field with a `rule-strong` edge that goes
 * ink on focus, and a menu that is the same box as the dropdown — paper, 1.5px
 * ink edge, square corners, the hard `lift` offset instead of a blur, rows
 * running edge to edge with the tick in the left gutter.
 */

const Select = SelectPrimitive.Root

const SelectGroup = SelectPrimitive.Group

const SelectValue = SelectPrimitive.Value

/** The field. Height comes from the padding now, which is what it always meant. */
const triggerClass =
  'flex w-full items-center justify-between gap-2 whitespace-nowrap ' +
  'bg-paper border-[1.5px] border-rule-strong rounded-[4px] px-3 py-2.5 ' +
  'font-sans text-[13px] text-ink data-[placeholder]:text-ink-muted ' +
  'outline-none transition-colors focus:border-ink data-[state=open]:border-ink ' +
  'disabled:cursor-not-allowed disabled:opacity-50 ' +
  '[&>span]:line-clamp-1 [&>span]:text-left'

/**
 * The panel — deliberately the same string as `dropdown-menu.tsx`'s.
 *
 * Not extracted to a shared constant. `app-surface.tsx` already exports
 * `dialogSurfaceClass` for exactly that purpose and it has never had a single
 * consumer, so a third parking spot is not the fix. Two primitives, two copies,
 * and this comment naming the other one.
 */
const surfaceClass =
  'z-50 bg-paper text-ink border-[1.5px] border-ink rounded-none px-0 py-1.5 ' +
  'shadow-[0_3px_0_0_theme(colors.lift)]'

/** One row rule. `pl-9` leaves the tick a column of its own. */
const itemBase =
  'relative flex w-full cursor-pointer select-none items-center gap-2.5 rounded-none py-2.5 pl-9 pr-3 ' +
  'font-sans text-[13px] text-ink outline-none transition-colors ' +
  'hover:bg-band focus:bg-band ' +
  'data-[disabled]:pointer-events-none data-[disabled]:opacity-50'

const SelectTrigger = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Trigger
    ref={ref}
    className={cn(triggerClass, className)}
    {...props}
  >
    {children}
    {/* Stays a direct child: the posts page hides it with
        `[&>svg:last-child]:hidden` to place its own. */}
    <SelectPrimitive.Icon asChild>
      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-warm" />
    </SelectPrimitive.Icon>
  </SelectPrimitive.Trigger>
))
SelectTrigger.displayName = SelectPrimitive.Trigger.displayName

const SelectScrollUpButton = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.ScrollUpButton>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollUpButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollUpButton
    ref={ref}
    className={cn(
      "flex cursor-default items-center justify-center py-1 text-ink-muted",
      className
    )}
    {...props}
  >
    <ChevronUp className="h-3.5 w-3.5" />
  </SelectPrimitive.ScrollUpButton>
))
SelectScrollUpButton.displayName = SelectPrimitive.ScrollUpButton.displayName

const SelectScrollDownButton = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.ScrollDownButton>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollDownButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollDownButton
    ref={ref}
    className={cn(
      "flex cursor-default items-center justify-center py-1 text-ink-muted",
      className
    )}
    {...props}
  >
    <ChevronDown className="h-3.5 w-3.5" />
  </SelectPrimitive.ScrollDownButton>
))
SelectScrollDownButton.displayName =
  SelectPrimitive.ScrollDownButton.displayName

const SelectContent = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content>
>(({ className, children, position = "popper", ...props }, ref) => (
  <SelectPrimitive.Portal>
    <SelectPrimitive.Content
      ref={ref}
      className={cn(
        surfaceClass,
        "relative max-h-[var(--radix-select-content-available-height)] min-w-[8rem] overflow-y-auto overflow-x-hidden",
        "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 origin-[--radix-select-content-transform-origin]",
        position === "popper" &&
          "data-[side=bottom]:translate-y-1 data-[side=left]:-translate-x-1 data-[side=right]:translate-x-1 data-[side=top]:-translate-y-1",
        className
      )}
      position={position}
      {...props}
    >
      <SelectScrollUpButton />
      <SelectPrimitive.Viewport
        className={cn(
          // No `p-1`. The panel already carries `px-0 py-1.5`, and a second
          // 4px inset is what left shadcn's rows floating inside the box
          // instead of running to its edges — the same thing #989 removed
          // from the menus.
          //
          // No `h-[var(--radix-select-trigger-height)]` either: Radix sets
          // `flex: 1` inline on the viewport inside a column-flex Content, so
          // that class has never had any effect. Keeping it only made the
          // list look like it was being clamped to one row.
          position === "popper" && "w-full min-w-[var(--radix-select-trigger-width)]"
        )}
      >
        {children}
      </SelectPrimitive.Viewport>
      <SelectScrollDownButton />
    </SelectPrimitive.Content>
  </SelectPrimitive.Portal>
))
SelectContent.displayName = SelectPrimitive.Content.displayName

const SelectLabel = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Label>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Label>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Label
    ref={ref}
    className={cn(
      "px-3 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-muted",
      className
    )}
    {...props}
  />
))
SelectLabel.displayName = SelectPrimitive.Label.displayName

const SelectItem = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Item ref={ref} className={cn(itemBase, className)} {...props}>
    {/* Left, like `DropdownMenuRadioItem`. A select is a listbox — the same
        object that menu already draws — and "which one is on" should not be
        answered on opposite edges depending on which primitive was reached
        for. The cost is that the row's label indents past the value shown in
        the trigger; that shift is the price of one vocabulary. */}
    <span className="absolute left-3 flex h-3.5 w-3.5 items-center justify-center">
      <SelectPrimitive.ItemIndicator>
        <Check className="h-3.5 w-3.5 text-flame" />
      </SelectPrimitive.ItemIndicator>
    </span>
    <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
  </SelectPrimitive.Item>
))
SelectItem.displayName = SelectPrimitive.Item.displayName

const SelectSeparator = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Separator>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Separator
    ref={ref}
    // The old `-mx-1` was cancelling the viewport's `p-1`, which is gone.
    className={cn("my-1.5 h-px bg-rule", className)}
    {...props}
  />
))
SelectSeparator.displayName = SelectPrimitive.Separator.displayName

export {
  Select,
  SelectGroup,
  SelectValue,
  SelectTrigger,
  SelectContent,
  SelectLabel,
  SelectItem,
  SelectSeparator,
  SelectScrollUpButton,
  SelectScrollDownButton,
}
