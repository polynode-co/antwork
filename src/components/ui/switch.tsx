"use client";

import * as React from "react";
import * as SwitchPrimitive from "@radix-ui/react-switch";

import { cn } from "./utils";

function Switch({
  className,
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "peer data-[state=unchecked]:bg-gray-100 focus-visible:border-ring focus-visible:ring-ring/50 dark:data-[state=unchecked]:bg-input/80 inline-flex h-[1.15rem] w-8 shrink-0 items-center rounded-full border data-[state=unchecked]:border-gray-300 dark:data-[state=unchecked]:border-transparent transition-all outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 relative overflow-hidden",
        "data-[state=checked]:bg-palette-orange data-[state=checked]:border-palette-orange",
        "dark:data-[state=checked]:bg-palette-orange dark:data-[state=checked]:border-palette-orange",
        className,
      )}
      {...props}
    >
      {/* Orange fill that appears from left */}
      <span className="absolute inset-0 data-[state=checked]:bg-gradient-to-r data-[state=checked]:from-palette-orange data-[state=checked]:from-50% data-[state=checked]:to-transparent data-[state=checked]:to-50% dark:data-[state=checked]:from-palette-orange dark:data-[state=checked]:to-transparent transition-all" data-state={props.checked ? "checked" : "unchecked"} />
      
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(
          "data-[state=unchecked]:bg-gray-900 data-[state=checked]:bg-gray-900 dark:data-[state=unchecked]:bg-card-foreground dark:data-[state=checked]:bg-primary-foreground pointer-events-none block size-4 rounded-full ring-0 transition-transform data-[state=checked]:translate-x-[calc(100%-2px)] data-[state=unchecked]:translate-x-0 relative z-10",
        )}
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
