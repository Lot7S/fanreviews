# FanReviewz ranking rules

P6 · [PRD section 6](PRD.md) · [Database](DATABASE.md) · [API](API.md)

## Highest rated

The approved rule protects the leaderboard from very small samples. A single perfect rating can appear on a title page but cannot put that title on the leaderboard.

1. Read one consistent snapshot. Resolve merged IDs to their surviving title. Include each valid active member/title rating once, whether or not it has written text. Exclude removed, archived, invalidated and deleted contributions and private merge history. Zero is valid.
2. For each title let v be its rating count, S its sum and R = S / v when v is positive. Count nonblank written opinions separately. With no ratings return null for the mean and zero for both counts.
3. Compute C as the sum of eligible individual scores across the platform divided by their count. Do this before applying search filters, genres or the ten-vote threshold. Never take an unweighted average of title means. Use the same C throughout a run.
4. Require a verified canonical title and v ≥ 10. Order by **W = (S + 50 × C) / (v + 50)** descending, then v descending, then stable numeric title ID ascending. Use PostgreSQL numeric arithmetic and keep precision until presentation. Both 10 and 50 are configurable starting values.
5. Return the public mean and counts. Proposed display rounds to one decimal, half up, dropping trailing zeros. Filter minimum scores using the unrounded public mean. Explain ordering with “Titles with more ratings carry more weight.” If nobody qualifies, offer recent additions without lowering the threshold.

**Pending moderation policy (O08).** Proposed launch default counts only active accounts and verified canonical titles toward C. Pending titles still show valid local ratings. Temporarily exclude suspended accounts from aggregates, restore eligible scores after reinstatement and never discard scores just for being negative. A report alone changes nothing. Confirm these choices before M6.

## Acceptance fixtures

Hold C at 70 for these independent examples. Displayed W below is rounded solely to illustrate the calculation.

| Status | v | R | W | Leaderboard |
|---|---:|---:|---:|---|
| Verified | 1 | 100 | 70.59 | No |
| Verified | 9 | 100 | 74.58 | No |
| Verified | 10 | 100 | 75.00 | Yes |
| Verified | 2,000 | 95 | 94.39 | Yes |
| Pending | 2,000 | 95 | 94.39 | No |

- A separate population with ratings [0, 100] and [100] produces C = 200 / 3, not 75. With no eligible population, return an empty leaderboard.
- Two titles averaging exactly C tie on W. The larger sample wins. Equal samples use the smaller numeric ID. Never compare rounded strings.
- When ten ratings drop to nine, remove the title from the board. On an edit, deletion, invalidation, verification, merge or account status change, recompute affected aggregates and C together. A changed C may reorder otherwise unchanged titles.
- Begin with database queries. If caching becomes necessary, tag results with calculation time and policy version. Bind pagination to the same ordering snapshot or request a refresh when it expires.

## Discovery lists

| List | Rule |
|---|---|
| Most rated | Valid rating count descending |
| Most reviewed | Active written count descending |
| Recently reviewed | First publication time of visible written text descending. Editing existing text does not bump it. |
| Recently added | Canonical creation time descending. Label unverified submissions. |
| Following | Newest visible written opinions by followed members, respecting blocks |

Break equal values by stable ID ascending. Official popularity and count leaderboards require verification. The ten-rating threshold applies specifically to Highest rated.

## Trending and weekly popularity — proposal O08

Measure participation rather than approval. Use a rolling seven-day UTC window ending at a fixed calculation instant. Include the start and exclude the end. Require a verified title and at least five distinct qualifying members. This proposed threshold is independent of the approved highest-rated minimum.

- At launch use the creation of a still-active rating as the qualifying event. A written review and its score constitute one event. Edits, repeated requests and restores do not reset the clock. Preserve the original timestamp on merges.
- Once social features ship, consider likes and comments on visible reviews. Count each member once per title using the strongest remaining contribution. Ignore self-likes, removed content and duplicate events. Do not use private library activity.
- Weekly popularity counts distinct participants. For trending, assign a base weight of 1 to a rating, 0.5 to a comment and 0.25 to a like. Multiply by 0.5 raised to the power of (age in hours / 24). Sum the strongest decayed event per member. Sort descending, then by distinct participants descending and numeric ID ascending.
- Five distinct ratings each exactly 24 hours old give a trending value of 2.5 and weekly popularity of 5. Repeating one person's action does not create a sixth participant. A one-hour burst from four people remains ineligible.
- Flag sudden coordinated activity for moderator review. Test repeated votes, delete/recreate behaviour and small-community bias before enabling this list. If evidence is sparse, feature recent reviews instead.
