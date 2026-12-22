const containerQueries = require("@tailwindcss/container-queries");

/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: "class",
  content: ["./src/js/**/*.{html,ts,tsx}"],
  theme: {
    extend: {
      colors: {
        "canvas-obsidian": "rgb(var(--dc-canvas) / <alpha-value>)",
        "surface-card": "rgb(var(--dc-card) / <alpha-value>)",
        "surface-track": "rgb(var(--dc-track) / <alpha-value>)",
        "surface-well": "rgb(var(--dc-well) / <alpha-value>)",
        "border-subtle": "rgb(var(--dc-border) / <alpha-value>)",
        "on-surface": "rgb(var(--dc-text) / <alpha-value>)",
        "on-surface-muted": "rgb(var(--dc-muted) / <alpha-value>)",
        "cobalt-blue": "rgb(var(--dc-primary) / <alpha-value>)",
        "cobalt-deep": "rgb(var(--dc-primary-deep) / <alpha-value>)",
        "cobalt-light": "rgb(var(--dc-primary-light) / <alpha-value>)",
        tangerine: "rgb(var(--dc-accent) / <alpha-value>)",
        "tangerine-light": "rgb(var(--dc-accent-light) / <alpha-value>)",
        "tangerine-tint": "rgb(var(--dc-accent-tint) / <alpha-value>)",
        "status-ready": "#22C55E",
        "pure-white": "#FFFFFF",
      },
      borderRadius: {
        sm: "8px",
        preview: "16px",
        card: "20px",
        pill: "999px",
      },
      spacing: {
        "gutter-xs": "4px",
        "gutter-sm": "8px",
        "gutter-md": "12px",
        "gutter-lg": "16px",
        "panel-pad": "16px",
      },
      fontFamily: {
        title: ['"Inter"', "system-ui", "-apple-system", "sans-serif"],
        control: ['"Inter"', "system-ui", "-apple-system", "sans-serif"],
        caption: ['"Noto Sans Arabic"', '"Inter"', "system-ui", "sans-serif"],
        label: ['"Inter"', "system-ui", "-apple-system", "sans-serif"],
        mono: [
          '"JetBrains Mono"',
          "ui-monospace",
          "SFMono-Regular",
          "monospace",
        ],
      },
      fontSize: {
        "brand-title": [
          "15px",
          { lineHeight: "20px", letterSpacing: "-0.2px", fontWeight: "600" },
        ],
        "card-title": [
          "13px",
          { lineHeight: "18px", letterSpacing: "-0.1px", fontWeight: "600" },
        ],
        "control-md": [
          "13px",
          { lineHeight: "18px", letterSpacing: "0px", fontWeight: "500" },
        ],
        "control-sm": [
          "12px",
          { lineHeight: "16px", letterSpacing: "0px", fontWeight: "500" },
        ],
        "caption-bilingual": [
          "14px",
          { lineHeight: "22px", letterSpacing: "0px", fontWeight: "500" },
        ],
        "micro-label": [
          "12px",
          { lineHeight: "16px", letterSpacing: "0px", fontWeight: "500" },
        ],
        "timecode-mono": [
          "12px",
          { lineHeight: "16px", letterSpacing: "0px", fontWeight: "500" },
        ],
      },
      transitionDuration: {
        tactile: "150ms",
      },
      transitionTimingFunction: {
        tactile: "cubic-bezier(0.2, 0.8, 0.2, 1)",
      },
    },
  },
  plugins: [containerQueries],
};
