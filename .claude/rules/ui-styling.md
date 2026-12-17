---
paths:
  - 'src/renderer/**/*.{ts,tsx,css}'
---

# UI styling and motion

- Every design value has one source: `src/renderer/src/styles/tokens.css`. CSS reads it through
  custom properties. Code that cannot resolve `var()` (Motion transitions, canvas) derives the
  value from that source instead of copying a literal.
  Why: copies drift silently when the palette or the motion language changes.
- Pick the lightest animation tool that does the job: CSS transitions for state changes such as
  hover, Motion for enter/exit and layout. If neither fits, propose the alternative first.
  Why: each extra animation runtime adds bundle size and another reduced-motion path to maintain.
- Under `prefers-reduced-motion`, remove decorative motion. If motion carries meaning (breathing
  pace, progress), replace it with a still equivalent such as text or a count.
  Why: dropping it to 0ms would remove the content, not just the movement.
- Style with CSS Modules next to the component; build on `components/ui/` before adding a
  primitive. No Tailwind, CSS-in-JS or third-party component kit.
  Why: a distinctive look is the point of the product, and one styling approach keeps it coherent.
- Shared primitives go in `src/renderer/src/components/ui/`, screens in `src/renderer/src/screens/`.
