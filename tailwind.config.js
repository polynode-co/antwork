/** @type {import('tailwindcss').Config} */
// Import centralized colors - see src/lib/colors.ts for the source of truth
const { paletteColors, paletteAliases, surfaceColors } = require('./src/lib/colors');

module.exports = {
  darkMode: ["class"],
  content: [
    './pages/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
    './src/components/**/*.{ts,tsx}',
    './src/app/**/page.{ts,tsx}',
    './src/app/**/layout.{ts,tsx}',
    './src/app/**/*.tsx',
    './*.{ts,tsx}',
    './content/**/*.{md,mdx}',
  ],
  prefix: "",
  theme: {
  	container: {
  		center: true,
  		padding: '2rem',
  		screens: {
  			'2xl': '1400px'
  		}
  	},
  	extend: {
  		fontFamily: {
  			// JetBrains Mono is loaded and preloaded in src/lib/fonts.ts but had no
  			// family here, so `font-mono` fell through to the system mono stack —
  			// including the mono eyebrows that are the design language's signature.
  			'mono': ['var(--font-jetbrains-mono)', 'ui-monospace', 'SFMono-Regular', 'monospace'],
  			// Misnamed: this maps to Inter, not JetBrains. Kept so the ~70 existing
  			// `font-jetbrains` usages don't silently turn monospace; they get
  			// replaced with `font-mono` or dropped as each surface is redesigned.
  			'jetbrains': ['var(--font-inter)', 'sans-serif'],
  			'ibm-plex': ['var(--font-ibm-plex-sans)', 'sans-serif'],
  		},
  		height: {
  			'30': '120px', // Custom height for calendar hour slots (120px = 4 drags of 30px each)
  		},
  		colors: {
        // The "automate" surface palette, shared with the marketing site.
        // Same hexes those pages already write inline — see src/lib/colors.ts.
        paper: surfaceColors.paper,
        shell: surfaceColors.shell,
        band: surfaceColors.band,
        rule: {
          DEFAULT: surfaceColors.rule,
          soft: surfaceColors.ruleSoft,
          strong: surfaceColors.ruleStrong,
        },
        ink: {
          DEFAULT: surfaceColors.ink,
          soft: surfaceColors.inkSoft,
          muted: surfaceColors.inkMuted,
          faint: surfaceColors.inkFaint,
          warm: surfaceColors.inkWarm,
        },
        flame: {
          DEFAULT: surfaceColors.flame,
          tint: surfaceColors.flameTint,
        },
        lift: surfaceColors.lift,
        danger: surfaceColors.danger,
        ok: surfaceColors.ok,
        info: surfaceColors.info,
        palette: {
          // Colors imported from src/lib/colors.ts - single source of truth
          cream: paletteColors.cream,
          'warm-beige': paletteColors.warmBeige,
          orange: paletteColors.orange,
          dark: paletteColors.dark,
          'dark-lighter': paletteColors.darkLighter,
          // Legacy aliases for backward compatibility
          gold: paletteAliases.gold,
          navy: paletteAliases.navy,
          blue: paletteAliases.blue,
        },
  			border: 'hsl(var(--border))',
  			input: 'hsl(var(--input))',
  			ring: 'hsl(var(--ring))',
  			background: 'hsl(var(--background))',
  			foreground: 'hsl(var(--foreground))',
  			primary: {
  				DEFAULT: 'hsl(var(--primary))',
  				foreground: 'hsl(var(--primary-foreground))'
  			},
  			secondary: {
  				DEFAULT: 'hsl(var(--secondary))',
  				foreground: 'hsl(var(--secondary-foreground))'
  			},
  			destructive: {
  				DEFAULT: 'hsl(var(--destructive))',
  				foreground: 'hsl(var(--destructive-foreground))'
  			},
  			muted: {
  				DEFAULT: 'hsl(var(--muted))',
  				foreground: 'hsl(var(--muted-foreground))'
  			},
  			accent: {
  				DEFAULT: 'hsl(var(--accent))',
  				foreground: 'hsl(var(--accent-foreground))'
  			},
  			popover: {
  				DEFAULT: 'hsl(var(--popover))',
  				foreground: 'hsl(var(--popover-foreground))'
  			},
  			card: {
  				DEFAULT: 'hsl(var(--card))',
  				foreground: 'hsl(var(--card-foreground))'
  			},
  			'switch-background': 'var(--switch-background)',
  			chart: {
  				'1': 'hsl(var(--chart-1))',
  				'2': 'hsl(var(--chart-2))',
  				'3': 'hsl(var(--chart-3))',
  				'4': 'hsl(var(--chart-4))',
  				'5': 'hsl(var(--chart-5))'
  			},
  			sidebar: {
  				DEFAULT: 'hsl(var(--sidebar-background))',
  				foreground: 'hsl(var(--sidebar-foreground))',
  				primary: 'hsl(var(--sidebar-primary))',
  				'primary-foreground': 'hsl(var(--sidebar-primary-foreground))',
  				accent: 'hsl(var(--sidebar-accent))',
  				'accent-foreground': 'hsl(var(--sidebar-accent-foreground))',
  				border: 'hsl(var(--sidebar-border))',
  				ring: 'hsl(var(--sidebar-ring))'
  			}
  		},
  		borderRadius: {
  			lg: 'var(--radius)',
  			md: 'calc(var(--radius) - 2px)',
  			sm: 'calc(var(--radius) - 4px)'
  		},
  		keyframes: {
  			'accordion-down': {
  				from: {
  					height: '0'
  				},
  				to: {
  					height: 'var(--radix-accordion-content-height)'
  				}
  			},
  			'accordion-up': {
  				from: {
  					height: 'var(--radix-accordion-content-height)'
  				},
  				to: {
  					height: '0'
  				}
  			},
			'flash-gold': {
				'0%, 100%': {
					backgroundColor: 'rgba(255, 109, 31, 0.3)',
					borderColor: '#FF6D1F'
				},
				'50%': {
					backgroundColor: '#FF6D1F',
					borderColor: '#FF6D1F'
				}
			},
			// The compose send button's "here I am" ring (#3413): a fade, no
			// movement, so it needs no reduced-motion variant.
			'send-cue': {
				'0%, 100%': { opacity: '0' },
				'40%': { opacity: '1' }
			},
			// The /automate dot-field hero (DotFieldHero): a ring of accent dots
			// spreading out from the button. Transform and opacity only.
			'hero-ripple': {
				'0%': { transform: 'translate(-50%,-50%) scale(.1)', opacity: '0' },
				'18%': { opacity: '1' },
				'100%': { transform: 'translate(-50%,-50%) scale(1)', opacity: '0' }
			},
			'data-flow-right': {
				'0%': { left: '-12px', opacity: '0' },
				'10%': { opacity: '1' },
				'90%': { opacity: '1' },
				'100%': { left: '100%', opacity: '0' }
			},
			'data-flow-left': {
				'0%': { right: '-12px', opacity: '0' },
				'10%': { opacity: '1' },
				'90%': { opacity: '1' },
				'100%': { right: '100%', opacity: '0' }
			},
			'data-flow-down': {
				'0%': { top: '-12px', opacity: '0' },
				'10%': { opacity: '1' },
				'90%': { opacity: '1' },
				'100%': { top: '100%', opacity: '0' }
			}
  		},
  		animation: {
  			'accordion-down': 'accordion-down 0.2s ease-out',
  			'accordion-up': 'accordion-up 0.2s ease-out',
  			'flash-gold': 'flash-gold 0.5s ease-in-out',
  			'send-cue': 'send-cue 0.55s ease-out 2 both',
  			'hero-ripple': 'hero-ripple 8s cubic-bezier(.25,.6,.35,1) infinite',
  			'data-flow-right': 'data-flow-right 2s ease-in-out infinite',
  			'data-flow-right-delayed': 'data-flow-right 2s ease-in-out 1s infinite',
  			'data-flow-left': 'data-flow-left 2s ease-in-out infinite',
  			'data-flow-left-delayed': 'data-flow-left 2s ease-in-out 1s infinite',
  			'data-flow-down': 'data-flow-down 2s ease-in-out infinite'
  		}
  	}
  },
  plugins: [
    require("tailwindcss-animate"),
    function({ addUtilities }) {
      addUtilities({
        '.scrollbar-hide': {
          /* IE and Edge */
          '-ms-overflow-style': 'none',
          /* Firefox */
          'scrollbar-width': 'none',
          /* Safari and Chrome */
          '&::-webkit-scrollbar': {
            display: 'none'
          }
        }
      })
    }
  ],
} 