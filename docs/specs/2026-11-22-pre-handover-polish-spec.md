# Pre-handover Polish Round Spec

Written 2026-11-22 from a grilling session with the owner (all decisions owner-ruled, Q1–Q14). GitHub issue: #348. This round gathers the owner's five pre-handover polish items into one spec: the em-dash sweep, the About anchor deep links, the admin testimonials table truncation, the site-settings-driven hero image, and the Site tab mobile layout fix. The house process for this round is the full spec → tickets loop (owner ruling Q6 = c).

## Problem Statement

The studio hands over the repo and accounts to the client soon (inherit-in-place; the v1 artifact plus the client's repo). Five pieces of roughness remain:

1. The repository's prose is saturated with em dashes, an AI-writing tell. The client will inherit and read this repo; the prose should not announce its authorship.
2. On the landing home, the gallery and testimonials CTAs point at `/about` but dump the visitor at the top of the page, far from the section they were promised.
3. In the admin CMS, very long testimonials in the list table neither truncate nor wrap: the quote column grows to its full width, the row actions end up off-screen, and the table needs horizontal scrolling.
4. The home hero photo is hard-coded, so changing it requires a developer.
5. The Site tab of the admin settings is effectively unusable on phones: input fields are squeezed tight while each section carries a lot of empty space.

## Solution

1. The whole author-written repository is swept free of em dashes (product copy rewritten by hand, comments/docs via a scripted default with an awkward-case fix-up pass; rendered placeholder glyphs replaced with proper placeholders; en dashes in numeric ranges kept; vendored skills and generated graph output excluded; git history untouched). A CI gate keeps the rule holding after the round.
2. The home CTAs deep-link to `/about#gallery` and `/about#testimonials`; the sections carry matching ids, scrolling is smooth, and a scroll margin keeps the sticky header from covering the landed section.
3. The collapsed quote cell truncates to a single line with an ellipsis under a width-constrained identity column; the expanded panel already wraps and is preserved as-is.
4. The hero image becomes a site-settings field: a new `site-hero` media purpose, an upload/clear field in the Site tab's Home-kickers card, a nullable read field falling back to the incumbent photo, and an editable alt-text field defaulting to today's copy.
5. The Site tab's field rows stack (label above full-width input) below `sm`, keep the side-by-side layout from `sm` up, and the tab's cards tighten their mobile spacing, scoped to the Site tab only.

## User Stories

1. As the studio owner, I want the repository free of em dashes, so that the client inheriting the repo does not read its prose as machine-generated.
2. As the studio owner, I want product-facing copy and UI strings rewritten by hand rather than mechanically replaced, so that the client-facing voice stays natural.
3. As a maintainer, I want a CI gate that fails when an em dash is reintroduced, so that the rule survives future edits instead of decaying after this round.
4. As a maintainer, I want vendored skill content and generated graph output excluded from that gate, so that third-party and regenerated content never blocks a build.
5. As the studio owner, I want rendered placeholder glyphs (the em dash as "no value") replaced with proper placeholders, so that empty values read as intentional design.
6. As a site visitor, I want the home gallery CTA to land me at the portfolio section of the About page, so that I see the work immediately.
7. As a site visitor, I want the home testimonials CTA to land me at the kind-words section, so that I read testimonials without hunting for them.
8. As a site visitor, I want the scroll to the section animated and the section not hidden under the sticky header, so that the navigation feels deliberate.
9. As a site visitor, I want deep-linkable URLs that open About at a specific section, so that I can share or bookmark them.
10. As a maintainer, I want the anchor ids shared as constants between the home links and the About sections, so that the two surfaces cannot drift apart.
11. As studio staff, I want very long quotes truncated to one line with an ellipsis while a row is collapsed, so that the row actions stay visible without horizontal scrolling.
12. As studio staff, I want the full quote to wrap across multiple lines when I expand the row, so that I can read the whole testimonial (this behavior already holds and must be preserved).
13. As studio staff, I want row click to keep toggling expansion exactly as today, so that nothing about my workflow changes.
14. As studio staff on a narrow screen, I want the stacked card layout to obey the same truncation law, so that both postures agree.
15. As the studio owner, I want to replace the home hero photo from the Site tab of the admin, so that seasonal or promotional changes do not need a developer.
16. As the studio owner, I want a preview of the current hero image before replacing it, so that I can see what is live.
17. As the studio owner, I want removing the hero image to restore the studio's own incumbent photo, so that the hero is never blank.
18. As the studio owner, I want the hero image's alt text editable, so that the accessibility description matches the photo I actually chose.
19. As a site visitor using a screen reader, I want the hero image's alt text to describe the photo that is actually shown, so that I get an honest description.
20. As studio staff, I want hero uploads restricted to JPEG with the shared 10 MiB cap, so that uploads stay consistent with the rest of the media system.
21. As the client (post-handover operator), I want the hero governed by the same born-empty settings singleton as every other site field, so that operating it requires no new knowledge.
22. As studio staff on a phone, I want setting labels stacked above full-width inputs, so that fields are actually usable on a narrow screen.
23. As studio staff on a phone, I want the Site tab's cards to stop wasting horizontal space, so that the page feels composed rather than squeezed.
24. As studio staff on desktop, I want the Site tab unchanged from `sm` up, so that my familiar layout does not move.
25. As a maintainer, I want the responsive posture and class vocabulary pinned in the test suites, so that regressions are caught by tests rather than by eye.

## Implementation Decisions

All decisions below were owner-ruled in the 2026-11-22 grilling session (Q1–Q14). No ADR is written: the hero feature extends systems already governed by ADRs (the media commit contract of ADR-0019, the born-empty settings singleton precedent, the #214 cover tri-state law); it invents no new architecture.

**Item 1: the em-dash sweep**

- Scope: every author-written tracked file: apps, packages, scripts, e2e, docs, and the author-written root files (AGENTS.md, PRODUCT.md, CONTEXT-MAP.md, and similar). Excluded: `.agents/skills/**` (vendored third-party skill content), `graphify-out/**` (generated; the next graph update re-derives it from cleaned sources), and git history (tree-state only, no history rewrite).
- Method: hybrid. Product-facing copy and UI strings are rewritten by hand for natural prose; comments and docs take a scripted default replacing space + U+2014 + space with `, `, with a fix-up pass over cases where a comma reads wrong (parentheticals become parentheses or colons; list intros become colons). Spaced hyphens (` - `) are not used as replacements.
- Rendered placeholder glyphs (the em dash used as an empty-value symbol, e.g. the booking summary's empty scheduled time) are replaced with proper placeholders (`-` or a real word, picked per spot).
- En dashes (`–`) are kept: they appear almost exclusively in numeric ranges and are correct typography, not an AI tell. Only em dashes are swept.
- No database data pass: live DB rows are left exactly as they are (owner ruling Q5 = c). The sweep is files-only.
- A repo-root gate script (the measure-theme-pairs precedent) exits non-zero listing any file outside the exclusions that still carries an em dash, wired as a CI step.
- The 12 drafted testimonials held outside the repo will be delivered de-dashed when the owner chooses to enter them (courtesy note, not repo scope).

**Item 2: About anchor deep links**

- The two home CTAs (gallery strip, testimonials strip) become `/about#gallery` and `/about#testimonials`. No other link into About changes (nav, footer, share-your-story's back link stay plain).
- The portfolio and kind-words section wrappers on About carry the matching ids; smooth scrolling is enabled; a scroll margin compensates for the sticky header (56px md+ / 60px below md).
- The gallery's default tab (All) is already the gallery view, so no tab pre-selection is involved.
- Anchor ids and the scroll-margin class vocabulary live in one shared landing lib module consumed by both the links and the sections.
- No rendered-visual change at the default state; the existing e2e data seams are untouched.

**Item 3: admin testimonials table truncation**

- The collapsed quote line truncates to a single line with an ellipsis: a max-width constraint on the identity column makes the existing truncate effective (the audit-log cell pattern is the prior art; the class vocabulary is pinned).
- The expanded behavior already holds (full quote in the panel, wrapping, collapsed line hidden) and is not changed. Row-click toggling is not changed.
- The stacked (below-700px) posture is verified to obey the same law.
- Scope: the testimonials table only. Other tables' truncating fields are short names/slugs where the latent flaw never bites; hardening them is out of scope.

**Item 4: the hero image feature**

- New media purpose `site-hero` (fifth enum entry): JPEG-only (the default photo content types, no new MIME branches), the shared 10 MiB cap, final keys under `brand/` alongside the logo.
- The settings singleton gains a hero image key column (new migration; the table currently carries only the logo key). Raw keys never leave the API; the read schema gains a nullable resolved hero image URL.
- Save side extends the full-object PUT with the same tri-state law as the logo: absent = unchanged, null = clear, staging string = bind, committed through the shared commit contract with the `site-hero` purpose; the replaced object is deleted after commit.
- Empty-slot law (owner ruling Q11): the null slot falls back to the incumbent home-page photo constant on the landing; the hero is never blank; Remove means "back to the studio's photo". The incumbent public asset stays in place as the fallback.
- New nullable content field `heroImageAlt`, defaulting via the shared resolver to today's hero alt copy (de-dashed by this round's sweep), editable in the same field row (owner ruling Q14). Plain content field, no tri-state.
- Admin field (owner ruling Q13): in the Home-kickers card of the Site tab (not the Brand card), with the logo field's anatomy (preview of the current hero, Upload, Remove, "JPG, up to 10 MiB." copy) reusing the shared cover-upload helper with the `site-hero` purpose.
- The hero stays fixed object-cover centered; no focal-point control (disclosed limitation, can be added later if an upload crops badly).
- The admin editor state carries the hero key tri-state beside the logo's.

**Item 5: Site tab mobile fix**

- The shared Site-tab field Row stacks below `sm`: label above input, input full-width; from `sm` up the side-by-side layout (fixed label column) is unchanged (owner ruling Q9).
- Inputs keep their compact height for consistency with every other admin screen (owner accepted the assumption; "tight" was read as width).
- Mobile spacing tightening is scoped to the Site tab only: its cards' padding/gaps at small sizes. The global shell padding and the shared Card primitive are untouched (owner ruling Q10).
- The responsive posture and the spacing vocabulary are pinned as class vocabulary.

**Process**

- Full spec → tickets loop (owner ruling Q6 = c); tickets carry the `Handover polish:` title prefix; execution shape per branch/PR comes out of ticket slicing.
- After merges: the standard v1 picks (the handover artifact is v1); the sweep's v1 pick may conflict and is handled per the picks runbook.
- `pnpm check` stays green throughout; floors are updated where copy pins change.
- docs/progress.md is updated at round end; graphify is updated after code changes.

## Testing Decisions

- Good tests here assert external behavior at existing seams, not implementation details: the suites already pin copy, class vocabulary, and contract shapes; this round extends them rather than introducing new test styles.
- Two new seams (owner-confirmed 2026-11-22):
  - The em-dash gate script: a repo-level CI check listing offending files; plus the existing copy-pinning suites (types defaults pins, landing/admin lib-seam copy pins) updated in place as the sweep's safety net.
  - The About-anchor vocabulary: a landing lib-seam module pinning the anchor ids + scroll-margin classes, consumed by both surfaces.
- Existing seams extended, no new ones:
  - Testimonials truncation: class-vocabulary pin in the admin lib-seam suite (the brand-lockup class-vocab precedent; audit-log cells as prior art).
  - Hero feature: types (schema/defaults/resolver pins), api (purpose-aware commit pins and MIME-rule pins per the service-covers precedent), admin (the settings editor-state tri-state seam), landing (the fallback-law pin on the incumbent constant).
  - Site tab fix: class-vocabulary pins for the Row responsive posture and the spacing vocabulary in the admin lib-seam suite.
- Prior art: the landing lib-seam suite, the admin lib-seam suite, the types suite, the api vitest floors, the service-covers purpose-aware commit pins, the audit-log constrained cells.
- `pnpm check` remains the commit-green verdict for touched packages. A red visual baseline after copy changes is re-baselined per the established visual-suite procedure; items 2 and 5 should produce no baseline drift at default state (2 changes nothing rendered; 5 changes only narrow-viewport admin, outside the baselined postures).

## Out of Scope

- Rewriting git history; sweeping `.agents/skills/**` or `graphify-out/**`.
- Any database data pass on live rows (the seeded catalog text and existing settings rows keep their current content; owner ruling Q5 = c).
- En-dash removal.
- Hero focal-point / object-position control.
- Hardening other admin tables against the latent truncation flaw.
- Inserting the 12 drafted testimonials (awaiting the owner's call; they will be delivered de-dashed).
- Admin table responsive redesign beyond the Site tab spacing fix.
- Deploy/teaser mechanics (deploys ride CI after merges per the house pattern).

## Further Notes

- The sweep is the round's largest diff by far (~26k occurrences across ~620 author-written files); it should stand alone as its own branch/PR so the code items review cleanly beside it.
- Product copy carrying em dashes that this round rewrites: the home testimonials CTA label ("More kind words \u2014 and share your own"; `\u2014` is escape notation for the original em dash) and the hero alt text.
- The hero feature is the only item touching the schema (one migration) and the API surface; everything else is app-local.
- Ticket titles use the `Handover polish:` prefix (owner's prefix preference for issue-list scannability).
