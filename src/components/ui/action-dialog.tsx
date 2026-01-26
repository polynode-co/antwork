"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "./dialog";
import { Button } from "./button";
import { Input } from "./input";
import { Textarea } from "./textarea";
import { Label } from "./label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select";
import { ChipInput } from "./chip-input";
import { MultiSelect } from "./multi-select";
import { PlatformSelector } from "@/components/forms/shared/platform-selector";
import { MediaUpload, MediaFile } from "./media-upload";
import Image from "next/image";
import { Loader2 } from "lucide-react";

export interface FormField {
  name: string;
  label: string;
  type: 'text' | 'textarea' | 'select' | 'email' | 'chips' | 'multi-select' | 'date' | 'time' | 'platform-selector' | 'file' | 'media-upload' | 'custom';
  placeholder?: string;
  required?: boolean;
  maxLength?: number;
  options?: { value: string; label: string }[];
  multiSelectOptions?: string[];
  rows?: number;
  validate?: (value: string) => Promise<string | null> | string | null;
  defaultValue?: string;
  defaultChips?: string[];
  availablePlatforms?: string[];
  accept?: string; // For file inputs
  currentFileUrl?: string; // For showing existing file
  helpText?: string; // Help text shown below the field
  customRender?: () => React.ReactNode; // For custom field rendering
  maxFiles?: number; // For media-upload: maximum number of files
  maxFileSize?: number; // For media-upload: maximum file size in MB
  acceptedTypes?: string[]; // For media-upload: accepted MIME types
}

export interface ActionDialogProps {
  trigger: React.ReactNode;
  title: string;
  description: string;
  fields: FormField[];
  onSubmit: (data: Record<string, string>, files?: Record<string, File | null>, mediaData?: Record<string, MediaFile[]>) => void;
  submitLabel?: string;
  cancelLabel?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  footer?: (props: { handleSubmit: () => void; canSubmit: boolean; isLoading: boolean; setDialogOpen: (open: boolean) => void }) => React.ReactNode;
}

