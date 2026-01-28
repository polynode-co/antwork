"use client";

import React, { useState, useEffect } from "react";
import { Globe } from "lucide-react";
import Image from "next/image";
import { extractDomain, isValidDomainFormat } from "@/lib/website-validation";

interface WebsiteInputFieldProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  showHttpsPrefix?: boolean;
}

export default function WebsiteInputField({
  value,
  onChange,
  placeholder = "website.com",
  className = "",
  showHttpsPrefix = false
}: WebsiteInputFieldProps) {
  const [faviconUrl, setFaviconUrl] = useState<string | null>(null);
  const [faviconError, setFaviconError] = useState(false);

  // Fetch favicon when website URL changes
  useEffect(() => {
    if (!value || value.length < 4) {
      setFaviconUrl(null);
      setFaviconError(false);
      return;
    }

    // Debounce the favicon fetch
    const timeoutId = setTimeout(() => {
      try {
        const domain = extractDomain(value);

        if (!domain || !isValidDomainFormat(domain)) {
          setFaviconUrl(null);
          setFaviconError(false);
          return;
        }

        // Use Google's favicon service - works for any valid domain
        const favicon = `https://www.google.com/s2/favicons?domain=${domain}&sz=64`;

        setFaviconUrl(favicon);
        setFaviconError(false);
      } catch {
        setFaviconUrl(null);
        setFaviconError(false);
      }
    }, 500); // 500ms debounce

    return () => clearTimeout(timeoutId);
  }, [value]);

  return (
    <div className="relative w-full">
      {/* Icon on the left */}
      <div className={`absolute ${showHttpsPrefix ? 'left-3 sm:left-4' : 'left-3 sm:left-4'} top-1/2 -translate-y-1/2 pointer-events-none z-10`}>
        {faviconUrl && !faviconError ? (
          <div className="w-5 h-5 sm:w-6 sm:h-6 relative flex items-center justify-center">
            <Image
              src={faviconUrl}
              alt="Website favicon"
              width={24}
              height={24}
              className="w-full h-full object-contain"
              onError={() => {
                setFaviconError(true);
                setFaviconUrl(null);
              }}
              unoptimized
            />
          </div>
        ) : (
          <Globe className={`w-5 h-5 sm:w-6 sm:h-6 ${showHttpsPrefix ? 'text-palette-orange' : 'text-gray-400'}`} />
        )}
      </div>
      
      {/* https:// prefix (optional) */}
      {showHttpsPrefix && (
        <div className="absolute left-12 top-1/2 -translate-y-1/2 flex items-center pointer-events-none z-10">
          <span className="text-sm font-medium text-gray-500">
            https://
          </span>
        </div>
      )}
      
      <input
        type="text"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={className}
      />
    </div>
  );
}
