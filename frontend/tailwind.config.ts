import type { Config } from 'tailwindcss';

// Tokens from docs/design/DESIGN.md §2 ("a courtroom with a trading terminal"). Colours are CSS variables
// (space-separated RGB in styles.css) so `/<alpha-value>` works everywhere.
const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        serif: ['Newsreader', 'ui-serif', 'Georgia', 'serif'],
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      fontSize: {
        display: ['56px', { lineHeight: '60px', letterSpacing: '-0.02em', fontWeight: '500' }],
        h1: ['40px', { lineHeight: '44px', letterSpacing: '-0.015em', fontWeight: '500' }],
        h2: ['28px', { lineHeight: '34px', fontWeight: '500' }],
        h3: ['20px', { lineHeight: '28px', fontWeight: '600' }],
        'stat-xl': ['40px', { lineHeight: '44px', fontWeight: '500' }],
        stat: ['24px', { lineHeight: '32px', fontWeight: '500' }],
        body: ['15px', { lineHeight: '24px' }],
        ui: ['14px', { lineHeight: '20px', fontWeight: '500' }],
        num: ['13px', { lineHeight: '20px' }],
        label: ['11px', { lineHeight: '16px', letterSpacing: '0.08em', fontWeight: '500' }],
        micro: ['12px', { lineHeight: '16px' }],
      },
      colors: {
        canvas: v('canvas'),
        surface: v('surface'),
        raised: v('raised'),
        line: { DEFAULT: v('line'), strong: v('line-strong') },
        ink: { DEFAULT: v('ink'), 2: v('ink-2'), 3: v('ink-3') },
        accent: v('accent'),
        'on-accent': v('on-accent'),
        pending: v('pending'),
        'on-pending': v('on-pending'),
        slashed: v('slashed'),
        'on-slashed': v('on-slashed'),
        neutral: v('neutral'),
        // Aliases kept so the juror pages (revamped later) render with the new palette.
        'muted-fg': v('ink-3'),
        panel: v('surface'),
        muted: v('raised'),
        correct: v('accent'),
        incorrect: v('slashed'),
        primary: v('accent'),
        'primary-foreground': v('on-accent'),
        success: v('accent'),
        danger: v('slashed'),
      },
      borderRadius: {
        DEFAULT: '4px',
        sm: '4px',
        md: '8px',
        lg: '8px',
        xl: '8px',
        '2xl': '8px',
      },
      boxShadow: {
        pop: '0 8px 24px rgb(0 0 0 / 0.5)',
      },
      maxWidth: { content: '1280px' },
    },
  },
  plugins: [],
} satisfies Config;
