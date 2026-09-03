"use client"

import * as React from "react"
import {
  ChevronLeftIcon,
  ChevronRightIcon,
} from "lucide-react"
import { DayButton, getDefaultClassNames, type DateRange } from "react-day-picker"
import { DayPicker } from "react-day-picker"
import { enUS, es } from "date-fns/locale"

import { cn } from "@/lib/utils"

const localeMap = {
  en: enUS,
  es: es,
} as const

type DayPickerProps = React.ComponentProps<typeof DayPicker>
type SharedProps = Omit<DayPickerProps, 'locale' | 'mode' | 'selected' | 'onSelect'> & {
  locale?: 'en' | 'es'
}

/**
 * Single or range, as a discriminated union on `mode`.
 *
 * react-day-picker types these as a union already, but `Omit<DayPickerProps,
 * 'locale'>` collapses it — Omit over a union distributes into something that
 * accepts neither cleanly — which is why this file used to pin `selected` to a
 * bare `Date`. That made range mode a type error even though
 * `CalendarDayButton` has always styled `range_start`, `range_middle` and
 * `range_end`: the grid could draw a range, the props would not let you ask
 * for one.
 *
 * Restated as an explicit union so both work and neither leaks into the other:
 * `mode="single"` still hands `onSelect` a `Date | undefined`, exactly as the
 * compose date picker expects.
 */
export type CalendarProps =
  | (SharedProps & {
      mode?: 'single'
      selected?: Date | undefined
      onSelect?: ((date: Date | undefined) => void) | undefined
    })
  | (SharedProps & {
      mode: 'range'
      selected?: DateRange | undefined
      onSelect?: ((range: DateRange | undefined) => void) | undefined
    })

/**
 * The month grid, in the app's language.
 *
 * Matched to the workspace calendar page rather than to react-day-picker's
 * defaults: square cells on a hairline grid, mono tabular day numbers, mono
 * uppercase weekday headers, today tinted with `flame-tint` and the selected
 * day filled `flame`. Two calendars in one product should not disagree about
 * what a day cell looks like.
 */
function Calendar({
  className,
  classNames,
  showOutsideDays = true,
  captionLayout = "label",
  formatters,
  components,
  locale: localeProp,
  ...props
}: CalendarProps) {
  const defaultClassNames = getDefaultClassNames()
  const locale = localeProp ? localeMap[localeProp] : enUS
  const localeString = localeProp || 'en'

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { locale: _, ...dayPickerProps } = props as CalendarProps & { locale?: unknown }

  return (
    <DayPicker
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      {...(dayPickerProps as any)}
      showOutsideDays={showOutsideDays}
      className={cn("bg-paper p-3 group/calendar", className)}
      captionLayout={captionLayout}
      locale={locale}
      formatters={{
        formatMonthDropdown: (date) =>
          date.toLocaleString(localeString === "es" ? "es-ES" : "en-US", { month: "short" }),
        ...formatters,
      }}
      classNames={{
        root: cn("w-fit", defaultClassNames?.root),
        months: cn(
          "flex gap-4 flex-col md:flex-row relative",
          defaultClassNames?.months
        ),
        month: cn("flex flex-col w-full gap-3", defaultClassNames?.month),
        nav: cn(
          "flex items-center gap-1 w-full absolute top-0 inset-x-0 justify-between",
          defaultClassNames?.nav
        ),
        // Hairline square steppers, the same control the calendar page's month
        // navigation uses — not a ghost icon button.
        button_previous: cn(
          "h-7 w-7 inline-flex items-center justify-center border border-rule rounded-[3px] bg-paper",
          "text-[#8C857D] hover:bg-band hover:text-ink transition-colors select-none p-0",
          "aria-disabled:opacity-40 aria-disabled:pointer-events-none",
          "focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40",
          defaultClassNames?.button_previous
        ),
        button_next: cn(
          "h-7 w-7 inline-flex items-center justify-center border border-rule rounded-[3px] bg-paper",
          "text-[#8C857D] hover:bg-band hover:text-ink transition-colors select-none p-0",
          "aria-disabled:opacity-40 aria-disabled:pointer-events-none",
          "focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40",
          defaultClassNames?.button_next
        ),
        month_caption: cn(
          "flex items-center justify-center h-7 w-full px-8",
          defaultClassNames?.month_caption
        ),
        dropdowns: cn(
          "w-full flex items-center justify-center h-7 gap-1.5 font-sans text-[14px] font-semibold",
          defaultClassNames?.dropdowns
        ),
        dropdown_root: cn(
          "relative border border-rule rounded-[3px] focus-within:border-flame",
          defaultClassNames?.dropdown_root
        ),
        dropdown: cn("absolute inset-0 opacity-0", defaultClassNames?.dropdown),
        caption_label: cn(
          "select-none font-sans text-[14px] font-semibold text-ink",
          captionLayout !== "label" && "rounded-[3px] pl-2 pr-1",
          defaultClassNames?.caption_label
        ),
        // One box around the grid; the internal ruling comes from each cell's
        // left/top edge, so nothing doubles up at the seams.
        table: "w-full border-collapse border border-rule",
        // The tinted strip the month grid sits under everywhere else.
        weekdays: cn("flex bg-band", defaultClassNames?.weekdays),
        weekday: cn(
          "flex-1 py-1.5 select-none text-center font-mono text-[9px] font-semibold uppercase",
          "tracking-[0.145em] text-[#8C857D]",
          defaultClassNames?.weekday
        ),
        // Cells butt against each other on a shared hairline grid, so no gap.
        week: cn("flex w-full", defaultClassNames?.week),
        week_number_header: cn("w-8 select-none", defaultClassNames?.week_number_header),
        week_number: cn(
          "select-none font-mono text-[10px] text-[#8C857D] tabular-nums",
          defaultClassNames?.week_number
        ),
        day: cn(
          "relative w-full h-full p-0 text-center group/day aspect-square select-none",
          "border-l border-t border-rule first:border-l-0",
          defaultClassNames?.day
        ),
        range_start: cn("bg-flame-tint", defaultClassNames?.range_start),
        range_middle: cn("bg-flame-tint rounded-none", defaultClassNames?.range_middle),
        range_end: cn("bg-flame-tint", defaultClassNames?.range_end),
        today: cn("", defaultClassNames?.today),
        outside: cn(
          "text-[#D8D3C9] aria-selected:text-[#D8D3C9]",
          defaultClassNames?.outside
        ),
        disabled: cn("text-[#D8D3C9]", defaultClassNames?.disabled),
        hidden: cn("invisible", defaultClassNames?.hidden),
        ...classNames,
      }}
      components={{
        Root: ({ className, rootRef, ...props }) => {
          return (
            <div
              data-slot="calendar"
              ref={rootRef}
              className={cn(className)}
              {...props}
            />
          )
        },
        Chevron: ({ className, orientation, ...props }) => {
          if (orientation === "left") {
            return (
              <ChevronLeftIcon className={cn("size-3.5", className)} {...props} />
            )
          }

          return (
            <ChevronRightIcon
              className={cn("size-3.5", className)}
              {...props}
            />
          )
        },
        DayButton: CalendarDayButton,
        WeekNumber: ({ children, ...props }) => {
          return (
            <td {...props}>
              <div className="flex h-8 w-8 items-center justify-center text-center">
                {children}
              </div>
            </td>
          )
        },
        ...components,
      }}
      {...props}
    />
  )
}

