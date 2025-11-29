export const FORM_STYLES = {
  // Dialog styles - using palette colors
  dialogContent: "bg-white border-2 border-palette-navy/20",
  dialogHeader: "text-lg font-semibold text-palette-navy",
  dialogDescription: "text-sm text-palette-navy/70",
  
  // Input styles - using palette colors
  input: "bg-white border-palette-navy/20 focus:border-palette-navy/20 focus:ring-1 focus:ring-palette-navy/20",
  textarea: "bg-white border-palette-navy/20 focus:border-palette-navy/20 focus:ring-1 focus:ring-palette-navy/20",
  
  // Button styles - using palette colors (navy for better accessibility)
  primaryButton: "bg-palette-navy text-white hover:bg-palette-navy/90 gap-2",
  secondaryButton: "bg-white border-palette-navy/20 text-palette-navy hover:bg-white/80",
  destructiveButton: "bg-destructive hover:bg-destructive/90 text-white",
  ghostButton: "text-destructive hover:text-destructive/90 hover:bg-destructive/10",
  
  // Layout styles - using palette colors
  sectionDivider: "border-t border-palette-navy/20",
  formSection: "space-y-4",
  buttonGroup: "flex justify-end gap-3 pt-4",
  
  // Loading styles
  loadingSpinner: "w-6 h-6 border-2 border-palette-navy border-t-transparent rounded-full animate-spin",
  
  // Card styles - using palette colors
  accountCard: "flex items-center gap-3 p-3 rounded-md border border-palette-navy/20 bg-white hover:bg-white/80 transition-colors",
  
  // Text styles - using palette colors
  sectionTitle: "text-lg font-semibold mb-2 text-palette-navy",
  sectionDescription: "text-sm text-palette-navy/70 mb-4",
  labelText: "text-sm font-medium text-palette-navy",
  helperText: "text-sm text-palette-navy/60"
} as const

export const FORM_VARIANTS = {
  button: {
    primary: "bg-palette-navy text-white hover:bg-palette-navy/90 gap-2",
    secondary: "bg-white border-palette-navy/20 text-palette-navy hover:bg-white/80", 
    destructive: "bg-destructive hover:bg-destructive/90 text-white",
    ghost: "text-destructive hover:text-destructive/90 hover:bg-destructive/10",
    outline: "bg-white border-palette-navy/20 text-palette-navy hover:bg-white/80"
  },
  input: {
    default: "bg-white border-palette-navy/20 focus:border-palette-navy/20 focus:ring-1 focus:ring-palette-navy/20",
    error: "border-destructive focus:border-destructive focus:ring-destructive"
  },
  dialog: {
    content: "bg-white border-2 border-palette-navy/20",
    header: "text-lg font-semibold text-palette-navy",
    description: "text-sm text-palette-navy/70"
  }
} as const

