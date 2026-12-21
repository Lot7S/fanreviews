# FanReviewz security design

P4 proposal · [API contract](API.md) · [Database](DATABASE.md) · [Decision history](DECISIONS.md)

These controls are design requirements for review. No endpoint or protection has been implemented. Timeouts, quotas, retention periods and delivery providers remain proposals.

## Session lifecycle

1. Issue a short-lived anonymous session for CSRF and OAuth state through GET /session. Keep data in PostgreSQL. Use a random opaque session ID in a production cookie named __Host-fanreviewz with Secure, HttpOnly, SameSite=Lax, Path=/ and no Domain. Use a separate local-only development configuration.
2. Require a server-generated synchronizer token in X-CSRF-Token for unsafe methods, including multipart and anonymous forms. Verify the configured origin, using a same-origin Referer fallback. Reject failures before processing the body. Never put CSRF tokens in URLs. Public reads never change application records.
3. Bind Google state to a single pending action, session and safe local destination. Expire after ten minutes and consume once. Use the registered callback, authorization code flow and PKCE. Verify provider identity through the selected library. Check support before choosing the Passport integration. Reject unsolicited callbacks and external redirects.
4. Rotate session ID and CSRF token on sign-in, identity linking and privilege changes. Bind authenticated sessions to the member. Apply a proposed 30-minute idle timeout and seven-day absolute lifetime. Expire anonymous sessions after 15 minutes. Server expiry overrides cookies. Polling must not keep inactive sessions alive.
5. Check member state and role in trusted data for each protected request. Require fresh proof within ten minutes for linking, account deletion and privileged changes. Destroy sessions on logout. Invalidate all sessions on password change, reset, suspension and deletion. Fail closed if session state is unavailable.

Design references include the [OWASP session guide](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) and [CSRF guide](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).

## Credentials, linking and recovery

- Keep the approved bcrypt approach for local authentication. Benchmark the work factor on deployment hardware. Propose a minimum of 15 characters for password-only accounts. Enforce the implementation's 72-byte UTF-8 limit explicitly, including on resets. Never truncate silently. Allow paste and password managers. Review the long-passphrase limitation before launch against [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
- Do not merge identities based on matching email alone. Require fresh proof of the existing account and successful verification of the new provider identity. Enforce unique provider subject and one identity per provider per member. Google-only members cannot use a local reset to create a password.
- Send verification and recovery messages through a transactional email provider to be selected. Use a configured HTTPS application origin. Generate random single-use tokens with a standard secure library. Store only digests bound to member and purpose. Proposed expiry is 15 minutes for reset and 24 hours for verification. Avoid recording tokens in logs, analytics or referrers. Opening a link displays a form. Only an explicit POST consumes the token.
- Use uniform responses and comparable timing for known and unknown addresses. On reset, lock and consume the valid token, update the hash, invalidate outstanding reset tokens and revoke sessions as one operation. Require a new login and notify the account owner. Follow the [OWASP recovery guidance](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html).

## Authorization and privacy

| Resource | Rule |
|---|---|
| Public profile | Propose username, avatar, cover, bio, visible reviews and counts. Keep email, login methods, private activity and individual like history private. |
| Reviews and comments | Only the author edits. Moderators can remove or restore with a reason. Do not expose hidden text in list payloads, metadata, notifications or logs. Spoiler reveal is a preference, never an access grant. |
| Collections and recap | Private by default. Respect audience per collection. Recheck access before returning data. No public recap URL by default. |
| Blocks | Enforce in both directions for signed-in feeds, suggestions, follows, comments and notifications. Public content can remain visible to signed-out visitors. |
| Administration | Require current admin role and fresh proof for actions. Reject self-suspension and removal of the last active administrator. Record actor, target, reason and time atomically. Avoid storing raw evidence in logs. |
| Account deletion | Remove personal contributions and recalculate ratings as approved. Proposed policy keeps anonymous placeholders for deleted comments with surviving replies. Decide handling of other authors' comments on a deleted review before launch. |

Use no-store responses for personalized data, session state, spoiler reveals and moderation. Clear client caches after logout and account changes. Recheck permissions on writes inside the transaction. Resolve reports and remove references before deleting targets. Proposed operational log retention is 30 days and minimized moderation history 180 days, subject to owner review. Define backup deletion windows and restoration procedures before collecting real data.

## Input, uploads and abuse prevention

Validate with Zod and database constraints. Parameterize SQL and allowlist sort keys. Render user text as plain text. Use Helmet with a tested content security policy. Restrict provider requests to configured hosts. Never fetch arbitrary user-supplied image URLs. Keep secrets server-side and separate environments.

Proposed limits are 64 KiB for JSON, 5 MiB for avatars and 10 MiB for posters or covers. Allow a single JPEG, PNG or WebP up to 20 megapixels. Apply stream limits before buffering. Validate decoded content and dimensions in addition to declared type and signature. Reject animated, malformed or unsupported files. Re-encode and remove metadata. Generate server-owned asset keys. Verify ownership and purpose before attaching. Expire unattached images after 24 hours and retry failed cleanup. See [OWASP file upload guidance](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html).

| Route group | Proposed initial limits |
|---|---|
| Public API reads | 120 per minute per IP |
| Login | 5 failures per account and 30 per IP per 15 minutes |
| Recovery and verification delivery | 3 per destination and 10 per IP per hour |
| Writes | 30 per minute per member |
| Uploads and manual submissions | 10 each per hour per member |
| Reports | 10 per hour per member |

Apply layered limits. For recovery, suppress excess destination deliveries behind the same generic response. Send 429 for client-level throttling. Verify trusted proxy configuration and shared counters before scaling. Review false positives on shared networks.

## Database changes before migrations

These are proposed additions to P3. They have not been applied.

- Add verification state and email verification time to members. Keep unverified accounts inactive. Store authenticated time, last interaction and recent proof in session data. Confirm the PostgreSQL session adapter supports member-wide revocation.
- Track pending image ownership, purpose, attachment state and expiry. Add durable retry records with unique actor, method, path and key, a payload fingerprint, status, result reference and expiry. Never store private response bodies.
- Add integer versions to editable and moderated resources. Compare versions in the write transaction. A merge preview must also cover affected child records and their versions.
- Extend moderation actions with typed target references for members, reviews and comments, plus a merge destination where applicable. Preserve minimal non-identifying audit context after deletion. Keep operations and audit entries in the same transaction.
- Define reliable recovery email delivery and retry storage without storing plaintext reset tokens. Settle provider, session adapter and retention decisions before enabling those flows.

## Release checks

1. Test expired, rotated and revoked sessions, failed CSRF checks, stale OAuth state and identity collisions.
2. Submit the same reset token twice concurrently. Only one request may succeed. Compare recovery responses for known and unknown addresses.
3. Exercise cross-account edits, private collections, blocked users, moderator boundaries and stale merge previews.
4. Test upload limits, ownership, cleanup, throttling, logging redaction and retry behaviour. Confirm a repeated request produces one contribution and one activity event.
5. Verify role revocation, forced rollback, deletion cleanup, aggregate recalculation and backup restoration with disposable data.
6. Record results and skipped checks separately. No security assurance follows from this document alone.
