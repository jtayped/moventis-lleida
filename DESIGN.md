# Design

The visual rules. Colour, radius and type values live in `apps/web/src/styles/globals.css` and the components. `PRODUCT.md` says who this is for.

## The transit board

A phone in one hand at a bus stop, in daylight, with seconds to spare. Information first, legible at a glance, nothing decorative. It should not look like a government transit site or a generic SaaS product.

## Colour

- The chrome is neutral. Colour means a line.
- A line's colour identifies that line: badges, pins, routes and rails. Never use it as a background tint, a highlight or a call to action.
- Aim for 5:1 contrast on body text. Secondary text and placeholders never go below 4.5:1.

## Type

- One family, Geist. Weight and size carry the hierarchy.
- No all-caps.
- Prose is at most 65 characters wide.

## Surfaces

- Flat by default. A shadow means the element floats over the map.
- No coloured left-border stripes, glassmorphism, gradients or decorative blur.

## Interaction

- Tap targets are at least 44×44px.
- Every animation has a reduced-motion alternative.
