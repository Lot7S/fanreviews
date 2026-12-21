# FanReviewz | Product requirements

**Version 1.0 · Draft for owner review · Based on Product Blueprint v1.1**

*Real fans. Honest reviews.* is the working tagline. The domain is undecided.

## 1. Product goal

Help someone decide what to watch by showing what other viewers thought, how many people rated a title and whose taste overlaps with theirs. Give viewers an easy way to contribute after watching, even if they only want to leave a score.

The first release succeeds when a guest can discover a title, understand its community rating and read spoiler-safe opinions, then sign in and contribute a rating that another visitor can see. The full product adds a social network, personal collections and personalized discovery.

## 2. Proposed delivery order

The whole scope below is approved in principle. The order and detailed defaults marked as proposals are open for review.

| Milestone | What users can do |
|---|---|
| First public release | Browse all supported content, search, discover, read and publish reviews, use accounts, report content and access basic profiles. Administrators can moderate submissions and accounts. Record dated activity for future recaps. |
| Personal library and community | Track viewing, save favourites, follow people, like reviews, discuss titles, block users, receive notifications and browse a following feed. |
| Personalized discovery | Compare tastes and get recommendations through Taste Match and Pick My Movie. |
| Annual recap | View and share FanWrapped in December. |

Direct messaging is deferred. Season and episode reviews require a separate decision. New ideas enter the roadmap before implementation.

## 3. Who can do what

- **Guests** can search, browse public profiles, read public reviews and comments, open shared links and use guest discovery filters. Prompt for sign-in when they try to contribute. Return them to the original title after sign-in.
- **Members** can submit titles, manage their own ratings and reviews, personalize their library, interact with other members and report abuse.
- **Administrators** can review reports, approve or correct titles, merge duplicates, remove inappropriate content and suspend accounts. Moderation actions must be attributable to an administrator.

Enforce ownership and permissions on the server. A member cannot edit another person's review by changing a request identifier.

## 4. Find or add a title

1. Search the existing catalogue first. Show poster, title, release year and format to distinguish remakes.
2. Offer external matches from TMDB. Import the selected title with available artwork, description, genres, dates, credits and runtime. Keep the provider, media type and provider ID together.
3. If no match exists, allow manual entry with title, year, format, genres, description and poster upload. Suggest possible duplicates using normalized names, year and format. A similar name alone must never force a merge.
4. Publish a manual entry immediately with a visible **Unverified** badge. Allow ratings and reviews while approval is pending. Exclude it from official rankings until approved.
5. Give every title one canonical detail page with metadata, community score, rating count, written reviews and relevant actions. Link each written review to its author and title.

**Coverage.** Movies and series are formats. Anime and documentary are classifications that can apply to either format. Support discovery by all four audience-facing categories. Series pages show seasons, episodes and production status when available. Initially rate the whole series.

**Duplicate handling.** Repeated imports of the same external title must return the existing record. When an administrator merges duplicates, preserve links, collections and reviews. Flag conflicting ratings from the same person for resolution before completing the merge. Never count both.

## 5. Rate and review

- Require a score from 0% through 100%, inclusive. A score of zero is valid. Written text is optional and limited to 1,000 characters. Treat whitespace-only text as absent.
- Allow one active contribution per member per title. Editing replaces the previous score. Deleting removes it from the aggregate. Support positive and negative opinions equally.
- Include rating-only contributions in the average and rating count. Exclude them from written review feeds. Show the number of written reviews separately.
- Display the author's username or nickname, score and date on each written review. Use the unique username to distinguish similar display names.
- Allow spoiler flags on reviews, comments and replies. Hide flagged text until the reader chooses **Reveal**. Keep it out of previews, notifications and shared-link descriptions.
- Show **No ratings yet** when the valid count is zero. Never display an unrated title as 0%.

## 6. Discovery and fair ranking

Provide a searchable catalogue, title pages and an independent feed of recent written reviews. Support genre, year, format, classification and rating filters. Keep newly added titles discoverable while they gather ratings.

| Surface | Ordering or rule |
|---|---|
| Community rating | Arithmetic mean of current valid scores, displayed with the count |
| Highest rated | Eligible titles sorted by weighted score, descending |
| Most rated / most reviewed | Distinct active ratings / active written reviews respectively |
| Recently added / recently reviewed | Newest title additions / newest published written reviews |
| Trending | Recent engagement from distinct participants, with older activity losing weight |
| Popular this week | Engagement over the last seven days |
| Following / For You | Followed reviewers / recommendations based on viewing preferences and taste overlap |

### Highest-rated leaderboard

Use the approved starting rule **W = (v × R + 50 × C) / (v + 50)**. Here, v is the valid rating count, R is the title's mean and C is the platform-wide mean of valid individual ratings. The starting weight of 50 is configurable. Use the same C for every title in a ranking run.

