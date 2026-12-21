# FanReviewz PostgreSQL design

P3 draft · [Decision history](DECISIONS.md) · [Architecture](ARCHITECTURE.md) · [Requirements](PRD.md)

The owner approved the six product rules in D13–D18. The physical design and handling of edge cases below are proposals for review. No SQL has been applied.

## Relationship map

Read each line from parent to child. A child points to one parent, or zero or one for optional references. A parent can have many children. The table dictionary below identifies both ends even in editors without Mermaid support.

```mermaid
erDiagram
    images |o--o{ members : avatar_id
    images |o--o{ members : cover_id
    members ||--o{ identities : member_id
    members |o--o{ sessions : member_id
    members ||--o{ account_tokens : member_id
    members |o--o{ images : owner_id
    members |o--o{ titles : submitted_by
    images |o--o{ titles : poster_id
    titles |o--o{ titles : merged_into
    titles ||--o{ external_titles : title_id
    titles ||--o{ title_tags : title_id
    tags ||--o{ title_tags : tag_id
    titles ||--o{ credits : title_id
    titles ||--o{ seasons : title_id
    seasons ||--o{ episodes : season_id
    members ||--o{ reviews : member_id
    titles ||--o{ reviews : title_id
    reviews ||--o{ review_history : review_id
    titles ||--o{ review_history : source_title_id
    reviews ||--o{ comments : review_id
    members |o--o{ comments : author_id
    comments |o--o{ comments : parent_id
    members ||--o{ review_likes : member_id
    reviews ||--o{ review_likes : review_id
    members ||--o{ library : member_id
    titles ||--o{ library : title_id
    members ||--o{ visibility : member_id
    members ||--o{ viewings : member_id
    titles ||--o{ viewings : title_id
    episodes |o--o{ viewings : episode_id
    members ||--o{ activity : member_id
    titles |o--o{ activity : title_id
    members ||--o{ follows : follower_id
    members ||--o{ follows : followed_id
    members ||--o{ blocks : blocker_id
    members ||--o{ blocks : blocked_id
    members ||--o{ notifications : recipient_id
    members ||--o{ notifications : actor_id
    reviews |o--o{ notifications : review_id
    comments |o--o{ notifications : comment_id
    members |o--o{ reports : reporter_id
    members |o--o{ reports : target_member
    titles |o--o{ reports : title_id
    reviews |o--o{ reports : review_id
    comments |o--o{ reports : comment_id
    members |o--o{ moderation_actions : admin_id
    reports |o--o{ moderation_actions : report_id
    titles |o--o{ moderation_actions : title_id
```

## Table dictionary

Each row lists the primary key first. A comma in that column means a composite key. An arrow (→) identifies a foreign key to the named table's id. A question mark marks a nullable column. Other columns are required. Use bigint identity IDs, matching bigint references, text for labels and opaque keys, boolean flags, integer counts and timestamptz for instants. Include created_at on every row and updated_at on mutable records. Use checked text values for named states. Index referencing columns unless a suitable leading index already covers them.

