"use client"

import { Toaster as Sonner } from "sonner"
import { AlertTriangle, CheckCircle2, Info, Loader2, XCircle } from "lucide-react"

type ToasterProps = React.ComponentProps<typeof Sonner>

/**
 * Toasts in the app's own language, not sonner's.
 *
 * Same vocabulary as every other surface (see `app-surface.tsx`): paper ground,
 * 1.5px ink border, square corners, and the hard offset shadow from
 * `raised-button.tsx` — a toast is a floating, momentary thing, so it gets the
 * lift that repeated rows don't. Status is carried by a left accent bar and the
 * icon rather than by tinting the border, because the ink edge is the constant
 * that makes it read as ours; the pastel per-type borders it replaces read as
 * stock shadcn.
 *
 * Icons are lucide, matching the rest of the app instead of sonner's built-ins.
 *
 * Do NOT add `relative` or `overflow-hidden` here: sonner positions each toast
 * `absolute` inside the stack, and its `::after` bridge sits at `bottom: 100%`
 * to keep the stack expanded while the pointer crosses the gap. Either class
 * breaks one of those. The accent bar uses `::before`, which sonner leaves free.
 */
const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="light"
      className="toaster group"
      icons={{
        success: <CheckCircle2 className="w-4 h-4" strokeWidth={2} />,
        error: <XCircle className="w-4 h-4" strokeWidth={2} />,
        warning: <AlertTriangle className="w-4 h-4" strokeWidth={2} />,
        info: <Info className="w-4 h-4" strokeWidth={2} />,
        loading: <Loader2 className="w-4 h-4 animate-spin" strokeWidth={2} />,
      }}
      toastOptions={{
        classNames: {
          // Paper + ink + hard shadow, with room on the left for the accent bar.
          toast:
            "group toast !font-sans !bg-paper !border-[1.5px] !border-ink !text-ink " +
            "!rounded-none !shadow-[0_3px_0_0_theme(colors.lift)] !gap-3 !pl-[19px] " +
            "before:absolute before:content-[''] before:left-0 before:top-0 before:bottom-0 before:w-[3px] before:bg-flame",
          title: "!text-ink !font-semibold !text-[13px] !tracking-[-0.005em]",
          description: "!text-ink-soft !text-[12px] !leading-[1.55]",
          // The primary raised button, shrunk to fit.
          actionButton:
            "!bg-flame !text-white !border-[1.5px] !border-ink !rounded-none " +
            "!shadow-[0_2px_0_0_theme(colors.lift)] !font-sans !text-[12px] !font-semibold " +
            "!transition-[transform,box-shadow] !duration-100 active:!translate-y-[2px] active:!shadow-none",
          cancelButton:
            "!bg-paper !text-ink !border-[1.5px] !border-ink !rounded-none " +
            "!shadow-[0_2px_0_0_theme(colors.lift)] !font-sans !text-[12px] !font-semibold " +
            "!transition-[transform,box-shadow] !duration-100 active:!translate-y-[2px] active:!shadow-none",
          closeButton:
            "!bg-transparent !border-none !text-ink-faint hover:!text-ink !transition-colors !right-2 !left-auto !top-1/2 !-translate-y-1/2",
          success: "before:!bg-ok [&>[data-icon]]:!text-ok",
          error: "before:!bg-danger [&>[data-icon]]:!text-danger",
          warning: "before:!bg-flame [&>[data-icon]]:!text-flame",
          info: "before:!bg-ink-muted [&>[data-icon]]:!text-ink-muted",
          loading: "before:!bg-flame [&>[data-icon]]:!text-flame",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
