---
name: Quode
description: Mobile-first study app; calm, high-contrast, one beak-yellow action per screen, bold sticker outlines.
colors:
  bg: "#F3F3EF"
  surface: "#FFFFFF"
  surface-sunken: "#EAEAE4"
  ink: "#17171A"
  ink-muted: "#55555E"
  line: "#D6D6CE"
  outline: "#17171A"
  accent: "#F5C518"
  on-accent: "#17171A"
  correct: "#1F55C2"
  correct-bg: "#E5EDFC"
  partial: "#6A4BB8"
  partial-bg: "#EEE8FA"
  missed: "#B4470E"
  missed-bg: "#FCE9DD"
  focus: "#1F55C2"
typography:
  number-xl:
    fontFamily: "Bricolage Grotesque, IBM Plex Sans, system-ui, sans-serif"
    fontSize: "56px"
    fontWeight: 700
    lineHeight: "56px"
    letterSpacing: "-1px"
  display:
    fontFamily: "Bricolage Grotesque, IBM Plex Sans, system-ui, sans-serif"
    fontSize: "40px"
    fontWeight: 700
    lineHeight: "44px"
    letterSpacing: "-0.5px"
  title:
    fontFamily: "Bricolage Grotesque, IBM Plex Sans, system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 700
    lineHeight: "30px"
  question:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "21px"
    fontWeight: 600
    lineHeight: "28px"
  heading:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 600
    lineHeight: "24px"
  body:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: "24px"
  body-sm:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: "20px"
  label:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: "16px"
    letterSpacing: "0.08em"
  code:
    fontFamily: "IBM Plex Mono, ui-monospace, monospace"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: "20px"
rounded:
  radius-sm: "8px"
  radius-md: "12px"
  radius-lg: "16px"
  radius-pill: "999px"
spacing:
  space-1: "4px"
  space-2: "8px"
  space-3: "12px"
  space-4: "16px"
  space-5: "20px"
  space-6: "32px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.radius-md}"
    height: "56px"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.radius-md}"
    height: "48px"
  button-disabled:
    backgroundColor: "{colors.surface-sunken}"
    textColor: "{colors.ink-muted}"
    rounded: "{rounded.radius-md}"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.radius-lg}"
    padding: "{spacing.space-5}"
  card-quiet:
    backgroundColor: "{colors.surface-sunken}"
    rounded: "{rounded.radius-lg}"
    padding: "{spacing.space-5}"
  chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.radius-pill}"
    height: "32px"
  chip-active:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.radius-pill}"
    height: "32px"
  answer-option:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.radius-md}"
    height: "52px"
  text-field:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.radius-md}"
---

# Design System: Quode

> **Source of truth: [`design-system/`](design-system/README.md).** This file is a summary in the DESIGN.md format so design tools (Impeccable) stay on-brand. Tokens come from [`design-system/tokens.json`](design-system/tokens.json) (light theme values shown above; every token also has a dark value there), components from [`design-system/components.css`](design-system/components.css), rules from [`design-system/README.md`](design-system/README.md). If anything here disagrees with `design-system/`, `design-system/` wins: fix this file, never the other way round. A token change starts in `tokens.json`, which generates the Tailwind theme (`frontend/src/styles/theme.generated.css`).

## Overview

**Creative North Star: "The Calm Sticker Book"**

Quode has one job: make a tired five-minute session on a phone feel easy and a little fun. Surfaces are calm and high-contrast; interactive things wear a bold 2px "sticker" outline that echoes the hand-drawn duck mascot. Colour is rationed: one beak-yellow action per screen, outcomes in blue / purple / orange, everything else ink on warm paper greys.

Density is low on the phone (one question, one decision at a time) and moderate on desktop, where the same screens get a wider layout. Dark mode is a first-class theme because most sessions happen in the evening.

**Key Characteristics:**

- One obvious action per screen, filled `accent` with `shadow-pop`.
- Depth from outlines, not blur.
- Readable when tired: 16px body, 21px questions, no light-grey body text.
- State is never colour alone.
- The duck is the only illustration and the only playful voice.

## Colors

Warm paper neutrals with one loud yellow and three outcome hues chosen to differ in lightness as well as hue.

### Primary

- **Beak Yellow** (`accent`): fill of the one primary action and the add button. Never the active tab. Always with `on-accent` (near-black) text, in both themes.

### Neutral

- **Warm Paper** (`bg`): page background behind cards and lists.
- **Card White** (`surface`): cards, inputs, tab bar, sheets.
- **Quiet Fill** (`surface-sunken`): chips at rest, info boxes, progress track, inline code, disabled buttons, the active tab's pill.
- **Ink** (`ink`): text and icons. **Ink Muted** (`ink-muted`): meta lines and captions, 4.5:1 on `bg` and `surface`.
- **Hairline** (`line`): row dividers, resting chip borders. **Sticker Outline** (`outline`): the 2px border on buttons, cards, inputs and options.

### Outcomes

- **Correct Blue** (`correct` / `correct-bg`), **Partial Purple** (`partial` / `partial-bg`), **Missed Orange** (`missed` / `missed-bg`; also errors). Text on any `-bg` fill stays `ink`.
- **Focus Blue** (`focus`): 3px ring, 2px offset.

### Named Rules