function CalendarDayButton({
  className,
  day,
  modifiers,
  ...props
}: React.ComponentProps<typeof DayButton>) {
  const defaultClassNames = getDefaultClassNames()

  const ref = React.useRef<HTMLButtonElement>(null)
  React.useEffect(() => {
    if (modifiers.focused) ref.current?.focus()
  }, [modifiers.focused])

  const isSingleSelected =
    modifiers.selected &&
    !modifiers.range_start &&
    !modifiers.range_end &&
    !modifiers.range_middle

  return (
    <button
      ref={ref}
      type="button"
      data-day={day.date.toLocaleDateString()}
      data-today={modifiers.today || undefined}
      data-outside={modifiers.outside || undefined}
      data-selected-single={isSingleSelected || undefined}
      data-range-start={modifiers.range_start || undefined}
      data-range-end={modifiers.range_end || undefined}
      data-range-middle={modifiers.range_middle || undefined}
      className={cn(
        "flex aspect-square h-auto w-full min-w-[2.25rem] flex-col items-center justify-center gap-1",
        "rounded-none font-mono text-[12px] font-semibold tabular-nums text-ink-soft transition-colors",
        "disabled:pointer-events-none disabled:text-[#D8D3C9]",
        "data-[outside=true]:text-[#D8D3C9]",
        "hover:bg-band hover:text-ink",
        // Today reads as the tint; selection wins over it.
        "data-[today=true]:bg-flame-tint data-[today=true]:text-ink",
        "data-[range-middle=true]:bg-flame-tint data-[range-middle=true]:text-ink",
        "data-[selected-single=true]:bg-flame data-[selected-single=true]:text-white",
        "data-[range-start=true]:bg-flame data-[range-start=true]:text-white",
        "data-[range-end=true]:bg-flame data-[range-end=true]:text-white",
        "hover:data-[selected-single=true]:bg-flame hover:data-[selected-single=true]:text-white",
        "focus:outline-none focus-visible:relative focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-flame/40",
        "group-data-[focused=true]/day:relative group-data-[focused=true]/day:z-10",
        "group-data-[focused=true]/day:ring-2 group-data-[focused=true]/day:ring-flame/40",
        defaultClassNames?.day,
        className
      )}
      {...props}
    />
  )
}

Calendar.displayName = "Calendar"

export { Calendar, CalendarDayButton }
