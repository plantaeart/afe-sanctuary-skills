---
name: afe-ui-design
description: Use when creating or changing anything visible (components, pages, styles) in any UI project. Hard design rules for a calm, breathable, responsive interface - one primary action, quiet resting edges, no nested boxes, one spacing scale, three named responsive tiers, every state, tokens with light and dark values, contrast - plus a component finder so an existing component is reused before a new one is built, and a visual hand-over check.
license: MIT
compatibility: The optional finder (scripts/components.ts) runs on node 22.18+ (type stripping), no dependency.
---

# UI design

These are rules, not taste. A screen that breaks one is not done. They exist because noise (outlines everywhere, ten colours, cramped gaps, a desktop layout squeezed onto a tablet) makes an interface tiring even when every part is "correct". If the project has its own design document or tokens (AGENTS.md, a design folder), those win where they differ.

## Find before you build

Before building a layout, row, list, dialog body or control, list what exists: `node scripts/components.ts [--dir <components folder>] [--ext .svelte,.vue,.tsx] [word...]` (this skill's script) prints every component with the first sentence of its doc comment, grouped by folder, filtered by the words you give. Use the project's own catalogue or recipe if it has one. Pick the component that already does the job, the way the surrounding screens use it; a near fit gets an optional prop, not a copy. Document each component with a one-sentence doc comment so the list stays useful.

## Rules

**Hierarchy and focus**

1. One primary action per view or group. The accent colour marks the primary action and the current item, nothing else. Everything else is secondary or quiet.
2. At most three type sizes and two weights inside one component; use the type scale, never a raw size.
3. Show information only if it supports a decision. A filler state ("Never used", "None") is absent or muted text, never a chip or a line of its own. Empty states say what to do next, once.
4. A tag or badge is neutral unless its colour carries a meaning the user acts on (status, danger, a category with a legend). One coloured badge per row at most.

**Edges, surfaces, elevation**

5. At rest, a control or card is the quietest version of itself: a soft edge (or none), no shadow. The full edge shows on hover, keyboard focus, selected and open; a strong edge only on selected and open.
6. Never nest outlined boxes. Group with space first, a surface tint second, a line last.
7. A state tone (accent, warning, danger) tints an edge at about 30% and a fill at about 9%: seen, not shouted.
8. Three elevation levels only: flat, lit edge, shadow. A shadow is for what floats (menus, dialogs, toasts, the primary action), never for a resting card.
9. A control with text keeps a visible surface or edge unless it is explicitly a quiet text button (a picker, a muted header chip); an icon-only button may be bare.

**Spacing and rhythm**

10. One spacing scale (about eight steps on a 4px base) as tokens. No raw gap or padding values in a component. A new value is a new token, argued, not a one-off.
11. Inside a group use the small steps; between groups at least two steps more. Siblings of one kind have one gap. Padding is never smaller than the gap around it.
12. Separate sections with space before lines. A page has one vertical rhythm, set once on the container, not margins on each block.
13. Text has a readable width (about 60 to 75 characters) and breathes: no block touches the edge of its container.

**Responsive**

14. Three named tiers, defined once as constants (for example mobile under 560px, tablet 560 to 999px, desktop from 1000px). Every layout query uses them; no private breakpoints.
15. The tablet is not a squeezed desktop: side panels collapse to a rail and open over the content; dense toolbars fold into one control. Mobile has no persistent side panel and no floating rail over content.
16. Components size by their own container, not the viewport: card grids are `auto-fill` with a minimum width and equal columns, never a fixed column count per breakpoint. Prefer container queries to viewport queries.
17. Touch: every interactive control is at least 44px on coarse pointers; pop-ups stay inside the viewport and scroll; text stays at least 12px.
18. A floating or fixed element (mascot, action button, rail, toast) never covers content: reserve its space or move it.
19. No horizontal scroll and no clipped control at 390, 820 and 1500px, in light and dark.

**States and motion**

20. Every component defines rest, hover, focus-visible, active, disabled, loading, empty and error where they apply. The focus ring is always visible and never removed.
21. Loading never shifts the layout (reserve the size). Motion is 250ms or less, transform and opacity only, ease-out, and off under `prefers-reduced-motion`.

**Tokens**

22. Colour, spacing, radius, elevation and type come from tokens, each colour with a light and a dark value. Never a literal colour or size in a component. Contrast is AA (4.5:1 text, 3:1 control boundaries and icons) in both modes.

## Before you hand over a UI change

- Pictures of every changed screen in dark and light at mobile, tablet and desktop (skill `afe-screenshots` if installed, else your own). Open them and answer: how many outlines, how many colours, how many gaps differ? If you can remove an element, a border or a colour without losing a decision, remove it.
- The component shows all its states in the project's gallery or story tool, if it has one.
- Run `deslop` on the diff if that skill is installed: needless comments, abnormal defensive checks, `any` casts, deep nesting.
- Report what you opened and what you still see as noisy.

## Keeping the result evolving

- A rule that repeats in review becomes a token, a prop or a line in this list, not a comment in a pull request.
- A fix lands in the shared component first, so every screen inherits it, then in the screen.
- A screen that breaks a rule and is out of scope goes in the hand-over; never copy its pattern.
