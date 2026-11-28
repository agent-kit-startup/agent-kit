---
name: cursor-skills-webdesign
description: Kit guidance for the web front end (HTML, CSS, JS frameworks): semantics, accessibility, tokens, performance.
version: 0.2.0
category: web
---

# Web front end (HTML, CSS, JavaScript frameworks)

- **Semantic HTML first.** Landmarks, headings in order, one `h1`, real buttons and links.
- **Accessibility is a requirement:** labels on inputs, alt text, visible focus, a keyboard path through every flow, AA contrast (4.5:1 for text), respect `prefers-reduced-motion`.
- **CSS:** design tokens as custom properties, one naming scheme per project (BEM or utilities, not both), mobile first, fluid layouts instead of fixed pixel widths. Colors come from tokens, never hard-coded.
- **Components** are small and single-purpose, state lives close to where it is used, no business logic in templates. Follow the framework's idioms (hook rules in React, composition in Vue, signals or services in Angular).
- **Performance:** sized images with lazy loading, `font-display` on web fonts, no layout shift, a budget checked in CI.
