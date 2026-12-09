/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: 'var(--k-canvas)',
        'canvas-deep': 'var(--k-canvas-deep)',
        'canvas-raise': 'var(--k-canvas-raise)',
        surface: 'var(--k-surface)',
        raised: 'var(--k-raised)',
        sunken: 'var(--k-sunken)',
        ink: 'var(--k-text)',
        muted: 'var(--k-text-muted)',
        subtle: 'var(--k-text-subtle)',
        faint: 'var(--k-text-faint)',
        line: 'var(--k-border)',
        'line-strong': 'var(--k-border-strong)',
        accent: 'var(--k-accent)',
        'accent-ink': 'var(--k-accent-ink)',
        'accent-soft': 'var(--k-accent-soft)',
        positive: 'var(--k-positive)',
        warning: 'var(--k-warning)',
        'warning-soft': 'var(--k-warning-soft)',
        negative: 'var(--k-negative)',
        focus: 'var(--k-focus)',
        scrim: 'var(--k-scrim)',
      },
      fontFamily: {
        sans: 'var(--k-font-sans)',
        mono: 'var(--k-font-mono)',
      },
      spacing: {
        dock: 'var(--k-dock-h)',
      },
      borderRadius: {
        win: 'var(--k-radius-window)',
        panel: 'var(--k-radius-panel)',
        control: 'var(--k-radius-control)',
        chip: 'var(--k-radius-chip)',
      },
      boxShadow: {
        window: 'var(--k-elev-window)',
        'window-focus': 'var(--k-elev-window-focus)',
        note: 'var(--k-elev-note)',
        panel: 'var(--k-elev-panel)',
        popup: 'var(--k-elev-popup)',
      },
      transitionTimingFunction: {
        sharp: 'var(--k-ease)',
      },
      transitionDuration: {
        120: '120ms',
        180: '180ms',
        240: '240ms',
      },
      keyframes: {
        'window-in': {
          from: { opacity: '0', transform: 'scale(0.985)' },
          to: { opacity: '1', transform: 'scale(1)' },
        },
        'popover-in': {
          from: { opacity: '0', transform: 'translateY(6px) scale(0.99)' },
          to: { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        'boot-in': {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
        'mark-spin': {
          to: { transform: 'rotate(360deg)' },
        },
        breathe: {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.35' },
        },
      },
      animation: {
        'window-in': 'window-in 180ms var(--k-ease) both',
        'popover-in': 'popover-in 160ms var(--k-ease) both',
        'boot-in': 'boot-in 240ms ease-out both',
        'mark-spin': 'mark-spin 2.4s linear infinite',
        breathe: 'breathe 1.8s ease-in-out infinite',
      },
    },
  },
  plugins: [],
}
