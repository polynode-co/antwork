"use client";

import * as React from "react";
import { X } from "lucide-react";
import { Input } from "./input";
import { Badge } from "./badge";

interface ChipInputProps {
  value: string[];
  onChange: (value: string[]) => void;
  placeholder?: string;
  className?: string;
}

export function ChipInput({ value, onChange, placeholder, className }: ChipInputProps) {
  const [inputValue, setInputValue] = React.useState("");
  const inputRef = React.useRef<HTMLInputElement>(null);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && inputValue.trim()) {
      e.preventDefault();
      const trimmedValue = inputValue.trim();
      if (!value.includes(trimmedValue)) {
        onChange([...value, trimmedValue]);
      }
      setInputValue("");
    } else if (e.key === "Backspace" && !inputValue && value.length > 0) {
      // Remove last chip if input is empty and backspace is pressed
      onChange(value.slice(0, -1));
    }
  };

  const removeChip = (indexToRemove: number) => {
    onChange(value.filter((_, index) => index !== indexToRemove));
  };

  return (
    <div
      className={`min-h-[40px] max-h-[200px] overflow-y-auto w-full rounded-md border border-gray-200 dark:border-palette-cream/10 bg-gray-100 dark:bg-palette-dark-lighter px-3 py-2 text-sm focus-within:border-transparent focus-within:ring-0 focus-within:shadow-[0_0_0_4px_rgba(0,0,0,0.15)] dark:focus-within:shadow-[0_0_0_4px_rgba(255,255,255,0.1)] shadow-none ${className}`}
      onClick={() => inputRef.current?.focus()}
      style={{ boxShadow: 'none' }}
    >
      <div className="flex flex-wrap gap-2">
        {value.map((chip, index) => (
          <Badge
            key={index}
            variant="secondary"
            className="bg-gray-200 dark:bg-palette-orange text-gray-800 dark:text-white hover:bg-gray-300 dark:hover:bg-palette-orange/90 pl-3.5 pr-2 py-2 text-sm md:text-base flex items-center gap-1.5 shadow-none rounded-lg"
          >
            <span>{chip}</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                removeChip(index);
              }}
              className="rounded-full hover:bg-gray-400 dark:hover:bg-white/20 p-0.5 ml-1"
            >
              <X className="h-4 w-4" />
            </button>
          </Badge>
        ))}
        <Input
          ref={inputRef}
          type="text"
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={value.length === 0 ? placeholder : ""}
          className="flex-1 min-w-[120px] border-0 bg-transparent p-0 focus-visible:ring-0 focus-visible:ring-offset-0 focus-visible:shadow-none shadow-none placeholder:text-gray-400 dark:placeholder:text-muted-foreground [&:-webkit-autofill]:!bg-transparent [&:-webkit-autofill]:!shadow-[0_0_0_30px_rgb(243,244,246)_inset] dark:[&:-webkit-autofill]:!shadow-[0_0_0_30px_theme(colors.palette.dark-lighter)_inset]"
          style={{ boxShadow: 'none', backgroundColor: 'transparent' }}
        />
      </div>
    </div>
  );
}

