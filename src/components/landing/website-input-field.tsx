"use client";

import React, { useState, useEffect } from "react";
import { Globe } from "lucide-react";
import Image from "next/image";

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
    if (!value || value.length < 5) {
      setFaviconUrl(null);
      setFaviconError(false);
      return;
    }

    // Debounce the favicon fetch
    const timeoutId = setTimeout(() => {
      try {
        // Normalize the URL
        let normalizedUrl = value.trim().toLowerCase();
        
        // Remove http:// or https:// if present
        normalizedUrl = normalizedUrl.replace(/^https?:\/\//, '');
        
        // Remove trailing slash
        normalizedUrl = normalizedUrl.replace(/\/$/, '');
        
        // Extract domain (remove path if any)
        const domain = normalizedUrl.split('/')[0];
        
        // Common TLDs for validation
        const commonTLDs = [
          'com', 'org', 'net', 'edu', 'gov', 'mil', 'int',
          'io', 'co', 'ai', 'app', 'dev', 'tech', 'online',
          'us', 'uk', 'ca', 'au', 'de', 'fr', 'it', 'es', 'nl', 'jp', 'cn', 'br', 'in', 'ru',
          'info', 'biz', 'name', 'pro', 'tel', 'mobi', 'asia', 'cat', 'jobs', 'travel',
          'xxx', 'xyz', 'top', 'site', 'club', 'shop', 'store', 'blog', 'news', 'media'
        ];
        
        // Strict domain validation
        const parts = domain.split('.');
        const tld = parts[parts.length - 1];
        
        const isValidDomain = 
          domain &&
          parts.length >= 2 && // At least domain.tld
          parts.every(part => part.length > 0) && // No empty parts
          tld.length >= 2 && // TLD has at least 2 chars
          !domain.startsWith('.') && // Doesn't start with dot
          !domain.endsWith('.') && // Doesn't end with dot
          /^[a-z0-9.-]+$/.test(domain) && // Only valid domain characters
          commonTLDs.includes(tld); // TLD must be in common list
        
        if (!isValidDomain) {
          setFaviconUrl(null);
          setFaviconError(false);
          return;
        }
        
        // Use Google's favicon service
        const favicon = `https://www.google.com/s2/favicons?domain=${domain}&sz=64`;
        
        setFaviconUrl(favicon);
        setFaviconError(false);
      } catch {
        setFaviconUrl(null);
        setFaviconError(false);
      }
    }, 700); // 700ms debounce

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
