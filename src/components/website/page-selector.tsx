'use client';

import React, { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { ChevronRight, ChevronDown, Sparkles } from 'lucide-react';

interface PageData {
  url: string;
  title?: string;
  description?: string;
}

interface PageSelectorProps {
  pages: PageData[];
  selectedPages: Set<string>;
  onTogglePage: (url: string) => void;
  onSelectAll: () => void;
  onDeselectAll: () => void;
  maxPages?: number;
  variant?: 'onboarding' | 'brand-dna';
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  // Brand DNA specific props
  onRefresh?: () => void;
  isRefreshing?: boolean;
  onSave?: () => void;
  isSaving?: boolean;
  showActions?: boolean; // Show refresh and save buttons
  onAISelect?: () => void; // AI selection handler
}

interface TreeNode {
  name: string;
  path: string;
  url?: string;
  title?: string;
  description?: string;
  children: Map<string, TreeNode>;
  isLeaf: boolean;
}

export function PageSelector({
  pages,
  selectedPages,
  onTogglePage,
  onSelectAll,
  onDeselectAll,
  maxPages = 20,
  variant = 'brand-dna',
  isLoading = false,
  error = null,
  onRetry,
  onRefresh,
  isRefreshing = false,
  onSave,
  isSaving = false,
  showActions = false,
  onAISelect,
}: PageSelectorProps) {
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());

  // Expand root domain nodes by default when pages change
  useEffect(() => {
    if (pages.length > 0) {
      const rootDomainPaths = new Set<string>();
      pages.forEach(page => {
        try {
          const url = new URL(page.url);
          rootDomainPaths.add(url.origin);
        } catch (error) {
          console.error('Error parsing URL:', page.url, error);
        }
      });
      setExpandedNodes(rootDomainPaths);
    }
  }, [pages]);

  const toggleNodeExpanded = (path: string) => {
    setExpandedNodes(prev => {
      const newSet = new Set(prev);
      if (newSet.has(path)) {
        newSet.delete(path);
      } else {
        newSet.add(path);
      }
      return newSet;
    });
  };

  const buildTree = (pages: PageData[]): TreeNode => {
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'page-selector.tsx:73',message:'H6: buildTree called',data:{pagesCount:pages.length,samplePages:pages.slice(0,3)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H6'})}).catch(()=>{});
    // #endregion
    const root: TreeNode = {
      name: 'root',
      path: '',
      children: new Map(),
      isLeaf: false,
    };

    pages.forEach(page => {
      try {
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'page-selector.tsx:86',message:'H6: Processing page',data:{pageUrl:page.url,pageTitle:page.title},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H6'})}).catch(()=>{});
        // #endregion
        const url = new URL(page.url);
        const pathParts = url.pathname.split('/').filter(Boolean);
        
        let currentNode = root;
        let currentPath = url.origin;

        // Add domain as first level if not already added
        if (!currentNode.children.has(url.host)) {
          currentNode.children.set(url.host, {
            name: url.host,
            path: url.origin,
            children: new Map(),
            isLeaf: false,
          });
        }
        currentNode = currentNode.children.get(url.host)!;

        // Handle root path (homepage)
        if (pathParts.length === 0) {
          currentNode.url = page.url;
          currentNode.title = page.title;
          currentNode.description = page.description;
          return;
        }

        // Build path hierarchy
        pathParts.forEach((part, index) => {
          currentPath += '/' + part;
          const isLast = index === pathParts.length - 1;

          if (!currentNode.children.has(part)) {
            currentNode.children.set(part, {
              name: part,
              path: currentPath,
              children: new Map(),
              isLeaf: false,
            });
          }

          currentNode = currentNode.children.get(part)!;

          if (isLast) {
            currentNode.url = page.url;
            currentNode.title = page.title;
            currentNode.description = page.description;
            currentNode.isLeaf = true;
          }
        });
      } catch (error) {
        console.error('Error parsing URL:', page.url, error);
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'page-selector.tsx:132',message:'H6: ERROR parsing URL',data:{pageUrl:page.url,error:error instanceof Error?error.message:String(error)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H6'})}).catch(()=>{});
        // #endregion
      }
    });

    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'page-selector.tsx:138',message:'H6: buildTree completed',data:{rootChildrenCount:root.children.size,rootChildrenKeys:Array.from(root.children.keys())},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H6'})}).catch(()=>{});
    // #endregion
    return root;
  };

  const TreeNodeComponent = ({ 
    node, 
    depth = 0, 
    isLastChild = false 
  }: { 
    node: TreeNode; 
    depth?: number; 
    isLastChild?: boolean 
  }) => {
    const isExpanded = expandedNodes.has(node.path);
    const hasChildren = node.children.size > 0;
    const isSelected = node.url ? selectedPages.has(node.url) : false;
    const isDisabled = !!(node.url && !isSelected && selectedPages.size >= maxPages);

    const handleFolderClick = () => {
      if (hasChildren) {
        toggleNodeExpanded(node.path);
      }
    };

    // Styling based on variant
    const bgColor = variant === 'onboarding' ? 'bg-[#222222]' : 'bg-gray-50';
    const textColor = variant === 'onboarding' ? 'text-palette-cream' : 'text-gray-900';
    const textColorMuted = variant === 'onboarding' ? 'text-palette-cream/40' : 'text-gray-500';
    const textColorSubtle = variant === 'onboarding' ? 'text-palette-cream/60' : 'text-gray-600';
    const borderColor = variant === 'onboarding' ? 'border-palette-cream/10' : 'border-gray-200';
    const hoverBg = variant === 'onboarding' ? 'hover:bg-palette-cream/5' : 'hover:bg-gray-100';
    const checkboxBorder = variant === 'onboarding' ? 'border-palette-cream/40' : 'border-gray-400';
    const checkboxHoverBorder = variant === 'onboarding' ? 'border-palette-cream/60' : 'border-gray-600';

    // Don't render root node
    if (node.name === 'root') {
      const isRootDomain = (domainName: string, allDomains: TreeNode[]): boolean => {
        const isShortest = allDomains.every(d => d.name.length >= domainName.length);
        if (isShortest) return true;
        
        const isSuffixOfOthers = allDomains.some(d => 
          d.name !== domainName && d.name.endsWith('.' + domainName)
        );
        
        const dotCount = (domainName.match(/\./g) || []).length;
        
        return (dotCount <= 1 && isSuffixOfOthers) || isShortest;
      };
      
      const allChildren = Array.from(node.children.values());
      const sortedChildren = allChildren.sort((a, b) => {
        const aIsRoot = isRootDomain(a.name, allChildren);
        const bIsRoot = isRootDomain(b.name, allChildren);
        
        if (aIsRoot && !bIsRoot) return -1;
        if (!aIsRoot && bIsRoot) return 1;
        if (a.url && !b.url) return -1;
        if (!a.url && b.url) return 1;
        if (!a.isLeaf && b.isLeaf) return -1;
        if (a.isLeaf && !b.isLeaf) return 1;
        
        return a.name.localeCompare(b.name);
      });
      
      return (
        <>
          {sortedChildren.map((child, index) => (
            <TreeNodeComponent 
              key={child.path} 
              node={child} 
              depth={0}
              isLastChild={index === sortedChildren.length - 1}
            />
          ))}
        </>
      );
    }

    return (
      <div className="relative">
        {/* Hierarchy bar */}
        {depth > 0 && (
          <>
            {!isLastChild && (
              <div 
                className={`absolute top-0 bottom-0 border-l-2 ${borderColor}`}
                style={{ left: `${(depth - 1) * 24 + 12}px` }}
              />
            )}
            <div 
              className={`absolute top-5 border-t-2 ${borderColor}`}
              style={{ 
                left: `${(depth - 1) * 24 + 12}px`,
                width: '12px'
              }}
            />
            <div 
              className={`absolute top-0 border-l-2 ${borderColor}`}
              style={{ 
                left: `${(depth - 1) * 24 + 12}px`,
                height: '20px'
              }}
            />
          </>
        )}
        
        <div
          className={`flex items-start gap-2 p-2 rounded-lg transition-all ${bgColor}`}
          style={{ marginLeft: `${depth * 24}px` }}
        >
          {/* Expand/Collapse Button */}
          {hasChildren && (
            <div 
              className={`flex-shrink-0 mt-0.5 ${textColorSubtle} cursor-pointer`}
              onClick={(e) => {
                e.stopPropagation();
                handleFolderClick();
              }}
            >
              {isExpanded ? (
                <ChevronDown className="w-4 h-4" />
              ) : (
                <ChevronRight className="w-4 h-4" />
              )}
            </div>
          )}

          {/* Content */}
          <div 
            className="flex-1 min-w-0 cursor-pointer"
            onClick={() => {
              if (hasChildren) {
                handleFolderClick();
              }
            }}
          >
            <div className="flex items-center gap-2">
              {/* Checkbox aligned with title */}
              {node.url && (
                <label 
                  className="relative flex items-center cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                  }}
                >
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={(e) => {
                      e.stopPropagation();
                      if (!isDisabled) {
                        onTogglePage(node.url!);
                      }
                    }}
                    disabled={isDisabled}
                    className="sr-only"
                  />
                  <div className={`w-3.5 h-3.5 rounded border-2 flex items-center justify-center transition-all flex-shrink-0 ${
                    isSelected
                      ? 'bg-palette-orange border-palette-orange'
                      : isDisabled
                      ? `${checkboxBorder} ${bgColor} opacity-50 cursor-not-allowed`
                      : `${checkboxBorder} ${bgColor} ${hoverBg} hover:${checkboxHoverBorder}`
                  }`}>
                    {isSelected && (
                      <svg className="w-2.5 h-2.5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                  </div>
                </label>
              )}
              <p className={`text-sm font-medium truncate ${
                node.isLeaf ? textColor : `${textColor} opacity-80`
              }`}>
                {node.name}
              </p>
            </div>
            {node.url && (
              <p className={`${textColorMuted} text-xs break-all mt-0.5`}>
                {node.url}
              </p>
            )}
          </div>
        </div>

        {/* Children */}
        {hasChildren && isExpanded && (
          <div className="mt-1 space-y-1">
            {Array.from(node.children.values())
              .sort((a, b) => {
                if (a.url && !b.url) return -1;
                if (!a.url && b.url) return 1;
                if (!a.isLeaf && b.isLeaf) return -1;
                if (a.isLeaf && !b.isLeaf) return 1;
                return a.name.localeCompare(b.name);
              })
              .map((child, index, array) => (
                <TreeNodeComponent 
                  key={child.path} 
                  node={child} 
                  depth={depth + 1}
                  isLastChild={index === array.length - 1}
                />
              ))}
          </div>
        )}
      </div>
    );
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-12">
        <div className={`animate-spin rounded-full h-12 w-12 border-b-2 ${
          variant === 'onboarding' ? 'border-palette-orange' : 'border-palette-navy'
        } mb-4`}></div>
        <p className={variant === 'onboarding' ? 'text-palette-cream/70' : 'text-gray-600'}>
          Loading pages from your website...
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className={`${
        variant === 'onboarding' ? 'bg-red-50 border-red-200' : 'bg-red-50 border-red-200'
      } border-2 rounded-xl p-6 text-center`}>
        <div className="w-12 h-12 text-red-500 mx-auto mb-3">⚠</div>
        <p className="text-red-700 font-medium">{error}</p>
        {onRetry && (
          <Button
            onClick={onRetry}
            className="mt-4 bg-red-500 hover:bg-red-600 text-white"
          >
            Try Again
          </Button>
        )}
      </div>
    );
  }

  if (pages.length === 0) {
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'page-selector.tsx:378',message:'H6: PageSelector showing No pages found',data:{pagesLength:pages.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H6'})}).catch(()=>{});
    // #endregion
    const emptyBgColor = variant === 'onboarding' ? 'bg-[#222222]' : 'bg-white';
    const emptyBorderColor = variant === 'onboarding' ? 'border-palette-cream/10' : 'border-gray-200';
    const emptyTextColor = variant === 'onboarding' ? 'text-palette-cream/70' : 'text-gray-600';
    return (
      <div className={`text-center py-12 ${emptyBgColor} ${variant === 'onboarding' ? '' : 'border'} ${emptyBorderColor} rounded-lg`}>
        <p className={emptyTextColor}>No pages found</p>
      </div>
    );
  }

  const listBgColor = variant === 'onboarding' ? 'bg-[#222222]' : 'bg-white';
  const listBorderColor = variant === 'onboarding' ? 'border-palette-cream/10' : 'border-gray-200';
  const listTextColor = variant === 'onboarding' ? 'text-palette-cream' : 'text-gray-900';
  const listTextColorMuted = variant === 'onboarding' ? 'text-palette-cream/60' : 'text-gray-600';
  const buttonVariant = variant === 'onboarding' ? 'ghost' : 'outline';
  const buttonClass = variant === 'onboarding' 
    ? 'text-palette-cream hover:bg-palette-cream/10'
    : 'text-gray-700 hover:bg-gray-100';

  // #region agent log
  fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'page-selector.tsx:398',message:'H6: PageSelector rendering main UI',data:{pagesLength:pages.length,selectedPagesSize:selectedPages.size,variant},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H6'})}).catch(()=>{});
  // #endregion

  return (
    <div className="flex flex-col flex-1 min-h-0 space-y-4">
      <div className={`flex items-center justify-between ${listBgColor} ${variant === 'onboarding' ? '' : 'border'} ${listBorderColor} rounded-lg p-4 flex-shrink-0`}>
        <div>
          <p className={`${listTextColor} font-medium`}>
            {selectedPages.size} of {Math.min(pages.length, maxPages)} pages selected
          </p>
          <p className={`${listTextColorMuted} text-sm`}>
            Select up to {maxPages} pages to include in your brand knowledge
          </p>
        </div>
        <div className="flex gap-2">
          {showActions && onRefresh && (
            <Button
              variant={buttonVariant}
              size="sm"
              onClick={onRefresh}
              disabled={isRefreshing}
              className={buttonClass}
            >
              {isRefreshing ? 'Refreshing...' : 'Refresh Pages'}
            </Button>
          )}
          {showActions && onSave && (
            <Button
              variant={buttonVariant}
              size="sm"
              onClick={onSave}
              disabled={isSaving}
              className={buttonClass}
            >
              {isSaving ? 'Saving...' : 'Save Changes'}
            </Button>
          )}
          {onAISelect && (
            <Button
              size="sm"
              onClick={onAISelect}
              className="bg-palette-orange text-white hover:bg-palette-orange/90"
            >
              <Sparkles className="w-4 h-4 mr-1.5" />
              Let AI Select Best Pages
            </Button>
          )}
          <Button
            variant={buttonVariant}
            size="sm"
            onClick={onSelectAll}
            className={buttonClass}
          >
            Select First {maxPages}
          </Button>
          <Button
            variant={buttonVariant}
            size="sm"
            onClick={onDeselectAll}
            className={buttonClass}
          >
            Deselect All
          </Button>
        </div>
      </div>

      <div className={`flex-1 overflow-y-auto space-y-1 ${listBgColor} ${variant === 'onboarding' ? '' : 'border'} ${listBorderColor} rounded-lg p-4 min-h-0`}>
        <TreeNodeComponent node={buildTree(pages)} />
      </div>
    </div>
  );
}

