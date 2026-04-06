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

type DayPickerProps = React.ComponentProps<typeof DayPicker>
export type CalendarProps = {
  buttonVariant?: React.ComponentProps<typeof Button>["variant"]
  locale?: 'en' | 'es'
} & Omit<DayPickerProps, 'locale' | 'buttonVariant'> & {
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

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { locale: _, ...dayPickerProps } = props as CalendarProps & { locale?: unknown }

  return (
    <DayPicker
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      {...(dayPickerProps as any)}
      showOutsideDays={showOutsideDays}
      className={cn(
        "bg-[#0F0F0F] border border-[#222] p-3 group/calendar",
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
          "h-8 w-8 aria-disabled:opacity-50 p-0 select-none !text-[#6B7280] hover:!text-[#FAFAFA] hover:!bg-[#1a1a1a]",
          defaultClassNames?.button_previous
        ),
        button_next: cn(
          buttonVariants({ variant: buttonVariant }),
          "h-8 w-8 aria-disabled:opacity-50 p-0 select-none !text-[#6B7280] hover:!text-[#FAFAFA] hover:!bg-[#1a1a1a]",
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
          "relative border border-[#333] rounded-none focus-within:border-[#FF6D1F]",
          defaultClassNames?.dropdown_root
        ),
        dropdown: cn("absolute inset-0 opacity-0", defaultClassNames?.dropdown),
        caption_label: cn(
          "select-none font-medium text-[#FAFAFA] font-[family-name:var(--font-jetbrains-mono)]",
          captionLayout === "label"
            ? "text-sm"
            : "rounded-none pl-2 pr-1 text-sm",
          defaultClassNames?.caption_label
        ),
        table: "w-full border-collapse",
        weekdays: cn("flex", defaultClassNames?.weekdays),
        weekday: cn(
          "text-[#4B5563] flex-1 select-none rounded-none text-[0.8rem] font-normal font-[family-name:var(--font-jetbrains-mono)]",
          defaultClassNames?.weekday
        ),
        week: cn("mt-2 flex w-full", defaultClassNames?.week),
        week_number_header: cn(
          "w-8 select-none",
          defaultClassNames?.week_number_header
        ),
        week_number: cn(
          "text-[#4B5563] select-none text-[0.8rem]",
          defaultClassNames?.week_number
        ),
        day: cn(
          "relative w-full h-full p-0 text-center [&:last-child[data-selected=true]_button]:rounded-none group/day aspect-square select-none",
          props.showWeekNumber
            ? "[&:nth-child(2)[data-selected=true]_button]:rounded-none"
            : "[&:first-child[data-selected=true]_button]:rounded-none",
          defaultClassNames?.day
        ),
        range_start: cn(
          "bg-[#FF6D1F]/10",
          defaultClassNames?.range_start
        ),
        range_middle: cn("rounded-none", defaultClassNames?.range_middle),
        range_end: cn("bg-[#FF6D1F]/10", defaultClassNames?.range_end),
        today: cn(
          "",
          defaultClassNames?.today
        ),
        outside: cn(
          "text-[#333] aria-selected:text-[#333]",
          defaultClassNames?.outside
        ),
        disabled: cn(
          "text-[#333] opacity-50",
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
        "data-[selected-single=true]:bg-[#FF6D1F] data-[selected-single=true]:text-[#0A0A0A] data-[range-middle=true]:bg-[#FF6D1F]/10 data-[range-middle=true]:text-[#FAFAFA] data-[range-start=true]:bg-[#FF6D1F] data-[range-start=true]:text-[#0A0A0A] data-[range-end=true]:bg-[#FF6D1F] data-[range-end=true]:text-[#0A0A0A] group-data-[focused=true]/day:border-[#FF6D1F] flex aspect-square h-auto w-full min-w-[2rem] flex-col gap-1 font-normal leading-none font-[family-name:var(--font-jetbrains-mono)] text-[#9CA3AF] data-[range-end=true]:rounded-none data-[range-middle=true]:rounded-none data-[range-start=true]:rounded-none group-data-[focused=true]/day:relative group-data-[focused=true]/day:z-10 group-data-[focused=true]/day:ring-1 group-data-[focused=true]/day:ring-[#FF6D1F] hover:bg-[#1a1a1a] hover:text-[#FAFAFA] hover:data-[selected-single=true]:bg-[#FF6D1F] transition-colors rounded-none",
        defaultClassNames?.day,
        className
      )}
      {...props}
    />
  )
}

Calendar.displayName = "Calendar"

export { Calendar, CalendarDayButton }
