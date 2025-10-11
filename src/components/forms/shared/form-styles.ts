export const FORM_STYLES = {
  // Dialog styles - using palette colors
  dialogContent: "bg-palette-cream border-2 border-palette-navy/20",
  dialogHeader: "text-lg font-semibold text-palette-navy",
  dialogDescription: "text-sm text-palette-navy/70",
  
  // Input styles - using palette colors
  input: "bg-palette-cream border-palette-navy/20 focus:border-palette-navy/20 focus:ring-1 focus:ring-palette-navy/20",
  textarea: "bg-palette-cream border-palette-navy/20 focus:border-palette-navy/20 focus:ring-1 focus:ring-palette-navy/20",
  
  // Button styles - using palette colors
  primaryButton: "bg-palette-gold text-palette-navy hover:bg-palette-gold/90 gap-2",
  secondaryButton: "bg-palette-cream border-palette-navy/20 text-palette-navy hover:bg-palette-cream/80",
  destructiveButton: "bg-destructive hover:bg-destructive/90 text-white",
  ghostButton: "text-destructive hover:text-destructive/90 hover:bg-destructive/10",
  
  // Layout styles - using palette colors
  sectionDivider: "border-t border-palette-navy/20",
  formSection: "space-y-4",
  buttonGroup: "flex justify-end gap-3 pt-4",
  
  // Loading styles
  loadingSpinner: "w-6 h-6 border-2 border-palette-gold border-t-transparent rounded-full animate-spin",
  
  // Card styles - using palette colors
  accountCard: "flex items-center gap-3 p-3 rounded-md border border-palette-navy/20 bg-palette-cream hover:bg-palette-cream/80 transition-colors",
  
  // Text styles - using palette colors
  sectionTitle: "text-lg font-semibold mb-2 text-palette-navy",
  sectionDescription: "text-sm text-palette-navy/70 mb-4",
  labelText: "text-sm font-medium text-palette-navy",
  helperText: "text-sm text-palette-navy/60"
} as const

export const FORM_VARIANTS = {
  button: {
    primary: "bg-palette-gold text-palette-navy hover:bg-palette-gold/90 gap-2",
    secondary: "bg-palette-cream border-palette-navy/20 text-palette-navy hover:bg-palette-cream/80", 
    destructive: "bg-destructive hover:bg-destructive/90 text-white",
    ghost: "text-destructive hover:text-destructive/90 hover:bg-destructive/10",
    outline: "bg-palette-cream border-palette-navy/20 text-palette-navy hover:bg-palette-cream/80"
  },
  input: {
    default: "bg-palette-cream border-palette-navy/20 focus:border-palette-navy/20 focus:ring-1 focus:ring-palette-navy/20",
    error: "border-destructive focus:border-destructive focus:ring-destructive"
  },
  dialog: {
    content: "bg-palette-cream border-2 border-palette-navy/20",
    header: "text-lg font-semibold text-palette-navy",
    description: "text-sm text-palette-navy/70"
  }
} as const