| Table | Primary key | Other fields | Rules and access paths |
|---|---|---|---|
| members | id | username, email, role, state, bio?, avatar_id → images?, cover_id → images? | Unique normalized username and verified login email. Roles member/admin, states active/suspended/deleting. |
| identities | id | member_id → members, provider, subject, password_hash? | Unique (provider,subject) and (member_id,provider). Local requires a hash, Google forbids it. Link only after proof of both identities. |
| sessions | sid | member_id → members?, sess json, expire timestamptz | Index expiry and member. Proposed adapter must populate member_id for authenticated sessions. |
| account_tokens | digest | member_id → members, purpose, expires_at, used_at? | Consume once before expiry. |
| images | id | owner_id → members?, asset_key, purpose | Unique Cloudinary key. Separate personal images from catalogue assets. |
| titles | id | name, normalized_name, release_year?, format, verification, synopsis?, runtime_minutes?, submitted_by → members?, poster_id → images?, merged_into → titles? | Movie or series. Pending, verified or merged. Only merged rows have a redirect. No self redirect. Positive runtime when known. |
| external_titles | provider, media_type, external_id | title_id → titles | One external identity maps to one title. Index title_id for reverse lookup. |
| tags | id | kind, label | Unique kind and label. Genre, classification or mood. |
| title_tags | title_id → titles, tag_id → tags | — | Reverse index (tag_id,title_id). |
| credits | id | title_id → titles, person_key, display_name, role | Unique title, stable person key and role. Actor or director. |
| seasons | id | title_id → titles, season_no | Unique title and nonnegative season number. Series only. |
| episodes | id | season_id → seasons, episode_no, name?, runtime_minutes? | Unique season and episode number. |
| reviews | id | member_id → members, title_id → titles, score, body?, spoiler, state, written_at? | Unique member and title across all states. Active, removed or archived. See score rules below. |
| review_history | id | review_id → reviews, source_title_id → titles, score, body?, spoiler, reason, recorded_at | Private snapshots during merge conflict resolution. Never counted. |
| comments | id | review_id → reviews, author_id → members?, parent_id → comments?, body?, spoiler, state | Composite parent reference keeps replies on same review. Tombstones have no author or text. |
| review_likes | member_id → members, review_id → reviews | — | Reverse index (review_id,member_id). |
| library | member_id → members, title_id → titles | progress?, on_watchlist, favourite | Progress watching, completed, paused or dropped. Independent favourite flag. |
| visibility | member_id → members, collection | audience | Watchlist, watched and favourites default private even if row absent. Member can set public. |
| viewings | id | member_id → members, title_id → titles, episode_id → episodes?, watched_on date?, minutes?, request_id | Unique member and request ID. Allow rewatches. Episode must belong to title. |
| activity | id | member_id → members, title_id → titles?, kind, occurred_at, request_id | Unique member, request ID and kind. Store no review text. Exclude edits from new review counts. |
| follows | follower_id → members, followed_id → members | — | No self follow. Reverse index for followers. |
| blocks | blocker_id → members, blocked_id → members | — | No self block. Reverse index for incoming blocks. |
| notifications | id | recipient_id → members, actor_id → members, event_key, kind, review_id → reviews?, comment_id → comments?, read_at? | Unique recipient and event key. Resolve previews at read time. |
| reports | id | reporter_id → members?, target_member → members?, title_id → titles?, review_id → reviews?, comment_id → comments?, reason, state | Exactly one target while open. Close before detaching a deleted target. |
| moderation_actions | id | admin_id → members?, report_id → reports?, title_id → titles?, action, reason_code, occurred_at | Record decision and actor. Retention policy pending. |
| asset_cleanup | asset_key | attempts, next_attempt_at | Durable retry queue for unreferenced uploads. |

Asset cleanup runs independently of application rows. Queue a key only after confirming that no live record needs it. Catalogue entries can outlive their submitter. Before launch decide when submitted artwork must be replaced or removed.

## Constraints and query paths

- **Scores.** Accept only integer-valued inputs from 0 through 100 in the API. Use unconstrained PostgreSQL numeric with a check that score equals trunc(score) and lies between 0 and 100. This catches fractional writes before rounding. Apply to history too. Convert blank text to NULL. Check trimmed length 1–1,000 when present. Set written_at only for written contributions. Never return a removed review through a public join.
- **Threads.** Add unique (id, review_id) to comments and reference it with (parent_id, review_id). Make parents immutable and require an existing earlier comment. Apply visibility to the whole thread. Do not copy hidden text into notifications.
- **Catalogue.** Index titles(normalized_name, release_year, format) without uniqueness. Use the external composite key for imports. Check series membership, episode ancestry and redirect cycles in the transaction that changes them. Keep a single redirect hop.
- **Discovery.** Index active reviews by (title_id, score) and written active reviews by (written_at DESC, id DESC). Use (member_id, written_at DESC, id DESC) for profile feeds. Use the member/title unique index for Taste Match. Test plans with representative data before adding more indexes.
- **History and operations.** Index viewings(member_id, watched_on), activity(member_id, occurred_at), notifications(recipient_id, created_at DESC, id DESC), reports(state, created_at), asset_cleanup(next_attempt_at). Use stable ID tie breaks for pagination.
- **Access.** Default-deny collection reads for others unless explicitly public. Enforce blocks in both directions. For authenticated sessions, verify the session store can persist the member reference or introduce an explicit mapping before M2. Use one transaction client per operation and never wait on a provider while holding database locks.

