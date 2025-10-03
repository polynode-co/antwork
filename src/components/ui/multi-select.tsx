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
}

export function MultiSelect({ 
  options, 
  value, 
  onChange, 
  placeholder = "Select options...", 
  className 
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
        onClick={() => setIsOpen(!isOpen)}
        className={cn(
          "w-full justify-between h-auto min-h-[40px] bg-gray-50 border-gray-200 focus:border-transparent focus:ring-0 focus:shadow-none focus:outline-none focus-visible:border-transparent focus-visible:ring-0 focus-visible:shadow-none",
          value.length === 0 && "text-gray-400"
        )}
      >
        <div className="flex flex-wrap gap-1 flex-1 text-left">
          {value.length === 0 ? (
            <span className="text-gray-400">{placeholder}</span>
          ) : (
            value.map((option) => (
              <Badge
                key={option}
                variant="secondary"
                className="bg-gray-200 text-gray-800 hover:bg-gray-300 pl-2 pr-1 py-1 flex items-center gap-1"
              >
                <span className="text-xs">{option}</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    removeOption(option);
                  }}
                  className="rounded-full hover:bg-gray-400 p-0.5"
                >
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            ))
          )}
        </div>
        <ChevronDown className="h-4 w-4 opacity-50" />
      </Button>

      {isOpen && (
        <div className="absolute z-50 w-full mt-1 bg-white border border-gray-200 rounded-md shadow-lg max-h-60 overflow-y-auto">
          {options.map((option) => (
            <div
              key={option}
              className="flex items-center px-3 py-2 hover:bg-gray-50 cursor-pointer"
              onClick={() => handleToggle(option)}
            >
              <div className="flex items-center space-x-2 flex-1">
                <div className={cn(
                  "w-4 h-4 border border-gray-300 rounded flex items-center justify-center",
                  value.includes(option) && "bg-gray-900 border-gray-900"
                )}>
                  {value.includes(option) && (
                    <Check className="h-3 w-3 text-white" />
                  )}
                </div>
                <span className="text-sm text-gray-900">{option}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
