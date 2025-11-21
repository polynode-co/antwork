"use client";

import * as React from "react";
import { Check, ChevronDown, X } from "lucide-react";
import { Button } from "./button";
import { Badge } from "./badge";
import { cn } from "@/lib/utils";

interface MultiSelectProps {
  options: string[];
  value: string[];
  onChange: (value: string[]) => void;
  placeholder?: string;
  className?: string;
  disabledOptions?: string[];
  disabled?: boolean;
}

export function MultiSelect({ 
  options, 
  value, 
  onChange, 
  placeholder = "Select options...", 
  className,
  disabledOptions = [],
  disabled = false
}: MultiSelectProps) {
  const [isOpen, setIsOpen] = React.useState(false);
  const dropdownRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleToggle = (option: string) => {
    if (disabledOptions.includes(option)) return;
    
    if (value.includes(option)) {
      onChange(value.filter(item => item !== option));
    } else {
      onChange([...value, option]);
    }
  };

  const removeOption = (option: string) => {
    onChange(value.filter(item => item !== option));
  };

  return (
    <div className={cn("relative", className)} ref={dropdownRef}>
      <Button
        type="button"
        variant="outline"
        onClick={() => !disabled && setIsOpen(!isOpen)}
        disabled={disabled}
        className={cn(
          "w-full justify-between h-auto min-h-[32px] bg-white/60 border-palette-navy/20 hover:bg-white/60 hover:text-inherit focus:border-palette-navy/20 focus:ring-1 focus:ring-palette-navy/20 focus:outline-none py-1 px-2",
          value.length === 0 && "text-palette-navy/40",
          disabled && "opacity-50 cursor-not-allowed"
        )}
      >
        <div className="flex flex-wrap gap-1 flex-1 text-left">
          {value.length === 0 ? (
            <span className="text-palette-navy/40 text-xs">{placeholder}</span>
          ) : (
            value.map((option) => (
              <Badge
                key={option}
                variant="secondary"
                className="bg-palette-navy/10 text-palette-navy hover:bg-palette-navy/20 pl-1.5 pr-0.5 py-0.5 flex items-center gap-0.5"
              >
                <span className="text-[10px] leading-tight">{option}</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    removeOption(option);
                  }}
                  className="rounded-full hover:bg-palette-navy/30 p-0.5 ml-0.5"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </Badge>
            ))
          )}
        </div>
        <ChevronDown className="h-3 w-3 opacity-50" />
      </Button>

      {isOpen && !disabled && (
        <div className="absolute z-50 w-full mt-1 bg-white border border-palette-navy/20 rounded-md shadow-lg max-h-60 overflow-y-auto">
          {options.map((option) => {
            const isDisabled = disabledOptions.includes(option);
            return (
              <div
                key={option}
                className={cn(
                  "flex items-center px-3 py-2",
                  isDisabled ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:bg-gray-50"
                )}
                onClick={() => !isDisabled && handleToggle(option)}
                title={isDisabled ? "Coming soon" : undefined}
              >
                <div className="flex items-center space-x-2 flex-1">
                  <div className={cn(
                    "w-4 h-4 border border-palette-navy/20 rounded flex items-center justify-center",
                    value.includes(option) && "bg-palette-navy border-palette-navy",
                    isDisabled && "bg-gray-100 border-gray-300"
                  )}>
                    {value.includes(option) && !isDisabled && (
                      <Check className="h-3 w-3 text-white" />
                    )}
                  </div>
                  <span className={cn(
                    "text-sm",
                    isDisabled ? "text-gray-400" : "text-palette-navy"
                  )}>{option}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