export function ActionDialog({
  trigger,
  title,
  description,
  fields,
  onSubmit,
  submitLabel,
  cancelLabel,
  open,
  onOpenChange,
  className,
  footer
}: ActionDialogProps) {
  const t = useTranslations('common');
  const defaultSubmitLabel = submitLabel || t('submit');
  const defaultCancelLabel = cancelLabel || t('cancel');
  const [isOpen, setIsOpen] = React.useState(false);
  const [formData, setFormData] = React.useState<Record<string, string>>({});
  const [chipData, setChipData] = React.useState<Record<string, string[]>>({});
  const [fileData, setFileData] = React.useState<Record<string, File | null>>({});
  const [mediaData, setMediaData] = React.useState<Record<string, MediaFile[]>>({});
  const [isLoading, setIsLoading] = React.useState(false);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});

  const isControlled = open !== undefined && onOpenChange !== undefined;
  const dialogOpen = isControlled ? open : isOpen;
  const setDialogOpen = isControlled ? onOpenChange : setIsOpen;

  // Initialize form data when dialog opens
  React.useEffect(() => {
    if (dialogOpen) {
      const initialData: Record<string, string> = {};
      const initialChipData: Record<string, string[]> = {};
      const initialMediaData: Record<string, MediaFile[]> = {};
      fields.forEach(field => {
        if (field.type === 'chips' || field.type === 'multi-select' || field.type === 'platform-selector') {
          initialChipData[field.name] = field.defaultChips || [];
        } else if (field.type === 'media-upload') {
          initialMediaData[field.name] = [];
        } else {
          initialData[field.name] = field.defaultValue || '';
        }
      });
      setFormData(initialData);
      setChipData(initialChipData);
      setMediaData(initialMediaData);
      setFieldErrors({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dialogOpen]); // Intentionally excluding 'fields' to prevent form reset on re-renders

  const handleInputChange = async (name: string, value: string) => {
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));

    // Clear existing error for this field
    setFieldErrors(prev => ({
      ...prev,
      [name]: ''
    }));

    // Run validation if available
    const field = fields.find(f => f.name === name);
    if (field?.validate && value.trim()) {
      try {
        const error = await field.validate(value);
        if (error) {
          setFieldErrors(prev => ({
            ...prev,
            [name]: error
          }));
        }
      } catch (error) {
        console.error('Validation error:', error);
      }
    }
  };

  const handleSubmit = async () => {
    setIsLoading(true);
    
    try {
      // Combine regular form data with chip data (convert chips to comma-separated strings)
      const combinedData: Record<string, string> = { ...formData };
      Object.entries(chipData).forEach(([key, chips]) => {
        combinedData[key] = chips.join(', ');
      });
      
      await onSubmit(combinedData, fileData, mediaData);
      
      // Reset form data
      const resetData: Record<string, string> = {};
      const resetChipData: Record<string, string[]> = {};
      const resetMediaData: Record<string, MediaFile[]> = {};
      fields.forEach(field => {
        if (field.type === 'chips' || field.type === 'multi-select' || field.type === 'platform-selector') {
          resetChipData[field.name] = [];
        } else if (field.type === 'media-upload') {
          resetMediaData[field.name] = [];
        } else {
          resetData[field.name] = '';
        }
      });
      setFormData(resetData);
      setChipData(resetChipData);
      setFileData({});
      setMediaData(resetMediaData);
      
      // Close dialog
      setDialogOpen(false);
    } catch (error) {
      console.error('Form submission error:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const canSubmit = fields
    .filter(field => field.required)
    .every(field => {
      // For multi-select, chips, and platform-selector fields, check chipData
      if (field.type === 'multi-select' || field.type === 'chips' || field.type === 'platform-selector') {
        return chipData[field.name] && chipData[field.name].length > 0;
      }
      // For media-upload fields, check mediaData
      if (field.type === 'media-upload') {
        return mediaData[field.name] && mediaData[field.name].length > 0;
      }
      // For other fields, check formData
      return formData[field.name]?.trim();
    }) &&
    Object.values(fieldErrors).every(error => !error);

  const renderField = (field: FormField) => {
    const value = formData[field.name] || '';
    const chips = chipData[field.name] || [];

    switch (field.type) {
      case 'multi-select':
        return (
          <MultiSelect
            options={field.multiSelectOptions || []}
            value={chips}
            onChange={(newValues) => {
              setChipData(prev => ({
                ...prev,
                [field.name]: newValues
              }));
            }}
            placeholder={field.placeholder}
          />
        );
      
      case 'platform-selector':
        return (
          <PlatformSelector
            selectedPlatforms={chips}
            onSelectedPlatformsChange={(newValues) => {
              setChipData(prev => ({
                ...prev,
                [field.name]: newValues
              }));
            }}
            mode="compact"
          />
        );
      
      case 'chips':
        return (
          <ChipInput
            value={chips}
            onChange={(newChips) => {
              setChipData(prev => ({
                ...prev,
                [field.name]: newChips
              }));
            }}
            placeholder={field.placeholder}
          />
        );
      
      case 'textarea':
        return (
          <Textarea
            placeholder={field.placeholder}
            value={value}
            onChange={(e) => handleInputChange(field.name, e.target.value)}
            rows={field.rows || 3}
            className="min-h-[80px] bg-gray-50 dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 focus:!border-palette-navy/20 dark:focus:!border-palette-cream/20 focus:!ring-1 focus:!ring-palette-navy/20 dark:focus:!ring-palette-cream/20 placeholder:text-gray-400 dark:placeholder:text-palette-cream/40 resize-none text-palette-navy dark:text-palette-cream"
            style={{
              height: 'auto',
              minHeight: '80px',
              maxHeight: '400px',
              overflow: 'hidden'
            }}
            onInput={(e) => {
              const target = e.target as HTMLTextAreaElement
              target.style.height = 'auto'
              target.style.height = Math.min(target.scrollHeight, 400) + 'px'
            }}
          />
        );
      
      case 'select':
        return (
          <Select value={value} onValueChange={(val) => handleInputChange(field.name, val)}>
            <SelectTrigger className="bg-gray-100 dark:bg-palette-dark-lighter border-palette-navy/20 dark:border-palette-cream/10 focus:!border-palette-navy/20 dark:focus:!border-palette-cream/20 focus:!ring-1 focus:!ring-palette-navy/20 dark:focus:!ring-palette-cream/20 data-[placeholder]:text-palette-navy/40 dark:data-[placeholder]:text-palette-cream/40 text-palette-navy dark:text-palette-cream">
              <SelectValue placeholder={field.placeholder} />
            </SelectTrigger>
            <SelectContent className="bg-gray-100 dark:bg-palette-dark-lighter border border-palette-navy/20 dark:border-palette-cream/10 shadow-lg">
              {field.options?.map(option => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        );
      
      case 'email':
        return (
          <Input
            type="email"
            placeholder={field.placeholder}
            value={value}
            className="bg-gray-100 dark:bg-palette-dark-lighter border-palette-navy/20 dark:border-palette-cream/10 focus:!border-palette-navy/20 dark:focus:!border-palette-cream/20 focus:!ring-1 focus:!ring-palette-navy/20 dark:focus:!ring-palette-cream/20 placeholder:text-palette-navy/40 dark:placeholder:text-palette-cream/40 text-palette-navy dark:text-palette-cream"
            onChange={(e) => {
              const newValue = field.maxLength 
                ? e.target.value.slice(0, field.maxLength)
                : e.target.value;
              handleInputChange(field.name, newValue);
            }}
            maxLength={field.maxLength}
          />
        );
      
      case 'date':
        return (
          <Input
            type="date"
            placeholder={field.placeholder}
            value={value}
            className="bg-gray-100 dark:bg-palette-dark-lighter border-palette-navy/20 dark:border-palette-cream/10 focus:!border-palette-navy/20 dark:focus:!border-palette-cream/20 focus:!ring-1 focus:!ring-palette-navy/20 dark:focus:!ring-palette-cream/20 text-palette-navy dark:text-palette-cream"
            onChange={(e) => handleInputChange(field.name, e.target.value)}
          />
        );
      
      case 'time':
        return (
          <Input
            type="time"
            placeholder={field.placeholder}
            value={value}
            className="bg-gray-100 dark:bg-palette-dark-lighter border-palette-navy/20 dark:border-palette-cream/10 focus:!border-palette-navy/20 dark:focus:!border-palette-cream/20 focus:!ring-1 focus:!ring-palette-navy/20 dark:focus:!ring-palette-cream/20 text-palette-navy dark:text-palette-cream"
            onChange={(e) => handleInputChange(field.name, e.target.value)}
          />
        );
      
      case 'file':
        return (
          <div className="space-y-2">
            {field.currentFileUrl && !fileData[field.name] && (
              <div className="flex items-center gap-2 p-2 bg-white/50 dark:bg-palette-dark-lighter/50 rounded border border-palette-navy/10 dark:border-palette-cream/10">
                <Image 
                  src={field.currentFileUrl} 
                  alt="Current logo" 
                  width={40} 
                  height={40}
                  className="rounded object-cover"
                />
                <span className="text-sm text-muted-foreground">Current logo</span>
              </div>
            )}
            <Input
              type="file"
              accept={field.accept || 'image/*'}
              className="bg-gray-100 dark:bg-palette-dark-lighter border-palette-navy/20 dark:border-palette-cream/10 focus:!border-palette-navy/20 dark:focus:!border-palette-cream/20 focus:!ring-1 focus:!ring-palette-navy/20 dark:focus:!ring-palette-cream/20 text-palette-navy dark:text-palette-cream"
              onChange={(e) => {
                const file = e.target.files?.[0] || null;
                setFileData(prev => ({
                  ...prev,
                  [field.name]: file
                }));
                // Store file name in formData for submission
                if (file) {
                  handleInputChange(field.name, file.name);
                }
              }}
            />
            {fileData[field.name] && (
              <div className="text-xs text-muted-foreground">
                Selected: {fileData[field.name]?.name}
              </div>
            )}
          </div>
        );
      
      case 'media-upload':
        return (
          <MediaUpload
            value={mediaData[field.name] || []}
            onChange={(files) => {
              setMediaData(prev => ({
                ...prev,
                [field.name]: files
              }));
            }}
            maxFiles={field.maxFiles || 4}
            maxFileSize={field.maxFileSize || 10}
            acceptedTypes={field.acceptedTypes || ['image/*', 'video/*']}
            disabled={isLoading}
          />
        );
      
      case 'custom':
        return field.customRender ? field.customRender() : null;
      
      default: // text
        return (
          <Input
            placeholder={field.placeholder}
            value={value}
            className="bg-gray-100 dark:bg-palette-dark-lighter border-palette-navy/20 dark:border-palette-cream/10 focus:!border-palette-navy/20 dark:focus:!border-palette-cream/20 focus:!ring-1 focus:!ring-palette-navy/20 dark:focus:!ring-palette-cream/20 placeholder:text-palette-navy/40 dark:placeholder:text-palette-cream/40 text-palette-navy dark:text-palette-cream"
            onChange={(e) => {
              const newValue = field.maxLength 
                ? e.target.value.slice(0, field.maxLength)
                : e.target.value;
              handleInputChange(field.name, newValue);
            }}
            maxLength={field.maxLength}
          />
        );
    }
  };

  return (
    <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
      {trigger && (
        <DialogTrigger asChild>
          {trigger}
        </DialogTrigger>
      )}
      <DialogContent className={`max-h-[90vh] flex flex-col ${className}`}>
        <DialogHeader className="flex-shrink-0">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        
        <div className="flex-1 overflow-y-auto pr-2 -mr-2">
          <div className="space-y-6 pb-4">
            {fields.map(field => (
              <div key={field.name} className="space-y-2">
                <Label htmlFor={field.name} className="text-sm font-medium text-palette-navy dark:text-palette-cream">
                  {field.label}
                  {field.required && <span className="text-destructive ml-1">*</span>}
                </Label>
                {renderField(field)}
                {field.helpText && !fieldErrors[field.name] && (
                  <div className="text-xs text-palette-navy/60 dark:text-palette-cream/60 italic">
                    {field.helpText}
                  </div>
                )}
                {fieldErrors[field.name] && (
                  <div className="text-xs text-destructive">
                    {fieldErrors[field.name]}
                  </div>
                )}
                {field.maxLength && field.type !== 'textarea' && (
                  <div className="text-xs text-palette-navy/60 dark:text-palette-cream/60">
                    {(formData[field.name] || '').length}/{field.maxLength} {t('characters')}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
        
        <div className="flex justify-end gap-3 pt-4 flex-shrink-0 -mx-6 px-6 -mb-6 pb-6 bg-white dark:bg-palette-dark">
          {footer ? (
            footer({ handleSubmit, canSubmit, isLoading, setDialogOpen })
          ) : (
            <>
            <Button 
              type="button"
              variant="outline" 
              onClick={() => setDialogOpen(false)} 
              className="bg-gray-100 dark:bg-palette-dark-lighter border-palette-navy/20 dark:border-palette-cream/10 text-palette-navy dark:text-palette-cream hover:bg-white/80 dark:hover:bg-palette-dark-lighter/80 px-6"
              disabled={isLoading}
            >
              {defaultCancelLabel}
            </Button>
            <Button 
              type="button"
              onClick={handleSubmit} 
              className="bg-palette-navy text-white hover:bg-palette-navy/90 gap-2 px-6"
              disabled={!canSubmit || isLoading}
            >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {t('submitting')}
                  </>
                ) : (
                  defaultSubmitLabel
                )}
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
} 