- Only verified titles with at least 10 valid ratings qualify. Keep the threshold configurable. If none qualify, show an explanatory empty state and offer recent titles.
- Compare unrounded scores. Break ties by higher rating count, then stable title ID. Display the actual community average on cards and explain why leaderboard order can differ.
- Exclude removed or invalidated ratings. Recompute affected results after edits, deletion, invalidation and merges. Flag unusual activity for review.
- With C = 70%, a single 100% rating gives W = 70.59 and is ineligible. Ten 100% ratings give 75.00. Two thousand ratings averaging 95% give 94.39. The established title ranks above both.

Document engagement weights, time decay and abuse controls before enabling trending. Avoid presenting the same list under multiple labels.

## 7. Accounts, library and community

**Accounts.** Support email and password registration, Google sign-in, login, logout, password change and recovery, profile editing and account deletion. Profiles include a unique username, avatar, cover, bio, review history, followers and following. Respect privacy settings for personal collections and likes.

**Library.** Support watchlist, watched and favourites. A published rating moves a title from watchlist to watched. For series, track episodes and viewing states including watching, completed, on hold and dropped. Approved exception for series ratings is to preserve explicit progress until the viewer marks the series complete.

**Community.** Allow one-way follow and unfollow, like and unlike, comments, replies and shareable review and title links. The following feed shows reviews by followed accounts. Notify members about new followers, likes, comments and replies. Prevent duplicate follows and likes.

**Safety.** Provide blocking and reporting on relevant profiles and content. Blocked users cannot initiate new interactions with the blocker. Administrators can inspect reports, resolve them with a reason, remove abusive material and revoke suspended accounts' access. Negative scores alone are never grounds for removal.

## 8. Signature features

### Taste Match

Compare titles rated by both members. Require five shared titles. Below that threshold, show the shared count and explain how to unlock a match. Otherwise calculate **100 minus the mean absolute difference in percentage points**. Display the shared count alongside the result. Differences of 5, 4, 5, 4 and 10 produce 94.4% across five titles.

Suggest titles the other member loved that the viewer has not watched. Respect collection privacy and blocks. Allow a viewer to open the title, follow the reviewer or save a recommendation.

### Pick My Movie

Guests can filter by mood, genre, content type, runtime, minimum community rating and release year. Members can exclude watched titles or restrict results to their watchlist. Randomly choose from matching titles. Offer details, reviews, saving and another pick. If nothing matches, suggest relaxing a filter and preserve current choices.

### FanWrapped

Generate a personalized recap each December. Capture dated viewing activity, completions, ratings and reviews from the first release. Distinguish watch dates from review dates. Never infer that a title was watched this year solely because it was reviewed this year.

Show available totals, estimated viewing time, favourite genres, top titles, review activity and taste connections. Label estimates, omit unsupported statistics and let members preview what they share. Include the covered date range.

## 9. Experience and implementation constraints

- Use a responsive, dark cinematic layout with prominent posters, readable review cards and visible reviewer identities. Use Space Grotesk for headings and Inter for body text.
- Use #0D0F14 for backgrounds, #181B23 for surfaces, #FF6B35 for primary accents, #FACC15 for ratings, #F5F5F7 for text and #9CA3AF for secondary text. Ensure legible contrast, keyboard navigation, visible focus and text equivalents for visual scores.
- Provide loading, empty, failure and retry states. If external search fails, keep existing titles available and offer manual submission.
- Use the approved TypeScript monorepo, React/Vite frontend, modular Express API and PostgreSQL database. Use server-side sessions and persistent image storage. Keep credentials out of the repository. Detailed technology decisions belong in the architecture document.
- Confirm provider attribution and usage terms before public launch. Define account deletion, privacy, upload limits and activity retention before collecting real member data.

## 10. Acceptance checks

| Scenario | Expected result |
|---|---|
| Guest opens a shared review | Public content loads without login. Spoiler text remains hidden. |
| Two members import the same external title at once | Both reach one canonical record. |
| A member manually adds a documentary series | It appears immediately in both relevant categories with an unverified badge and no leaderboard position. |
| A member submits 0% without text | Count increases by one. No written feed item appears. |
| A member submits 1,000 then 1,001 characters | The first is accepted. The second is rejected without losing the draft. |
| Two scores are 80 and 100, then 80 changes to 60 | Mean moves from 90 to 80 with two ratings. Deleting the 60 leaves 100 from one rating. |
| A member attempts to edit another author's review | The server refuses the change and the original is preserved. |
| A verified title has nine ratings, then receives a tenth | Only the tenth makes it eligible. The weighted ranking example in section 6 passes. |
| A flagged spoiler appears in a reply | Neither the thread preview nor the notification reveals the text. |
| Two members share four ratings, then five | The percentage appears only after the fifth and includes the shared count. |
| No title meets all requested filters | No unrelated recommendation appears. The viewer can adjust filters. |
| A member reviews an older watch this year | The review counts this year. The viewing belongs to its recorded year. |

## 11. Database decisions and remaining questions

See [D13–D18](DECISIONS.md) and the [database design](DATABASE.md). Whole scores, configurable private collections, removal on account deletion, preserved series progress, verified identity linking and conflict resolution before merges are approved.

1. Which mood tags, runtime rules for series and minimum evidence should Pick My Movie use?
2. Which activity weights should drive trending, and how should the recap handle late December activity?
