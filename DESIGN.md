---
name: Sinepad
description: "See your signals. Graph paper / lab notebook design system for an interactive Signals & Systems playground."
colors:
  paper-light: "#f3f2ee"
  paper-card-light: "#fbfaf7"
  paper-inset-light: "#e8e7e2"
  grid-minor-light: "#dfe6e4"
  grid-major-light: "#d5dedc"
  ink-light: "#1f2430"
  ink-secondary-light: "#3f4756"
  pen-input-light: "#1d4e89"
  pen-output-light: "#d94126"
  pen-highlight-solid: "#f2d45c"
  paper-dark: "#1a1c1e"
  paper-card-dark: "#222528"
  paper-inset-dark: "#151719"
  grid-minor-dark: "#2e3236"
  grid-major-dark: "#393e43"
  ink-dark: "#e8e6e0"
  ink-secondary-dark: "#c4c7ca"
  pen-input-dark: "#76b1eb"
  pen-output-dark: "#ff6b4a"
typography:
  display:
    fontFamily: "Source Serif 4, Georgia, serif"
    fontSize: "3.5rem"
    fontWeight: 600
    lineHeight: 1.04
    letterSpacing: "-0.03em"
  headline:
    fontFamily: "Source Serif 4, Georgia, serif"
    fontSize: "2rem"
    fontWeight: 600
    lineHeight: 1.18
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Source Serif 4, Georgia, serif"
    fontSize: "1.15rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Source Serif 4, Georgia, serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.65
    letterSpacing: "0em"
  ui:
    fontFamily: "Hanken Grotesk, system-ui, sans-serif"
    fontSize: "0.95rem"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "0em"
  mono:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "0.95rem"
    fontWeight: 500
    lineHeight: 1.45
    letterSpacing: "0em"
  hand:
    fontFamily: "Caveat, cursive"
    fontSize: "1.28rem"
    fontWeight: 500
    lineHeight: 1.18
    letterSpacing: "0em"
rounded:
  sm: "8px"
  md: "10px"
  lg: "12px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "48px"
components:
  button-primary:
    backgroundColor: "{colors.pen-input-light}"
    textColor: "{colors.paper-card-light}"
    rounded: "{rounded.sm}"
    padding: "8px 15px"
    height: "44px"
  button-secondary:
    backgroundColor: "{colors.paper-card-light}"
    textColor: "{colors.ink-light}"
    rounded: "{rounded.sm}"
    padding: "8px 15px"
    height: "44px"
---

# Design System: Sinepad

## Overview

**Creative North Star: "The Graph-Paper Lab Notebook"**

Sinepad looks and feels like a student's well-kept engineering notebook rather than a dark-mode software dashboard. Neutral light grey-white graph paper (`#F3F2EE`) is the default, paired with a neutral graphite "night" notebook mode (`#1A1C1E`), subtle square grid lines generated with CSS repeating gradients, blue-black ink (`#1F2430`), and three fixed pen colours used consistently across every plot, legend, equation, and action.

- **Mood:** Calm, studious, tactile, precise.
- **Confirmed Rejections:** No saturated cyan/navy, no brown/sepia cast, no pure stark white (`#FFFFFF`), no neon glows, no glass blur, no gradient text, no decorative wave backdrops, and no entrance fade-ups.

## Colors (Single Tokens Source: `src/styles/tokens.css`)

All color variables live in `src/styles/tokens.css`.

- **Paper & Grid (Light default):** Neutral light grey-white `#F3F2EE` (`--paper`), ruled with pale cool blue-grey `#DFE6E4` minor 20px cells and `#D5DEDC` major lines every 5 cells (100px) so paper layers breathe cleanly, while plots use `#C4D0CD` (`--plot-grid`). Notebook sheets use `#FBFaf7` (`--paper-card`) and recessed benches use `#E8E7E2` (`--paper-inset`).
- **Night Notebook (Dark mode):** Neutral graphite paper `#1A1C1E` (`--paper`), neutral `#2E3236` / `#393E43` grid (plots `#40464C`), soft off-white ink `#E8E6E0`, `#222528` sheets, `#151719` inset benches, `#33373B` borders, and lightened pen colors—halfway between cool navy and warm brown.
- **Depth & Geometry:** Moderate radii (`10px–12px` panels/figures, `8px` controls, full-pill `999px` chips) with neutral black low-opacity shadows (`--shadow-panel`, `--shadow-hero`, `--shadow-popover`) creating clear paper-on-desk layering.
- **Multi-Signal Lab Curve Palette (6 Colour-Blind-Safe Hues):** Inside the main Lab (`#/lab`), the background chrome is near-neutral and clean so each signal curve carries **one consistent colour** across both its time-domain plot (`x(t)` / `x[n]`) and its frequency-domain spectrum (`X(f)` / `X(e^{j\omega})`) rather than overloading blue vs. vermilion. Complex signals distinguish imaginary parts with dashed strokes in that same signal's colour:
  1. **Cobalt:** `#1D4E89` light / `#6CB4FF` dark
  2. **Vermilion:** `#D94126` light / `#FF7356` dark (`#B82C14` light text)
  3. **Teal:** `#00705E` light / `#2DD4BF` dark (`#006151` light text)
  4. **Violet:** `#7E32B0` light / `#C48FFA` dark (`#7228A3` light text)
  5. **Ochre:** `#9A4D00` light / `#FBBF24` dark (`#8A4400` light text)
  6. **Rose:** `#B5175B` light / `#F472B6` dark (`#9E114E` light text)
