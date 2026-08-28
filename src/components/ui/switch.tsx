"use client";

import * as React from "react";
import * as SwitchPrimitive from "@radix-ui/react-switch";

import { cn } from "@/lib/utils";

/**
 * The house toggle.
 *
 * Was green-500 on gray-100 with a near-black knob when off — three colours
 * from outside the palette, and an off state whose dark knob read as the more
 * emphatic of the two. Flame when on, hairline when off, so "on" is the one
 * that draws the eye.
 *
 * Sizes in explicit px: the app sets html { font-size: 14px }, so a rem
 * utility renders at 7/8 of its nominal value.
 */
function Switch({
  className,
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "peer inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full px-[3px]",
        "border-[1.5px] transition-colors outline-none",
        "data-[state=checked]:bg-flame data-[state=checked]:border-ink",
        "data-[state=unchecked]:bg-paper data-[state=unchecked]:border-[#D8D3C9]",
        "focus-visible:ring-2 focus-visible:ring-flame/40",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(
          "pointer-events-none block h-[15px] w-[15px] rounded-full transition-transform",
          "data-[state=checked]:bg-white data-[state=unchecked]:bg-[#D8D3C9]",
          "data-[state=checked]:translate-x-[13px] data-[state=unchecked]:translate-x-0",
        )}
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
