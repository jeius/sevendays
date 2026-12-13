# <Short spec name> Spec

*Copy this file to `docs/specs/YYYY-MM-DD-<slug>-spec.md`, replace every `<...>` placeholder, and delete these italic guidance lines. Write the spec so the decisions are settled: a plan written from it should need rulings only on execution detail, not on product behaviour. Keep the seven section headings below; add `###` subsections inside Implementation Decisions for large specs, as the milestone specs do.*

## Problem Statement

*State the problem from the user's seat first, then the constraint that makes it a development problem today. Name the current behaviour with its evidence (issue, shipped change, or observed failure), who it costs, and why leaving it alone is not acceptable. Supersede stale proposals explicitly here rather than silently.*

<Problem narrative. Name the issue or parent spec this work sits under, and any earlier proposal this spec replaces.>

## Solution

*Describe the decided behaviour end to end, in the order a user encounters it. Cover the defaults and the empty, failed, and ineligible states with the same care as the happy path, because those states are where implementations diverge. Name what stays unchanged in the same breath.*

<Solution narrative. Include rollout posture: what ships empty, off, or unseeded, and what gate must pass before anything publishes.>

## User Stories

*Numbered, one per observable behaviour worth pinning. Form: "As <actor>, I want <behaviour>, so that <outcome>." Cover visitors, staff, the owner, and maintainers where each truly has a stake. Every story here should be testable at a seam named under Testing Decisions; cut stories that only restate the solution.*

1. As <actor>, I want <behaviour>, so that <outcome>.
2. As <actor>, I want <behaviour>, so that <outcome>.
3. As <actor>, I want <behaviour>, so that <outcome>.

## Implementation Decisions

*Decision-complete bullets, not a task list. Each bullet settles one question a planner would otherwise have to guess: the model, the contract, the lifecycle, the failure behaviour, the cache, the audit, the edition posture. Quote ADR numbers where a decision rides an existing one. Record rejected alternatives inside the bullet that rejects them, with the reason.*

- <Decision, stated as a settled fact about the system.>
- <Decision. Name the ADR or prior ruling it follows, if any.>
- <Decision. State the honest bound where no stronger promise is made, for example a cache backstop instead of an immediacy claim.>

## Testing Decisions

*Name the existing seams that will carry the proof, and what each seam must observe. House law: extend existing seams rather than inventing new styles, assert externally observable behaviour rather than implementation detail, and keep browser-level evidence separate from `pnpm check` (ADR-0022). State what no test may require, such as a real bucket, live credentials, or a deployed environment.*

- <Existing seam>: <behaviours it must pin, including the failure and unchanged-state cases>.
- <Existing seam>: <behaviours it must pin>.
- Focused browser validation, kept separate from the commit-green check: <states and interactions to walk, on which editions and themes>.
- No new component test harness is introduced, unless this spec explicitly rules otherwise here: <the ruling and its reason>.

## Out of Scope

*Explicit exclusions, one per bullet, each with the reason or the owning ticket where one exists. Resolve neighbouring-feature ambiguity here so planners do not absorb it.*

- <Excluded work, and where it lives instead.>
- <Excluded work.>
- Deploying, publishing, or seeding production content, unless this spec rules otherwise here.

## Further Notes

*Provenance and delivery bookkeeping that does not belong in the decisions above: parent issues and specs, supersession, approval, the delivery breakdown with its blocking edges, rollout gates that are deliberately not a slice, and terminology. Link issues in full; live status belongs on the issues, not restated here.*

- Provenance: <parent issue or spec, and what it already decided>.
- Supersession: <earlier proposal or note this spec replaces, if any>.
- Approval: <who approved what, and when, including any owner answers recorded as "as recommended">.
- Approved delivery breakdown: <slices in order, with blocked-by edges recorded as native issue edges>.
- Rollout gate: <anything that must be ready and verified before first publish or use, where it is a gate and not a slice>.
- Terminology follows the project glossaries: <terms in their glossary senses, and any term this spec must never be described as>.
