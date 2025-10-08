"use client";

import * as React from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "./dialog";
import { Button } from "./button";
import { Input } from "./input";
import { Textarea } from "./textarea";
import { Label } from "./label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select";
import { ChipInput } from "./chip-input";
import { MultiSelect } from "./multi-select";

export interface FormField {
  name: string;
  label: string;
  type: 'text' | 'textarea' | 'select' | 'email' | 'chips' | 'multi-select' | 'date' | 'time';
  placeholder?: string;
  required?: boolean;
  maxLength?: number;
  options?: { value: string; label: string }[];
  multiSelectOptions?: string[];
  rows?: number;
  validate?: (value: string) => Promise<string | null> | string | null;
  defaultValue?: string;
  defaultChips?: string[];
}

export interface ActionDialogProps {
  trigger: React.ReactNode;
  title: string;
  description: string;
  fields: FormField[];
  onSubmit: (data: Record<string, string>) => void;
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
  submitLabel = "Submit",
  cancelLabel = "Cancel",
  open,
  onOpenChange,
  className,
  footer
}: ActionDialogProps) {
  const [isOpen, setIsOpen] = React.useState(false);
  const [formData, setFormData] = React.useState<Record<string, string>>({});
  const [chipData, setChipData] = React.useState<Record<string, string[]>>({});
  const [isLoading, setIsLoading] = React.useState(false);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});

  const isControlled = open !== undefined && onOpenChange !== undefined;
  const dialogOpen = isControlled ? open : isOpen;
  const setDialogOpen = isControlled ? onOpenChange : setIsOpen;

  // Initialize form data when dialog opens or fields change
  React.useEffect(() => {
    if (dialogOpen) {
      const initialData: Record<string, string> = {};
      const initialChipData: Record<string, string[]> = {};
      fields.forEach(field => {
        if (field.type === 'chips' || field.type === 'multi-select') {
          initialChipData[field.name] = field.defaultChips || [];
        } else {
          initialData[field.name] = field.defaultValue || '';
        }
      });
      setFormData(initialData);
      setChipData(initialChipData);
      setFieldErrors({});
    }
  }, [fields, dialogOpen]);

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
      
      await onSubmit(combinedData);
      
      // Reset form data
      const resetData: Record<string, string> = {};
      const resetChipData: Record<string, string[]> = {};
      fields.forEach(field => {
        if (field.type === 'chips' || field.type === 'multi-select') {
          resetChipData[field.name] = [];
        } else {
          resetData[field.name] = '';
        }
      });
      setFormData(resetData);
      setChipData(resetChipData);
      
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
      // For multi-select and chips fields, check chipData
      if (field.type === 'multi-select' || field.type === 'chips') {
        return chipData[field.name] && chipData[field.name].length > 0;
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
            className="min-h-[80px] bg-gray-50 border-gray-200 focus:!border-transparent focus:!ring-0 focus:!shadow-[0_0_0_4px_rgba(0,0,0,0.15)] focus:outline-none focus-visible:!border-transparent focus-visible:!ring-0 focus-visible:!shadow-[0_0_0_4px_rgba(0,0,0,0.15)] placeholder:text-gray-400"
          />
        );
      
      case 'select':
        return (
          <Select value={value} onValueChange={(val) => handleInputChange(field.name, val)}>
            <SelectTrigger className="bg-gray-50 border-gray-200 focus:!border-transparent focus:!ring-0 focus:!shadow-[0_0_0_4px_rgba(0,0,0,0.15)] focus:outline-none focus-visible:!border-transparent focus-visible:!ring-0 focus-visible:!shadow-[0_0_0_4px_rgba(0,0,0,0.15)] data-[placeholder]:text-gray-400">
              <SelectValue placeholder={field.placeholder} />
            </SelectTrigger>
            <SelectContent className="bg-white border border-gray-200 shadow-lg">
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
            className="bg-gray-50 border-gray-200 focus:!border-transparent focus:!ring-0 focus:!shadow-[0_0_0_4px_rgba(0,0,0,0.15)] focus:outline-none focus-visible:!border-transparent focus-visible:!ring-0 focus-visible:!shadow-[0_0_0_4px_rgba(0,0,0,0.15)] placeholder:text-gray-400"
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
            className="bg-gray-50 border-gray-200 focus:!border-transparent focus:!ring-0 focus:!shadow-[0_0_0_4px_rgba(0,0,0,0.15)] focus:outline-none focus-visible:!border-transparent focus-visible:!ring-0 focus-visible:!shadow-[0_0_0_4px_rgba(0,0,0,0.15)]"
            onChange={(e) => handleInputChange(field.name, e.target.value)}
          />
        );
      
      case 'time':
        return (
          <Input
            type="time"
            placeholder={field.placeholder}
            value={value}
            className="bg-gray-50 border-gray-200 focus:!border-transparent focus:!ring-0 focus:!shadow-[0_0_0_4px_rgba(0,0,0,0.15)] focus:outline-none focus-visible:!border-transparent focus-visible:!ring-0 focus-visible:!shadow-[0_0_0_4px_rgba(0,0,0,0.15)]"
            onChange={(e) => handleInputChange(field.name, e.target.value)}
          />
        );
      
      default: // text
        return (
          <Input
            placeholder={field.placeholder}
            value={value}
            className="bg-gray-50 border-gray-200 focus:!border-transparent focus:!ring-0 focus:!shadow-[0_0_0_4px_rgba(0,0,0,0.15)] focus:outline-none focus-visible:!border-transparent focus-visible:!ring-0 focus-visible:!shadow-[0_0_0_4px_rgba(0,0,0,0.15)] placeholder:text-gray-400"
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
                <Label htmlFor={field.name} className="text-sm font-medium text-gray-900">
                  {field.label}
                  {field.required && <span className="text-red-500 ml-1">*</span>}
                </Label>
                {renderField(field)}
                {fieldErrors[field.name] && (
                  <div className="text-xs text-red-600">
                    {fieldErrors[field.name]}
                  </div>
                )}
                {field.maxLength && field.type !== 'textarea' && (
                  <div className="text-xs text-gray-500">
                    {(formData[field.name] || '').length}/{field.maxLength} characters
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
        
        <div className="flex gap-3 pt-4 flex-shrink-0 -mx-6 px-6 -mb-6 pb-6 bg-white">
          {footer ? (
            footer({ handleSubmit, canSubmit, isLoading, setDialogOpen })
          ) : (
            <>
              <Button 
                type="button"
                variant="outline" 
                onClick={() => setDialogOpen(false)} 
                className="flex-1 bg-white border-gray-200 text-gray-700 hover:bg-gray-50"
                disabled={isLoading}
              >
                {cancelLabel}
              </Button>
              <Button 
                type="button"
                onClick={handleSubmit} 
                className="flex-1 bg-gray-900 text-white hover:bg-gray-800 gap-2"
                disabled={!canSubmit || isLoading}
              >
                {isLoading ? "Submitting..." : submitLabel}
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
} 