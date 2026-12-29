---
name: unslop-ui
description: Audit and clean up generic AI-generated UI patterns in YatraFlow. Use before shipping or when reviewing screens, copy, icons, borders, spacing, states, and CSS.
---

# Unslop UI (YatraFlow)

Audit frontend changes against the 40 rules from `@gkurttech` (Parts 1 to 4, Dec 24 to 28, 2026). This skill adapts those concepts for YatraFlow and its Lagoon design system.

Prior art noted under MIT: [`gwevans/skills` (`deslop-ui`)](https://github.com/gwevans/skills).

## Workflow

1. Read the changed files and the nearest owning CSS sheet.
2. Check each item in the checklist below.
3. Preserve the YatraFlow exceptions listed at the end.
4. Make the smallest change that removes the issue. Keep existing tokens, layout tests, and `docs/MOTION-TOKENS.md` motion rules.
5. Run `npm run test:changed`, `npm run lint:ratchet`, `npm run lint:ste`, and `npm run check:css`. For visible UI changes, run `.agents/skills/verify-yatraflow/`.

## Checklist

### Copy and microcopy

- **Write plain copy (P1 #4).** Remove slogans such as "Let's go!", "Goodbye, clutter!", and "Your files, finally free".
- **Delete extra text (P1 #2).** Remove helper sentences under headings, inputs, and buttons when the label is clear.
- **Buttons name the action (P2 #6).** Use `Send invite`, `Create term`, or `Archive class` instead of `Submit`, `OK`, or `Confirm`.
- **Delete AI words (P3 #7).** Remove *seamlessly*, *effortless*, *unlock*, *supercharge*, *elevate*, *cutting-edge*, and *game-changing*.
- **Use words customers know (P4 #6).** Replace internal or technical names with plain user words.
- **Avoid unusual characters (P2 #8).** Remove decorative `¶`, `§`, stray em-dashes, and filler ellipses.
- **Say what went wrong (P4 #3).** State the cause and next step instead of "Oops! Something went wrong" or "Try again later". Highlight the failing field.
- **Do not invent numbers (P2 #9).** Remove fake social proof or placeholder counts. Show real data only.
- **Write dates and numbers one way (P3 #3).** Use one date format and one currency format per table or list.
- **Number only real steps (P4 #9).** Use numbers only for sequential flows. Remove `01 / 02 / 03` on unordered feature lists.
- **No eyebrow labels (P2 #4).** Remove pill kickers above headlines when the headline stands alone.

### Color, borders, and icons

- **No colored left borders (P1 #1).** Use neutral dividers on list cards instead of rainbow `border-left` strips.
- **Use color only for meaning (P3 #4).** Keep neutral rows neutral. Apply color only to state or urgency.
- **Badges are for exceptions (P1 #6).** Do not put "On time" or "Delivered" badges on normal rows. Badge only outliers.
- **No glows or gradients (P2 #1).** Avoid neon or purple-pink gradients and glowing buttons. Use Lagoon surface and accent tokens.
- **No grid backgrounds (P4 #7).** Remove decorative graph-paper grids behind headers or heroes.
- **Emoji are not icons (P2 #2).** Use `lucide-react` monochrome icons for UI chrome, rows, and alerts.
- **Never use the sparkles icon (P3 #2).** Use `BadgeCheck` for creators, `Compass` for discovery and trip planning, `Clock` for free time, and `Lightbulb` for offline tips.
- **No fake live dots (P2 #3).** Do not pulse a dot unless the view tracks live state.
- **Use fewer borders (P3 #8).** Remove nested box-in-box borders and pills around static read-only values.
- **No arrows on buttons (P4 #5).** Omit `→` from internal action buttons and links. Keep `↗` for external links and chevrons for navigable rows. Keep `→` as a route separator (for example `Kochi → Munnar`).

### Layout, typography, and components

- **Critique it, then delete more (P1 #5).** Remove unrequested greeting banners, KPI cards, and excess filter tabs.
- **Use fewer font sizes (P2 #7).** Reuse existing type tokens instead of adding fractional pixel sizes like `11.5px`, `12.5px`, or `13.5px`.
- **Line up your numbers (P4 #4).** Right-align numeric columns and set `font-variant-numeric: tabular-nums`.
- **Align everything exactly (P3 #10).** Align headings, labels, inputs, and actions to one left edge.
- **Keep every page the same width (P3 #9).** Match container widths and horizontal padding across sibling tabs.
- **Match nested corners (P4 #10).** Keep outer radius equal to inner radius plus padding.
- **One primary button (P3 #6).** Show one filled primary button per view. Use secondary or ghost styles for other actions.
- **Reuse components (P2 #10).** Use one control type per data pattern. Do not mix switches, checkboxes, and selects for identical toggles.
- **Make it feel like one app (P4 #1).** Keep heading style, sentence case, button labels, row heights, and baselines uniform across screens.
- **Study real apps (P1 #9).** Place totals and key confirmations next to the primary action button.
- **Do not draw your photos (P3 #1).** Avoid fake SVG landscape placeholders in photo slots.

### Flows, motion, and states

- **Never nest modals (P1 #3).** Keep one flat modal with inline controls.
- **Make the full row clickable (P1 #8).** Make the whole row open the item with a quiet chevron. Avoid repeating tiny `View` links.
- **Highlight rows on hover (P3 #5).** Give clickable rows a subtle hover background.
- **No layout shift (P1 #7).** Reserve image height or `aspect-ratio` before load.
- **Use one skeleton (P1 #10).** Match the loaded row shape instead of flashing an empty state during fetch.
- **No toast for the obvious (P4 #2).** Skip success toasts when the control already shows the updated state in place.
- **Stop fading everything in (P4 #8).** Do not hide normal app sections at `opacity: 0` waiting for scroll reveal.
- **Fix your scrollbar (P2 #5).** Pad scroll containers so rows do not clip abruptly against scrollbars.

## YatraFlow Exceptions

Do not remove these intentional patterns:

- **Illustrated India artwork.** The custom regional illustrations are brand identity, not placeholder SVG slop. Keep rich detail.
- **Cover emoji picker.** Trip cover emojis in `src/pages/CreateTrip.tsx` are user-chosen content, not chrome icons.
- **Live GPS dot.** `.yf-live-dot` in `src/components/TripMap.tsx` tracks real location permission and GPS status.
- **Jev AI companion purple.** `--yf-purple` in `src/styles/tokens.css` is a deliberate semantic token, not a generic gradient.
- **Motion tokens.** Keep transitions from `docs/MOTION-TOKENS.md` and honor `prefers-reduced-motion`.
