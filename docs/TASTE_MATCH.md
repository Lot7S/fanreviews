# FanReviewz Taste Match

P6 · [PRD section 8](PRD.md) · [API](API.md) · [Database](DATABASE.md)

**Question answered** — How closely did two viewers score the same titles? A 94% match describes past agreement. It is not a 94% probability that either viewer will enjoy a future recommendation.

## Calculation

1. Derive viewer A from the session. Resolve member B from the profile route. Reject self-comparisons. Check both accounts, visibility and blocks in both directions before computing a count.
2. Join current, visible, active ratings on canonical title ID. Include rating-only entries and valid zeroes. Exclude hidden or removed contributions, deleted accounts, duplicate aliases and merge snapshots. A series counts once regardless of episode progress. Proposed default includes visible pending titles because this is a personal comparison.
3. Let n be the number of shared titles. For n below five, return the count and a null percentage. Say “4 shared titles · 1 more needed” where appropriate. Do not estimate a percentage or substitute zero.
4. Otherwise compute **100 − sum(abs(A score − B score)) / n** with decimal division. Round the final value once to one decimal, half up. Display the shared count beside it. Keep full precision for any internal ordering.
5. Recompute on request initially. Edits, removals, merges, blocks and privacy changes must be reflected on the next authorized read. Never serve another member's cached result.

## Worked comparison

| Shared title | Viewer A | Viewer B | Absolute gap |
|---|---:|---:|---:|
| Last Orbit | 95 | 90 | 5 |
| Blue Hour | 88 | 92 | 4 |
| Wild North | 90 | 85 | 5 |
| Neon Rain | 92 | 88 | 4 |
| Sunfall | 85 | 95 | 10 |

The gaps total 28. Their mean is 5.6 points. The profile shows **94.4% Taste Match · 5 shared titles**. Reversing the viewers yields the same score. Suggestions can differ by direction.

## Recommendations — proposed initial defaults

After reaching five shared titles, find verified titles B visibly rated at least 85%. Exclude titles A has rated, marked completed or recorded as watched. Keep unwatched watchlist items eligible and indicate when saved. Do not infer completion from a series rating. Offer a link to the title, a save action and an option to follow B.

Sort by B's score descending, then valid community rating count descending and numeric title ID ascending. Return up to six. Do not inspect B's private watchlist, favourites or viewing history. Explain each suggestion with an authorized rating, such as “Amaka rated this 96%”. When none qualify, show the compatibility result and offer discovery. Keep these thresholds separate from the match formula.

For a later For You feed, deduplicate by surviving title ID and apply the same privacy checks. Define how multiple viewers' opinions combine before using the pair score to order that feed. Avoid ranking people on a tiny overlap without showing the evidence.

## API and tests

GET /api/v1/members/:id/taste-match requires an active session. Use no-store. Return 401 without a session, 422 for self and 404 for unavailable or blocked profiles. Do not leak shared counts in an error. A successful response below threshold can look like this.

```json
{"data":{"sharedCount":4,"percentage":null,"recommendations":[]}}
```

| Case | Expected result |
|---|---|
| No common titles, or only four | Null percentage and empty suggestions |
| Five equal pairs including zero | 100% across five |
| Five pairs of 0 and 100 | 0% across five, distinct from a missing result |
| Worked example with last score changed from 95 to 85 | 96.4% across five |
| Remove one rating from the original five | Four shared and null percentage |
| Two aliases merge into one of five | Recount distinct surviving titles after conflict resolution |
| Block after a successful match | No percentage, count or suggestions returned |
| Only B's private favourites change | Match and recommendations stay unchanged |

The measure rewards similar scoring habits. Two generous reviewers may match closely even with weak evidence about genre preference. Preserve the sample size and avoid implying certainty.
