"use client"

import * as React from "react"
import {
  ChevronLeftIcon,
  ChevronRightIcon,
} from "lucide-react"
import { DayButton, getDefaultClassNames } from "react-day-picker"
import { DayPicker } from "react-day-picker"
import { enUS, es } from "date-fns/locale"

import { cn } from "./utils"
import { Button, buttonVariants } from "./button"

const localeMap = {
  en: enUS,
  es: es,
} as const

// Calendar props extend DayPicker but with custom locale handling
// We use a more permissive type to handle react-day-picker's conditional types
// Using ComponentProps to properly extract DayPicker props including conditional types
type DayPickerProps = React.ComponentProps<typeof DayPicker>
export type CalendarProps = {
  buttonVariant?: React.ComponentProps<typeof Button>["variant"]
  locale?: 'en' | 'es'
} & Omit<DayPickerProps, 'locale' | 'buttonVariant'> & {
  // Explicitly include conditional props that DayPicker supports based on mode
  selected?: Date | undefined
  onSelect?: ((date: Date | undefined) => void) | undefined
}

function Calendar({
  className,
  classNames,
  showOutsideDays = true,
  captionLayout = "label",
  buttonVariant = "ghost",
  formatters,
  components,
  locale: localeProp,
  ...props
}: CalendarProps) {
  const defaultClassNames = getDefaultClassNames()
  const locale = localeProp ? localeMap[localeProp] : enUS
  const localeString = localeProp || 'en'
  
  // Exclude our custom locale prop before spreading to DayPicker
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { locale: _, ...dayPickerProps } = props as CalendarProps & { locale?: unknown }
  
  return (
    <DayPicker
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      {...(dayPickerProps as any)}
      showOutsideDays={showOutsideDays}
      className={cn(
        "bg-white dark:bg-card rounded-md border dark:border-border p-3 group/calendar",
        className
      )}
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
        month: cn("flex flex-col w-full gap-4", defaultClassNames?.month),
        nav: cn(
          "flex items-center gap-1 w-full absolute top-0 inset-x-0 justify-between",
          defaultClassNames?.nav
        ),
        button_previous: cn(
          buttonVariants({ variant: buttonVariant }),
          "h-8 w-8 aria-disabled:opacity-50 p-0 select-none",
          defaultClassNames?.button_previous
        ),
        button_next: cn(
          buttonVariants({ variant: buttonVariant }),
          "h-8 w-8 aria-disabled:opacity-50 p-0 select-none",
          defaultClassNames?.button_next
        ),
        month_caption: cn(
          "flex items-center justify-center h-8 w-full px-8",
          defaultClassNames?.month_caption
        ),
        dropdowns: cn(
          "w-full flex items-center text-sm font-medium justify-center h-8 gap-1.5",
          defaultClassNames?.dropdowns
        ),
        dropdown_root: cn(
          "relative focus-within:border-ring border border-input shadow-sm focus-within:ring-ring/50 focus-within:ring-2 rounded-md",
          defaultClassNames?.dropdown_root
        ),
        dropdown: cn("absolute inset-0 opacity-0", defaultClassNames?.dropdown),
        caption_label: cn(
          "select-none font-medium",
          captionLayout === "label"
            ? "text-sm"
            : "rounded-md pl-2 pr-1 text-sm",
          defaultClassNames?.caption_label
        ),
        table: "w-full border-collapse",
        weekdays: cn("flex", defaultClassNames?.weekdays),
        weekday: cn(
          "text-muted-foreground flex-1 select-none rounded-md text-[0.8rem] font-normal",
          defaultClassNames?.weekday
        ),
        week: cn("mt-2 flex w-full", defaultClassNames?.week),
        week_number_header: cn(
          "w-8 select-none",
          defaultClassNames?.week_number_header
        ),
        week_number: cn(
          "text-muted-foreground select-none text-[0.8rem]",
          defaultClassNames?.week_number
        ),
        day: cn(
          "relative w-full h-full p-0 text-center [&:last-child[data-selected=true]_button]:rounded-r-md group/day aspect-square select-none",
          props.showWeekNumber
            ? "[&:nth-child(2)[data-selected=true]_button]:rounded-l-md"
            : "[&:first-child[data-selected=true]_button]:rounded-l-md",
          defaultClassNames?.day
        ),
        range_start: cn(
          "bg-gray-200 dark:bg-accent rounded-l-md",
          defaultClassNames?.range_start
        ),
        range_middle: cn("rounded-none", defaultClassNames?.range_middle),
        range_end: cn("bg-gray-200 dark:bg-accent rounded-r-md", defaultClassNames?.range_end),
        today: cn(
          "bg-gray-200 dark:bg-palette-cream/15 text-palette-dark dark:text-palette-cream rounded-md data-[selected=true]:rounded-none",
          defaultClassNames?.today
        ),
        outside: cn(
          "text-muted-foreground aria-selected:text-muted-foreground",
          defaultClassNames?.outside
        ),
        disabled: cn(
          "text-muted-foreground opacity-50",
          defaultClassNames?.disabled
        ),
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
              <ChevronLeftIcon className={cn("size-4", className)} {...props} />
            )
          }

          return (
            <ChevronRightIcon
              className={cn("size-4", className)}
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

  return (
    <Button
      ref={ref}
      variant="ghost"
      size="icon"
      data-day={day.date.toLocaleDateString()}
      data-selected-single={
        modifiers.selected &&
        !modifiers.range_start &&
        !modifiers.range_end &&
        !modifiers.range_middle
      }
      data-range-start={modifiers.range_start}
      data-range-end={modifiers.range_end}
      data-range-middle={modifiers.range_middle}
      className={cn(
        "data-[selected-single=true]:bg-palette-dark dark:data-[selected-single=true]:bg-palette-orange data-[selected-single=true]:text-white data-[range-middle=true]:bg-gray-100 dark:data-[range-middle=true]:bg-accent data-[range-middle=true]:text-palette-dark dark:data-[range-middle=true]:text-accent-foreground data-[range-start=true]:bg-palette-dark dark:data-[range-start=true]:bg-palette-orange data-[range-start=true]:text-white data-[range-end=true]:bg-palette-dark dark:data-[range-end=true]:bg-palette-orange data-[range-end=true]:text-white group-data-[focused=true]/day:border-ring group-data-[focused=true]/day:ring-ring/50 flex aspect-square h-auto w-full min-w-[2rem] flex-col gap-1 font-normal leading-none data-[range-end=true]:rounded-md data-[range-middle=true]:rounded-none data-[range-start=true]:rounded-md group-data-[focused=true]/day:relative group-data-[focused=true]/day:z-10 group-data-[focused=true]/day:ring-2 hover:bg-gray-100 dark:hover:bg-muted hover:data-[selected-single=true]:bg-palette-dark dark:hover:data-[selected-single=true]:bg-palette-orange transition-colors",
        defaultClassNames?.day,
        className
      )}
      {...props}
    />
  )
}

Calendar.displayName = "Calendar"

export { Calendar, CalendarDayButton }