**The One Yellow Rule.** Only the screen's one action gets the `accent` fill with `shadow-pop`, plus the add button that is always there. Selected chips and segments may use a flat `accent` fill; nothing else is yellow.

**The Yellow Is Not Ink Rule.** `accent` is a fill only, never text or a thin line on light grounds; it fails contrast.

**The Beak Belongs to the Duck Rule.** The mascot's beak orange (#FF751F) is not a UI colour; Missed uses `missed`.

## Typography

**Display Font:** Bricolage Grotesque 700 (with IBM Plex Sans, system-ui)
**Body Font:** IBM Plex Sans 400/600/700 (with system-ui)
**Code Font:** IBM Plex Mono 400

**Character:** A chunky, friendly grotesque used sparingly for the wordmark, screen titles and the big number, over a sober, highly legible technical sans. All self-hosted (SIL OFL 1.1).

### Hierarchy

- **Number XL** (700, 56/56px, -1px): the one big number on Today.
- **Display** (700, 40/44px): wordmark, login, session-done headline.
- **Title** (700, 24/30px): screen titles.
- **Question** (600, 21/28px): the question prompt in a session.
- **Heading** (600, 17/24px): card and section headings, list item titles.
- **Body** (400, 16/24px): answers, explanations, body copy.
- **Body small** (400, 14/20px): meta lines, captions, helper text.
- **Label** (600, 12/16px, 0.08em, uppercase): section labels such as ANSWER.
- **Code** (400, 13/20px mono): code blocks on `ink` with light text, `radius-sm`.

### Named Rules

**The Display Is Rare Rule.** Bricolage appears at most once or twice per screen (title, big number). Everything else is Plex.

## Layout

4px base scale (`space-1` 4px to `space-6` 32px). Screens use a 16px side gutter; sections sit 20px apart. Phone first: primary actions and grade buttons live in the bottom thumb zone, above a 72px tab bar with a raised round add button. Desktop widens the same screens rather than inventing new ones.

**The Thumb Zone Rule.** Touch targets are at least 44px; primary buttons 56px; grade buttons 64px.

## Elevation & Depth

Flat surfaces separated by bold outlines and tonal fills. There is exactly one shadow.

### Shadow Vocabulary

- **Pop** (`shadow-pop`, 3px 3px solid offset, no blur; dark value in `tokens.json`): the primary action only. Pressing removes it and shifts the button 2px down-right.

**The Outlines, Not Blur Rule.** No soft or blurred shadows, glows or gradients anywhere.

## Shapes

Friendly rounded rectangles: `radius-md` (12px) for buttons, inputs and options; `radius-lg` (16px) for cards and sheets; `radius-sm` (8px) for steppers, segmented controls and code; `radius-pill` for chips, progress bars and the add button. Borders are 2px (`border-bold`) on interactive things, 1px (`border-hair`) for dividers.

## Components

Defined in [`design-system/components.css`](design-system/components.css) (`qd-` classes) and built one-to-one as React components in `frontend/`.

### Buttons

- **Primary:** `accent` fill, `on-accent` text, 2px outline, `shadow-pop`, 56px tall (`--lg`) when it is the screen's main action.
- **Secondary:** `surface` fill, `ink` text, 2px outline, 48px. **Ghost:** no border or fill.
- **Disabled:** goes quiet: `surface-sunken`, `ink-muted`, `line` border, no shadow. Never a faded yellow.

### Grade buttons

Three equal 64px outlined buttons (Got it / Partial / Missed), each with an outcome-coloured icon, the word and a hint line.

### Chips

32px pills. Rest: `surface`, 1.5px `line` border. Active: `accent` fill with a 2px outline. Topic chip: `surface-sunken`, no border.

### Cards

`surface`, 2px outline, `radius-lg`, 20px padding. Quiet card: `surface-sunken`, no border.

### Answer options

52px min, 2px outline, a lettered key box. Correct: `correct-bg` + `correct` border. Wrong: `missed-bg` + dashed `missed` border, with "Not quite · counted as Missed". Dimmed: `line` border, `ink-muted` text. Each state also carries a word.

### Inputs

`surface`, 1.5px outline, `radius-md`, 16px text. Focus is the 3px focus ring.

### Navigation

72px tab bar on `surface` with a hairline top edge; inactive tabs `ink-muted`, active tab `ink` bold with an outlined `surface-sunken` pill behind its icon (desktop sidebar: a sunken row with an outlined icon pill). The add button is a 56px yellow circle raised above the bar.

### Mascot

The white Quode duck (see the README): full duck on Login, empty states and the summary; head mark from 48px; one short line on Today and the summary only.

## Do's and Don'ts

### Do:

- **Do** take every colour, size and radius from `design-system/tokens.json` via the generated Tailwind theme.
- **Do** pair every outcome colour with a word ("Correct · your pick").
- **Do** check both themes; every token has a dark value.
- **Do** keep UI text in `frontend/src/messages.ts`, short and plain.

### Don't:

- **Don't** give `accent` with `shadow-pop` to more than the screen's one action (the add button aside).
- **Don't** use `accent` as text or a thin line.
- **Don't** add blurred shadows, gradients or glows.
- **Don't** recolour the duck, add effects to it, or let it speak outside Today and the summary.
- **Don't** use light grey for body text.
- **Don't** hard-code hex values in components.
