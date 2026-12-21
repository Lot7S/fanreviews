# FanReviewz design system

P5 · Approved visual direction · [Requirements](PRD.md) · [Decisions](DECISIONS.md)

**Real fans. Honest reviews.** A visitor should recognize a title, see how many people rated it and read a real opinion before deciding what to watch. The approved mockup sets the visual direction. Dimensions and behaviour below are implementation targets pending browser testing.

## Brand and colour

Use the orange speech bubble with the play cutout and the exact wordmark **FanReviewz**. Keep Fan light and Reviewz orange on dark backgrounds. Use the full name for the accessible home link. Treat the icon as decorative inside that link. Reserve the mark alone for compact navigation.

| Role | Value | Contrast on canvas | Contrast on surface |
|---|---|---:|---:|
| Canvas | #0D0F14 | — | — |
| Raised surface | #181B23 | — | — |
| Primary action and wordmark | #FF6B35 | 6.76 | 6.07 |
| Community score | #FACC15 | 12.52 | 11.24 |
| Main text | #F5F5F7 | 17.60 | 15.81 |
| Supporting text | #9CA3AF | 7.55 | 6.78 |

Ratios are relative to 1 for opaque colours. Use canvas-coloured text on orange buttons. Place scores on an opaque dark backing over posters. Use a gradient behind hero text and switch to an opaque backing if an image makes text hard to read. Use icons plus text for errors, moderation state and spoiler warnings. Do not rely on hue alone.

## Type and layout

| Element | Typeface | Desktop size / line height | Compact size / line height |
|---|---|---|---|
| Feature title | Space Grotesk 700 | 56 / 60 | 36 / 40 |
| Section title | Space Grotesk 700 | 24 / 30 | 20 / 26 |
| Title card | Space Grotesk 600 | 17 / 22 | 16 / 22 |
| Reviews and form inputs | Inter 400 | 16 / 25 | 16 / 25 |
| Buttons and labels | Inter 600 | 14 / 20 | 14 / 20 |
| Secondary information | Inter 400 | 13 / 19 | 13 / 19 |

Values are CSS pixels at default zoom. Implement with relative units and system sans-serif fallbacks. Use tabular digits for percentages. Allow text enlargement and long titles without covering actions. Do not download fonts without approval.

- Use CSS variables for the palette, fonts, spacing and radii. Use CSS Modules for component styles. Spacing steps are 4, 8, 12, 16, 24, 32 and 48 pixels. Controls have 8px corners, posters 10px and large surfaces 16px.
- At 1024px and above, centre content within 1280px, use roughly 5% gutters, five posters per row and horizontal navigation. Feature artwork sits behind a left-aligned text column.
- From 650–1023px, use three or four posters and wrap navigation before labels collide. Below 650px, use two columns, 16px gutters and a second navigation row. Move artwork above text. At extreme zoom, allow one column.
- Use a 2:3 poster slot and reserve its size while loading. Keep the focal point in frame. Treat repeated decorative artwork as decorative and describe meaningful images.

## Component rules

**Navigation.** Home via the wordmark, Discover, Community, Pick My Movie, Watchlist and the signed-in profile. Guests see Sign in. Hide unavailable features until their release. Mark the active route with text emphasis and an underline.

**Title card.** The poster and title form one link. Place the score in the upper right and the rating count beside or below the title. Show format or genre and the year where needed to distinguish remakes. Give any save action a separate button. Unverified titles have a visible label.

**Scores.** Use gold percentage text on cards and a ring with adjacent count on details. A reader should hear “94 percent from 2,846 ratings”. Show “No ratings yet” for an empty sample. Keep the weighted leaderboard score internal. Label [Taste Match](TASTE_MATCH.md) separately with the shared count.

**Contribution.** Pair the slider with an editable whole-number input. Start unset for new contributions, prefill existing ones and accept zero. Show a live character counter, optional spoiler checkbox, preview and explicit Publish or Save action. Preserve the draft after a failed request. Keep flagged text out of previews until deliberately revealed.

**Interaction.** Use one primary action per task. Give controls at least 44px touch targets, visible keyboard focus and a descriptive accessible name. Use an offset focus ring that contrasts with both control and background. Restore focus after a dialog closes. Respect reduced motion. Announce results and errors without interrupting typing.

## Screen review checklist

| Surface | Primary path | Alternative state to verify |
|---|---|---|
| Home and Discover | Featured opinion → title → written reviews | Empty leaderboard offers newly added titles. Failed provider lookup keeps local search usable. |
| Movie and series | Read score and counts, save, rate, expand episodes | Missing artwork shows a placeholder. Rating a series preserves progress. |
| Review editor | Preview and submit score with optional text | Stale edit offers refresh without discarding the draft. |
| Community | Open review, reveal spoiler, like or reply | Removed comments keep reply context. Blocked activity disappears. |
| Profile and watchlist | Follow, inspect public collections, change own visibility | Private collections expose neither titles nor counts to others. |
| Taste Match and Pick My Movie | Compare overlap or choose a filtered title | Insufficient overlap shows progress. No eligible picks preserves filters. |
| Sign in and registration | Password or Google, return to intended title | Generic recovery response and field-specific input errors. |
| Moderation | Review evidence, preview decision, confirm reason | Stale versions stop the change. Require fresh proof for privileged actions. |

Test loading, success, empty, failure and retry at 320, 390, 768, 1024 and 1440px, plus keyboard-only and enlarged text. Check dark artwork and bright artwork. The approved concept uses illustrative data. Live artwork, exact font rendering and production accessibility still require verification.
