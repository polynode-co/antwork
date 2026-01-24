"use client";

import React, { useState, useRef } from 'react';
import { Button } from './button';
import { Label } from './label';
import { Card } from './card';
import { Upload, Image as ImageIcon, FileText, Trash2, File } from 'lucide-react';
import Image from 'next/image';
import { toast } from 'sonner';

export interface MediaFile {
  file: File;
  preview: string;
  type: 'image' | 'video' | 'pdf' | 'other';
  firebaseUrl?: string; // Optional Firebase Storage URL if already uploaded
}

interface MediaUploadProps {
  value?: MediaFile[];
  onChange: (files: MediaFile[]) => void;
  maxFiles?: number;
  maxFileSize?: number; // in MB
  acceptedTypes?: string[];
  disabled?: boolean;
}

export function MediaUpload({
  value = [],
  onChange,
  maxFiles = 4,
  maxFileSize = 10,
  acceptedTypes = ['image/*', 'video/*'],
  disabled = false
}: MediaUploadProps) {
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFiles = (files: FileList | null) => {
    if (!files) return;

    const newFiles: MediaFile[] = [];
    const errors: string[] = [];

    Array.from(files).forEach((file) => {
      // Check file count
      if (value.length + newFiles.length >= maxFiles) {
        errors.push(`Maximum ${maxFiles} files allowed`);
        return;
      }

      // Reject SVG files
      if (file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')) {
        errors.push(`${file.name}: SVG files are not allowed`);
        return;
      }
      // Reject WebP files
      if (file.type === 'image/webp' || file.name.toLowerCase().endsWith('.webp')) {
        errors.push(`${file.name}: WebP files are not allowed`);
        return;
      }

      // Check file size
      if (file.size > maxFileSize * 1024 * 1024) {
        errors.push(`${file.name} is too large (max ${maxFileSize}MB)`);
        return;
      }

      // Check file type
      const isValidType = acceptedTypes.some(type => {
        if (type.endsWith('/*')) {
          return file.type.startsWith(type.slice(0, -1));
        }
        return file.type === type;
      });

      if (!isValidType) {
        errors.push(`${file.name} is not a supported file type`);
        return;
      }

      // Create preview URL
      const preview = URL.createObjectURL(file);
      
      // Determine file type
      let type: 'image' | 'video' | 'pdf' | 'other' = 'other';
      if (file.type.startsWith('image/')) {
        type = 'image';
      } else if (file.type.startsWith('video/')) {
        type = 'video';
      } else if (file.type === 'application/pdf') {
        type = 'pdf';
      }

      newFiles.push({
        file,
        preview,
        type
      });
    });

    if (errors.length > 0) {
      errors.forEach(error => toast.error(error));
    }

    if (newFiles.length > 0) {
      onChange([...value, ...newFiles]);
    }
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    
    if (disabled) return;
    
    handleFiles(e.dataTransfer.files);
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    handleFiles(e.target.files);
    // Reset input value to allow selecting the same file again
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const removeFile = (index: number) => {
    const fileToRemove = value[index];
    URL.revokeObjectURL(fileToRemove.preview);
    
    const newFiles = value.filter((_, i) => i !== index);
    onChange(newFiles);
  };

  const openFileDialog = () => {
    if (disabled) return;
    fileInputRef.current?.click();
  };

  // Filter out SVG and WebP from accepted types for the accept attribute
  const getAcceptString = () => {
    const filtered = acceptedTypes.filter(type => type !== 'image/svg+xml' && type !== 'image/webp')
    // Replace image/* with specific image types excluding SVG and WebP
    if (filtered.includes('image/*')) {
      const withoutWildcard = filtered.filter(type => type !== 'image/*')
      return [...withoutWildcard, 'image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/avif', 'image/apng'].join(',')
    }
    return filtered.join(',')
  };

  const getFileIcon = (type: 'image' | 'video' | 'pdf' | 'other') => {
    switch (type) {
      case 'image':
        return <ImageIcon className="w-4 h-4" />;
      case 'video':
        return <FileText className="w-4 h-4" />;
      case 'pdf':
        return <File className="w-4 h-4" />;
      default:
        return <FileText className="w-4 h-4" />;
    }
  };

  return (
    <div className="space-y-4">
      
      {/* Upload Area */}
      <div
        className={`relative border-2 border-dashed rounded-lg p-6 text-center transition-colors ${
          dragActive
            ? 'border-palette-navy dark:border-palette-navy bg-white/50 dark:bg-card/50'
            : 'border-palette-navy/20 dark:border-palette-navy/40 hover:border-palette-navy/40 dark:hover:border-palette-navy/60'
        } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
        onDragEnter={handleDrag}
        onDragLeave={handleDrag}
        onDragOver={handleDrag}
        onDrop={handleDrop}
        onClick={openFileDialog}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={getAcceptString()}
          onChange={handleFileInput}
          className="hidden"
          disabled={disabled}
        />
        
        <div className="space-y-2">
          <Upload className="w-8 h-8 mx-auto text-palette-navy/60 dark:text-palette-cream/60" />
          <div className="text-sm text-palette-navy/80 dark:text-palette-cream/80">
            <span className="font-medium">Click to upload</span> or drag and drop
          </div>
          <div className="text-xs text-palette-navy/60 dark:text-muted-foreground">
            {acceptedTypes.some(t => t.includes('pdf')) 
              ? 'Images, videos, and PDFs up to' 
              : 'Images and videos up to'} {maxFileSize}MB each
          </div>
          <div className="text-xs text-palette-navy/60 dark:text-muted-foreground">
            Maximum {maxFiles} files
          </div>
        </div>
      </div>

      {/* File List */}
      {value.length > 0 && (
        <div className="space-y-2">
          <Label className="text-sm font-medium text-palette-cream">Selected Files ({value.length}/{maxFiles})</Label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {value.map((mediaFile, index) => (
              <Card key={index} className="p-3 bg-white dark:bg-card border border-gray-200 dark:border-border">
                <div className="flex items-center gap-3">
                  {/* Preview */}
                  <div className="flex-shrink-0">
                    {mediaFile.type === 'image' ? (
                      <Image
                        src={mediaFile.preview}
                        alt={mediaFile.file.name}
                        width={40}
                        height={40}
                        className="rounded object-cover"
                      />
                    ) : (
                      <div className="w-10 h-10 bg-white dark:bg-muted rounded flex items-center justify-center">
                        {getFileIcon(mediaFile.type)}
                      </div>
                    )}
                  </div>
                  
                  {/* File Info */}
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-palette-navy dark:text-palette-cream truncate">
                      {mediaFile.file.name}
                    </div>
                    <div className="text-xs text-palette-navy/60 dark:text-muted-foreground">
                      {(mediaFile.file.size / 1024 / 1024).toFixed(1)} MB
                    </div>
                  </div>
                  
                  {/* Remove Button */}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => removeFile(index)}
                    disabled={disabled}
                    className="h-8 w-8 p-0 text-palette-navy/60 dark:text-muted-foreground hover:text-red-500 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/20"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
