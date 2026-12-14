# ADR-0029: Home Reel framing is one normalized source focus

**Status:** Accepted
**Date:** 2026-12-14

## Context

A Home Reel photo renders in several boxes: the landing reel on phone and desktop, the admin preview, and the cropper. The studio needs to choose what part of the photo shows, but a photo is uploaded once and reused everywhere. Storing a pixel rectangle or a separate crop per layout would make the same photo mean different things in each place, drift when a layout changes, and force every consumer to agree on rounding. The wire also has to stay backward compatible: existing saved frames have no framing at all.

## Decision

Store **one** framing value per frame: `{ x, y, zoom }`, where `x`/`y` are normalized source coordinates from the top left in `[0,1]` and `zoom` is one of 41 ticks from `20/20` (fit) to `60/20` (3×). It is strictly validated (`homeReelFramingSchema`, no coercion or rounding). Every layout derives its placement with `projectCover(source, box, framing, alignment)` (cover-scale, then a centre-relative offset), and real user movement is converted back to source coordinates with `focusAfterPan(previous, size, before, after)`.

On the wire, reads carry `framing?` and omit it at the default. On a Save, an omitted `framing` preserves a retained frame's framing (and defaults a new row), an object sets it, and `null` resets it. This keeps old clients and old stored frames valid without a migration of meaning.

## Alternatives Considered

- **A fixed pixel crop rectangle**: rejected. It is tied to one rendered size, so every different box needs its own conversion and the canonical value changes with the layout.
- **Per-layout crops (e.g. `phone`, `desktop` keys)**: rejected. It multiplies stored truth, lets the layouts drift apart, and grows the UI and schema with every new box. The framing schema is strict specifically to reject these keys.
- **A raw CSS `object-position` string**: rejected. It is untyped, hard to validate, and cannot express zoom.
- **No framing (alignment defaults only)**: rejected as insufficient. It keeps the current behaviour but does not let the studio choose a crop.

## Consequences

- One validated source value drives every layout; the geometry is pure and unit-tested against the brief's numeric table.
- Clients must emit exact ticks; extending the zoom range is a schema change (add ticks deliberately).
- Recovering focus from a pan must invert only axes the user actually moved; a clamped edge or rounded crop rectangle must never overwrite the canonical focus.
- **Cropper:** `react-easy-crop@6.2.5` is the chosen cropper. A Task 1 spike in the real admin verified it works; adoption is Task 5 only, and no dependency is added by this contract task.