## Transaction walkthroughs and test oracles

### 1. Simultaneous imports

Fetch metadata first. Start a transaction, insert the candidate title and claim its provider/media type/external ID. If another transaction wins that key, roll back the entire candidate including its tags and look up the winning record in a fresh transaction. Follow any redirect. Two simultaneous imports must return one canonical ID with no orphan title. A remake with a different provider ID stays distinct.

### 2. Rating edits and progress

Lock the canonical title against a concurrent merge, then upsert by member and title. Reject changes to moderated records unless explicitly restored. Update the library and dated activity atomically. A rated movie becomes watched and leaves the watchlist. A series rating alone leaves both progress and watchlist untouched under the proposed watchlist default. Only an explicit completion marks the series complete.

Read AVG(score), COUNT(*) and COUNT(body) from active rows for the canonical title. A score of zero counts. Scores 80 and 100 average 90. Editing 80 to 60 gives 80 across two votes. Deleting 60 leaves one 100. Deleting the last score yields NULL and zero votes. Never substitute the leaderboard score for this average. Eligibility and weighted ordering follow PRD section 6.

### 3. Merge conflicting titles

Preview conflicts before collecting administrator decisions. Lock both title rows in ascending ID order and recheck for changes. Abort on a stale preview. Move unmatched reviews. For a member with two contributions, save both snapshots under the surviving review, keep one explicitly resolved score and preserve both texts privately. Move threads with their replies, deduplicate likes, and remove the superseded row only after its dependencies are handled. Preserve each spoiler flag and require explicit resolution before publishing any changed text.

Reconcile library conflicts without overwriting series progress. Remap seasons, episodes, viewing references, external IDs, tags and outstanding reports. Stop if episode identities are ambiguous. Redirect old links, record the decision and commit together. Inject a failure halfway through to verify rollback. Concurrent submissions must retry against the surviving ID.

### 4. Account deletion

Mark the account deleting, deny further writes and revoke sessions. Serialize member writes against deletion. In a transaction, remove credentials, tokens, personal history, visibility, library, social links, likes, notifications involving the member and authored reviews including conflict history. Tombstone their comments on surviving reviews. Proposed treatment of threads on deleted reviews is to remove dependent discussion with the review. Scrub authored report details, close affected reports and detach deleted targets before deletion. Preserve shared titles without attribution. Queue unused personal image keys and delete the member. Compute aggregates from remaining active records and invalidate affected reads.

Use explicit cleanup for cross-member relationships. Cascade only exclusively owned dependent rows. Restrict unresolved references by default. Confirm audit retention and treatment of other members' comments before migration. Verify a failed cleanup rolls back and can resume with the account still inaccessible.

### 5. FanWrapped and matching

Record the viewing date as supplied, even if unknown. Use watched_on for viewing totals, written_at for current written contributions and event time for activity. Do not sum across sources for one metric. A December review of a July viewing counts once in each respective month. Unknown viewing dates never imply a watch this year. Retried requests must not duplicate viewing events. Distinguish episode duration from series completion to avoid double counting.

For Taste Match join active ratings on canonical title for two different members, check blocks, then require five shared titles. The differences 5, 4, 5, 4 and 10 yield 94.4%. No stored compatibility table is needed.

## Implementation boundary

Design migration order by dependencies. Create members without image references first, create images, then add avatar and cover foreign keys. Apply catalogue and review tables before dependent library, community and moderation tables. Introduce later-release tables with their features, preserving dated activity from launch. Exercise uniqueness, foreign keys, concurrent writes, rollback and deletion against an isolated PostgreSQL database during implementation. These are planned checks, not executed database tests.

## M2 implementation notes

Local registration verifies an address before creating the member. The token table stores a digest, normalized email, purpose and expiry. Consume tokens by deleting them transactionally. Each member has a version counter to invalidate obsolete sessions. The PostgreSQL session store indexes the uid inside its JSON payload. See the accounts migration for the initial subset of fields. Profile images and dependent content are deferred to their owning milestones.
