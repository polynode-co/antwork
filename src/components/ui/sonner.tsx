"use client"

import { Toaster as Sonner } from "sonner"

type ToasterProps = React.ComponentProps<typeof Sonner>

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="dark"
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast !bg-[#111111] !border !border-[#222222] !text-[#FAFAFA] !shadow-lg !rounded-none !font-[family-name:var(--font-jetbrains-mono)]",
          title:
            "!text-[#FAFAFA] !font-semibold !text-xs !font-[family-name:var(--font-jetbrains-mono)]",
          description:
            "!text-[#6B7280] !text-[11px] !font-[family-name:var(--font-ibm-plex-mono)]",
          actionButton:
            "!bg-[#FF6D1F] !text-[#0A0A0A] !font-semibold !text-xs !rounded-none !font-[family-name:var(--font-jetbrains-mono)]",
          cancelButton:
            "!bg-transparent !border !border-[#333] !text-[#9CA3AF] !rounded-none !font-[family-name:var(--font-jetbrains-mono)]",
          closeButton:
            "!bg-transparent !border-none !text-[#4B5563] hover:!text-[#9CA3AF] !transition-colors !right-2 !left-auto !top-1/2 !-translate-y-1/2",
          success:
            "!border-[#222222] [&>[data-icon]]:!text-[#22C55E]",
          error:
            "!border-[#EF444430] [&>[data-icon]]:!text-[#EF4444]",
          warning:
            "!border-[#F59E0B30] [&>[data-icon]]:!text-[#F59E0B]",
          info:
            "!border-[#222222] [&>[data-icon]]:!text-[#3B82F6]",
          loading:
            "!border-[#FF6D1F30] [&>[data-icon]]:!text-[#FF6D1F]",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
