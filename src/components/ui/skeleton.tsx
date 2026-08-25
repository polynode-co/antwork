import { cn } from "@/lib/utils"

function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      // Grey-on-cream read as a rendering fault rather than a placeholder, and
      // the dark half was unreachable. Warm neutral, square like everything else.
      className={cn("animate-pulse bg-[#EFEBE3]", className)}
      {...props}
    />
  )
}

export { Skeleton }
