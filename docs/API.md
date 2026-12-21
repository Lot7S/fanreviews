# FanReviewz REST API

P4 draft for review · [Security](SECURITY.md) · [Data model](DATABASE.md) · [Decisions](DECISIONS.md)

All paths below begin with /api/v1. This contract proposes behaviour for the approved feature set. Later-release routes stay disabled until their permissions and tests ship.

## Request rules

- Serve JSON over HTTPS except image uploads and OAuth redirects. Use camelCase fields, decimal strings for bigint IDs, YYYY-MM-DD for viewing dates and RFC 3339 UTC timestamps for instants. Reject unknown input keys. Never accept an actor ID, role or verification status from a member form.
- G allows guests, M requires an active member, A requires an active administrator. “Own” always means the session member. Admin access does not confer ownership. Apply visibility and block checks before pagination or serialization.
- Return 200 with a data envelope for reads and updates, 201 plus Location for created resources, 202 for queued work and 204 with no body for deletes. OAuth uses redirects. Lists return data arrays and nextCursor, null at the end. Default limit 20, maximum 50. Bind opaque cursors to filters and ordering, with ID as the last tie-breaker.
- Require X-CSRF-Token on all JSON and multipart writes, including login. Obtain it from GET /session and refresh after session rotation. See [session lifecycle](SECURITY.md#session-lifecycle).
- For signed-in POST operations creating content, importing titles, recording views, reporting or moderating, require an Idempotency-Key UUID. Scope by actor, method and path. Atomically reserve the key, compare normalized request fingerprints and store the resulting resource reference for 24 hours. Replay the result only after rechecking permissions. Return 409 for a different payload or a pending operation. Never persist credentials in this ledger.
- PUT sets a desired state. Repeating it must not duplicate activity or alerts. PATCH changes only supplied fields. Require If-Match using the last returned ETag for edits to existing reviews and admin decisions. Use If-None-Match: * to create a review. A stale version requires a refresh. Repeating a delete of an absent personal relationship returns 204.

## Example journey

A guest opens GET /titles/42. The response separates the raw average from the number of written opinions. There is no public weighted score.

```json
{"data":{"id":"42","name":"Example Film","format":"movie","verification":"verified","averageScore":90,"ratingCount":2,"writtenCount":1}}
```

After signing in, the member sends PUT /titles/42/my-review with the CSRF token and creation precondition. This example deliberately submits zero without a written opinion.

```json
{"score":0,"body":null,"spoiler":false}
```

The response is 201 with Location /api/v1/reviews/81 and an ETag. The title now has three ratings, a mean of 60 and one written opinion.

```json
{"data":{"id":"81","titleId":"42","score":0,"body":null,"spoiler":false,"author":{"id":"9","username":"viewer"}}}
```

A fractional rating produces 422. Preserve the draft on the client.

```json
{"error":{"code":"INVALID_INPUT","message":"Enter a whole rating from 0 to 100.","fields":{"score":"INTEGER_REQUIRED"},"requestId":"req_42"}}
```

## Release 1

### Identity and profiles

| Access | Method and path | Input and result |
|---|---|---|
| G | GET /session | Member summary or null and csrfToken. Never cache. |
| G | POST /auth/register | email only. Generic 202. Send verification for eligible registrations. |
| G | POST /auth/verify | token, username and password. Create verified member, then require login. |
| G | POST /auth/login | email, password. Rotated session, 204. Refresh GET /session. |
| G | POST /auth/google/start | Form POST with csrf. Redirect to provider. Signed-in members confirm identity. |
| G | GET /auth/google/callback | Validate code, state and pending intent. Redirect to internal destination or username setup. |
| G | POST /auth/google/complete | Pending verified Google identity plus chosen username. Finish registration. |
| M | POST /me/reauth | Confirm local password or use Google start with reauthentication intent. |
| M | POST /me/identities/google/start | Recent confirmation required. Form POST with csrf redirects to provider. Callback binds to same member. |
| M | POST /me/identities/local | Recent confirmation, verified account email and new password. Reject existing local identity. |
| G | POST /auth/forgot-password | email. Same 202 response for all eligible and ineligible requests. |
| G | POST /auth/reset-password | token, newPassword. Revoke sessions, return 204. |
| M | POST /me/password | currentPassword, newPassword. Revoke sessions and require login. |
| M | POST /auth/logout | Destroy current session, clear cookie, return 204. |
| G | GET /members/:id | Public profile and permitted counts only. |
| M | GET, PATCH /me | Private profile. Send username and bio together. Image fields follow in M3. |
| M | DELETE /me | Recent confirmation and explicit confirmation header X-Confirm-Delete: yes. Delete member data and revoke sessions, 204. Extend cleanup as dependent tables arrive. |

### Catalogue and discovery

| Access | Method and path | Input and result |
|---|---|---|
| G | GET /titles | q, year, format, classification, genre, minScore, sort. Search locally. Sort by newest, highest, mostRated, mostReviewed, trending or weekly when enabled. |
| G | GET /titles/:id | Canonical metadata, score or null, counts, verification and artwork. Return canonical ID for old links. |
| G | GET /titles/:id/seasons and GET /seasons/:id/episodes | Ordered series metadata. |
| M | GET /catalogue/tmdb | q and optional year. Provider matches and local IDs if known. Provider failure leaves local catalogue usable. |
| M | POST /titles/import | mediaType, externalId. Fetch authoritative metadata server-side. 200 existing or 201 new. |
| M | POST /images | Multipart file and purpose avatar, cover or poster. Return owned image ID. |
| M | POST /titles | name, releaseYear, format, genreIds, classificationIds, synopsis, posterId. Return 409 with candidate IDs for possible duplicates. Explicitly confirmed distinct matches may proceed. Publish unverified. |
| G | GET /reviews | Optional titleId or memberId. Newest visible written opinions only. |
| G | GET /reviews/:id | Public contribution with spoiler text withheld. |
| M | GET, PUT, DELETE /titles/:id/my-review | Own contribution. PUT requires score 0–100 integer, optional body up to 1,000 characters and spoiler boolean. Blank means null. DELETE removes contribution. |
| G | GET /reviews/:id/reveal | Explicit user action. Return visible text only after fresh permission check. Never cache. |
| M | POST /me/viewings | titleId, optional episodeId, watchedOn and minutes. Unknown date stays null. |
| M | POST /reports | targetType, targetId, reason. Return report receipt without moderator notes. |

### Administration

| Access | Method and path | Input and result |
|---|---|---|
| A | GET /admin/reports and GET /admin/reports/:id | Filter queue by state. Detail includes evidence and version. |
| A | PATCH /admin/reports/:id | Decision, reasonCode and expected target version. Resolve and audit together. |
| A | GET /admin/titles | Filter by verification. Include versions. |
| A | PATCH /admin/titles/:id | Correct allowed metadata or approve, with reasonCode. |
| A | POST /admin/merges/preview | sourceId, destinationId. Return versioned conflict list without modifying titles. |
| A | POST /admin/merges | Both IDs, conflict resolutions, reasonCode and preview ETag. Lock, recheck and merge or abort. |
| A | GET /admin/members/:id | Moderation summary, account state and version. |
| A | PUT /admin/members/:id/status | active or suspended and reasonCode. Revoke sessions on suspension. |
| A | PUT /admin/reviews/:id/status or /admin/comments/:id/status | removed or active and reasonCode. Check content version. Refresh aggregates. |

## Later releases

| Access | Method and path | Contract |
|---|---|---|
| M | GET /me/library and PATCH /me/library/:titleId | Filter or set onWatchlist, favourite and progress. Rating an unfinished series never completes it. |
| M | GET, PUT /me/visibility/:collection | private or public per collection. Missing settings mean private. |
| G | GET /members/:id/library/:collection | Only public collections or own data. |
| M | PUT, DELETE /me/following/:id or /me/blocks/:id | Set relationship to target member. Blocking severs follows in both directions. |
| G | GET /members/:id/followers or /members/:id/following | Paginated permitted profiles. |
| M | GET /feed | Newest visible written reviews from followed members. |
| M | PUT, DELETE /reviews/:id/like | Set own like. At most one notification per transition. |
| G | GET /reviews/:id/comments and GET /comments/:id/reveal | Thread or explicit spoiler reveal. |
| M | POST /reviews/:id/comments | body, spoiler, optional parentId from same thread. |
| M | PATCH, DELETE /comments/:id | Own comment. Preserve reply structure on deletion. |
| M | GET /me/notifications and PUT /me/notifications/:id/read | Own inbox only. Recheck visibility and blocks. |
| M | GET /members/:id/taste-match | sharedCount, percentage or null below five, eligible recommendations. |
| M | GET /discover/for-you | Filter suggestions by viewing history, visibility and blocks. |
| G | GET /discover/pick | Catalogue filters plus mood, maxMinutes, excludeWatched, watchlistOnly. Personal filters require login. Return data null when nothing matches. |
| M | GET /me/wrapped/:year | Private recap with period and estimates. Share a user-approved export without exposing a private endpoint. |

## Failure contract

| HTTP | Handling |
|---|---|
| 400, 422 | Malformed request or invalid fields respectively. Return safe field codes. |
| 401, 403 | Missing or expired authentication, or forbidden action including failed CSRF validation. |
| 404 | Absent or concealed resource. Do not reveal private existence. |
| 409 | Duplicate candidate, unresolved merge, invalid transition or retry conflict. |
| 412, 428 | Stale or missing write precondition. Refresh before retrying. |
| 413, 415 | Body exceeds limit or unsupported media type. |
| 429 | Include Retry-After in seconds. |
| 500, 503 | Unexpected failure or unavailable dependency. Return request ID without internals. |

Test each protected operation as guest, owner, unrelated member and suspended member. Include administrator tests for privileged operations. Verify cached data does not survive account switching. See [security checks](SECURITY.md#release-checks).