- **Syllabus Module Convention (`--pen-input` / `--pen-output` / `--pen-highlight`):** Dedicated two-curve syllabus modules (Convolution, LTI Systems, Bode, Z-Transform, Laplace) keep the classic two-pen distinction between input (`x`), output/impulse (`h`, `δ`, `y`), and yellow highlights.

## Typography

- **Textbook Serif (`Source Serif 4`):** Display wordmark, headings, figure captions, and prose explanations.
- **Instrument UI Sans (`Hanken Grotesk`):** Compact control labels, buttons, tabs, and legends.
- **Monospace (`JetBrains Mono`, `tabular-nums`):** Expression inputs, axis tick values, and live numeric readouts.
- **Handwriting (`Caveat`):** Reserved **strictly** for short margin notes (`MarginNote.tsx`, a few words each) with hand-drawn SVG arrows—never for body copy.
- **KaTeX:** Mathematical formulas.
- **Wordmark:** Plain `Sinepad` in single-color `Source Serif 4` next to a small hand-drawn spiral-notepad sine mark.

## Layout & Shapes

- Square/crisp notebook corners (`2px`–`4px`), `1px` hairline borders, transparent plot backgrounds over the CSS graph paper, real color-swatch / line-sample legends (never color names in prose), and captioned figures (`Fig. 1: ...`).
- Mobile-first ergonomics: `100dvh`, `env(safe-area-inset-*)`, `16px` (`1rem`) inputs, `44px` touch targets, capability-gated `:hover`.

## Do's and Don'ts

- **Do:** Put all palette variables in `src/styles/tokens.css`, keep `AGENTS.md` math conventions explicit, respect `prefers-reduced-motion`, and test worst-case inputs.
- **Don't:** Introduce cyan/navy, neon glows, soft shadows, glassmorphism, gradient text, entrance fade-ups, or `100vh` traps.

## Learned Taste & User Corrections

- **Brand casing rule: display name `"Sinepad"` in user-visible text (`<title>`, hero wordmark, navbar, footer, docs); lowercase `"sinepad"` in filenames, slugs, URLs, and package names.**
  Why: keeps the product identity unified across user-facing copy while following lowercase conventions for `sinepad-*` exports, repo slugs, and `package.json`.

- **Tagline is `"See your signals."` (with a period).**
  Why: matches the user's explicit copy instruction.

- **Neutralized graph-paper / lab notebook identity & Lab Workspace exception:** Homepage (`#/`) and syllabus modules use neutral grey-white graph paper (`#F3F2EE`) or graphite dark mode (`#1A1C1E`), while the main multi-signal Lab (`#/lab`) keeps subtle grid lines strictly inside the interactive plot canvas with quiet neutral chrome and one consistent colour-blind-safe hue per signal across time and frequency views.
  Why: keeps the site crisp and paper-authentic without shifting toward sepia brown or cold navy.
  <!-- 2026-12-07: "The new palette is too brown... Goal: halfway between the previous look (cool navy dark, near-white light) and the current warm brown look. Warm-neutral, not brown, not navy." -->

- **Mobile-native and reduced-motion ergonomics are mandatory: always use `100dvh`, `env(safe-area-inset-*)`, `1rem` (`16px`) inputs, `44px` touch targets on coarse pointers, capability-gated `:hover`, and static fallbacks under `prefers-reduced-motion`.**
  Why: students mostly use Sinepad on phones and laptops, where input zoom, sticky hover, and trapped `100vh` views break usability.
  <!-- 2026-12-03: "mostly on phones and laptops... safe areas, no 100vh bugs, inputs that don't zoom the page, good touch targets" -->

- **`AGENTS.md` overrides visual skill rules whenever a conflict arises around mathematical conventions, expression security, or chart accessibility.**
  Why: mathematical correctness and accessible text/table alternatives take priority over visual minimalism.
  <!-- 2026-12-03: "If any skill's advice conflicts with AGENTS.md (conventions shown in the UI, correctness, accessibility), AGENTS.md wins." -->
