"use client"

import { Toaster as Sonner } from "sonner"

type ToasterProps = React.ComponentProps<typeof Sonner>

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="light"
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast !bg-[#FDFCF9] !border !border-[#E5E2DC] !text-[#1A1A1A] !shadow-lg !rounded-none",
          title:
            "!text-[#1A1A1A] !font-semibold !text-[13px] !tracking-[-0.005em]",
          description:
            "!text-[#555555] !text-[12px] !leading-relaxed",
          actionButton:
            "!bg-[#FF6D1F] !text-[#FDFCF9] !font-semibold !text-[12px] !rounded-none",
          cancelButton:
            "!bg-[#FDFCF9] !border !border-[#E5E2DC] !text-[#555555] !rounded-none",
          closeButton:
            "!bg-transparent !border-none !text-[#777777] hover:!text-[#1A1A1A] !transition-colors !right-2 !left-auto !top-1/2 !-translate-y-1/2",
          success:
            "!border-[#BBE3C9] [&>[data-icon]]:!text-[#16A34A]",
          error:
            "!border-[#F5C2C2] [&>[data-icon]]:!text-[#DC2626]",
          warning:
            "!border-[#F7D6C1] [&>[data-icon]]:!text-[#D97706]",
          info:
            "!border-[#F7D6C1] [&>[data-icon]]:!text-[#FF6D1F]",
          loading:
            "!border-[#F7D6C1] [&>[data-icon]]:!text-[#FF6D1F]",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
