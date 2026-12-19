# API

The backend context: owns the data model and every read/write to it. The terms below are the project's canonical vocabulary, other contexts reference this file instead of redefining them.

## Language

**Branch**:
One of the studio's three physical photography locations.
_Avoid_: store, location, studio (unqualified)

**Service Package**:
A catalog offering with a name, description, price, duration, and cover image. Its fixed contents are its Inclusions; paid extras attach as Add-on Services.
_Avoid_: plan, product, offering, package (unqualified, collides with npm packages)

**Inclusion**:
A fixed item or privilege bundled with a Service Package at no extra charge, framed pictures, prints, wardrobe/accessory use.
_Avoid_: freebie, bundle, "what's included" (in prose)

**Add-on Service**:
An optional paid extra (hairstyle, makeup) that can be attached to an offering; only the add-ons configured to apply to a Studio Service apply to it (the applicability matrix ships in the schema).
_Avoid_: service (unqualified), extra, option

**Studio Service**:
A standalone studio offering offered at the Branches where it is enabled (photo recovery, tarpaulin & bulletin printing, portraits & ID photo, picture framing). Not a Service Package (which bundles Inclusions) and not an Add-on Service (which attaches to an offering).
_Avoid_: service (unqualified), other service, ancillary service

**Appointment**:
The record type for a customer's reserved time at a Branch for a Service Package or a Studio Service, optionally with Add-on Services. The tables ship as inert schema: documentation of the data model; no runtime path reads or writes them.
_Avoid_: reservation, order

**Status**:
The lifecycle state of an Appointment, the closed set pending, confirmed, completed, cancelled, no-show, defined in `packages/types`.
_Avoid_: ad-hoc state strings ("done", "closed")

**Kind**:
The kind of an Appointment, scheduled, walk-in, or visitation, describing how the session happens. Independent of Status: a walk-in Appointment is still pending, confirmed, and so on.
_Avoid_: type, mode, channel

**Walk-in flag**:
Per-Branch boolean marking whether that Branch accepts customers without an Appointment.
_Avoid_: walkinEnabled, acceptsWalkins (in prose)

**Print size**:
A standard print dimension the studio offers (e.g. 1x1, 2x2, 2R, 8R), managed as a lookup with a description; print Inclusions reference it.
_Avoid_: size (unqualified), format

**Print finish**:
The finishing applied to printed Inclusions, currently laminated or raw. Not stored per line: framed pictures are laminated, loose prints are raw.
_Avoid_: lamination, coating

**Session**:
The auth record the API verifies on gated routes: BetterAuth's session row over the shared tables, presented as an `Authorization: Bearer` token and checked by `requireSession` (ADR-0004), never a cookie crossing apps, never a hand-rolled token lookup.
_Avoid_: JWT, cookie, auth context

**Attire**:
The wardrobe context a framed picture or print is shot in, stored atomically (Toga, Filipiniana, Executive, Uniform); combined contexts like Filipiniana/Executive are Inclusions linked to multiple Attire rows in catalog order.
_Avoid_: outfit, costume, wardrobe (that is the usage Inclusion)

**Frame**:
One physical frame bundled with a Service Package, numbered per package (catalog "Frame 1/2/3"; unlabeled frames number in listed order). A frame holds one or more framed pictures; today every catalog frame holds exactly one. Distinct from loose picture Inclusions.
_Avoid_: framed picture (that is the Inclusion inside a Frame), frame size (that is the Print size of the framed picture)

**API client**:
The shared package (`@sevendays/api-client`) through which both apps call this API, the only supported path; frontends never hand-roll calls to it.
_Avoid_: SDK, fetcher, wrapper

**Deactivated (Service Package)**:
Hidden from the landing site by catalog action, never destructive; historical records referencing it stay untouched.
_Avoid_: deleted, archived, cancelled (for packages)

**Deactivated (Studio Service)**:
The same catalog action for a Studio Service. Independent of Branch applicability: a service can be active yet offered at only some Branches.
_Avoid_: deleted, archived, cancelled (for catalog offerings)

**Deactivated (Lookup)**:
The same catalog action applied to Print sizes and Attires, with a lookup-specific rule on public reads: a deactivated Attire trims from its Inclusion's attire list (the Inclusion still renders, even with none left), while a deactivated Print size hides its referencing Inclusions entirely. Staff reads always see the full composition.
_Avoid_: deleted, archived, disabled

**Lookup**:
A shared reference entity that Inclusions resolve values against, Print size and Attire. Frame is not a lookup: it is numbered within, and owned by, its Service Package.
_Avoid_: dictionary, reference table

## Gallery & testimonials

**Gallery Photo**:
A single photograph in the studio's gallery, shown in the landing site's about grid; each belongs to at most one Gallery Category, and an uncategorized photo is visible to staff only.
_Avoid_: picture (unqualified, collides with framed-picture Inclusions), image, media

**Gallery Category**:
A staff-managed grouping of Gallery Photos, one tab of the about grid, shown in a fixed order. A photo belongs to at most one category.
_Avoid_: album, collection, tag

**Image**:
A picture stored for the site. A Gallery Photo has an Image; a Service Package, Branch, or Studio Service has a cover Image; the site has a logo Image.
_Avoid_: asset, media, file

**Original**:
A file exactly as the staff member supplied it, before any Rendition is derived from it.
_Avoid_: upload, source file, master

**Rendition**:
A copy derived from an Original, or from a wider Rendition, at a chosen width and format, in the form the site displays.
_Avoid_: variant, derivative, resize

**Thumbnail**:
The Rendition shown in admin at 400 px width.

**Testimonial**:
A structured customer quote, the quote text, the person attributed, and a display position, rendered in the landing site's about slot.
_Avoid_: review, story (that is owner copy), blurb
