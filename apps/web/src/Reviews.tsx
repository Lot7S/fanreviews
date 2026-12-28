import { useEffect, useState, type FormEvent } from "react";
import styles from "./Catalogue.module.css";

type Review = {
  id: string;
  title_id: string;
  title_name: string;
  author_id: string;
  username: string;
  score: number;
  body: string | null;
  spoiler: boolean;
  written_at: string;
};
type Mine = {
  id: string;
  score: number;
  body: string | null;
  spoiler: boolean;
  version: number;
};

function ReviewCard({ review }: { review: Review }) {
  const [body, setBody] = useState(review.body);
  const [error, setError] = useState("");
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState("spoilers");
  const [reportDetails, setReportDetails] = useState("");
  const [reportMessage, setReportMessage] = useState("");
  useEffect(() => {
    setBody(review.body);
  }, [review.id, review.body, review.spoiler]);
  async function reveal() {
    try {
      const r = await fetch(`/api/v1/reviews/${review.id}/reveal`, {
        cache: "no-store",
      });
      if (!r.ok) throw Error();
      setBody((await r.json()).data.body);
    } catch {
      setError("Could not reveal this review. Try again.");
    }
  }
  async function submitReport(e: FormEvent) {
    e.preventDefault();
    setReportMessage("");
    try {
      const session = await fetch("/api/v1/session", {
        cache: "no-store",
      }).then((r) => r.json());
      if (!session.data?.member) throw Error("Sign in to report this review.");
      const response = await fetch("/api/v1/reports", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": session.data.csrfToken,
        },
        body: JSON.stringify({
          targetType: "review",
          targetId: review.id,
          reason,
          details: reportDetails,
        }),
      });
      if (!response.ok)
        throw Error(
          (await response.json()).error?.message ||
            "Could not submit your report.",
        );
      setReportMessage("Report sent to the moderation team.");
      setReporting(false);
    } catch (e) {
      setReportMessage(
        e instanceof Error ? e.message : "Could not submit your report.",
      );
    }
  }
  return (
    <article className={styles.reviewCard}>
      <div className={styles.reviewHead}>
        <strong>{review.score}%</strong>
        <div>
          <a href={`/titles/${review.title_id}`}>{review.title_name}</a>
          <div>
            <a href={`/members/${review.author_id}`}>{review.username}</a> ·{" "}
            <time dateTime={review.written_at}>
              {new Date(review.written_at).toLocaleDateString()}
            </time>
          </div>
        </div>
      </div>
      {review.spoiler && body === null ? (
        <p>
          Contains spoilers.{" "}
          <button type="button" onClick={() => void reveal()}>
            Reveal review
          </button>
        </p>
      ) : (
        <p className={styles.reviewText}>{body}</p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className={styles.reviewActions}>
        <a href={`/reviews/${review.id}`}>Review link</a>
        <button type="button" onClick={() => setReporting((open) => !open)}>
          {reporting ? "Cancel report" : "Report review"}
        </button>
      </div>
      {reporting && (
        <form onSubmit={(e) => void submitReport(e)}>
          <label>
            Reason{" "}
            <select value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="spoilers">Unmarked spoilers</option>
              <option value="harassment">Harassment</option>
              <option value="hate">Hateful content</option>
              <option value="spam">Spam</option>
              <option value="inappropriate">Inappropriate content</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label>
            Details (optional)
            <textarea
              maxLength={500}
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
            />
          </label>
          <button type="submit">Send report</button>
        </form>
      )}
      {reportMessage && <p role="status">{reportMessage}</p>}
    </article>
  );
}

export function RecentReviews() {
  const [items, setItems] = useState<Review[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    fetch("/api/v1/reviews")
      .then(async (response) => {
        if (!response.ok) throw Error();
        setItems((await response.json()).data.slice(0, 10));
      })
      .catch(() => setError("Recent reviews are unavailable."));
  }, []);
  return (
    <section className={styles.recentReviews}>
      <h2>Recent reviews</h2>
      {error ? (
        <p role="alert">{error}</p>
      ) : items.length ? (
        items.map((review) => <ReviewCard key={review.id} review={review} />)
      ) : (
        <p>No written reviews yet.</p>
      )}
    </section>
  );
}

export function ReviewSection({
  titleId,
  member,
  token,
  onChange,
}: {
  titleId: string;
  member: boolean;
  token: string;
  onChange: () => void;
}) {
  const [mine, setMine] = useState<Mine | null>(null);
  const [ready, setReady] = useState(!member);
  const [score, setScore] = useState("");
  const [body, setBody] = useState("");
  const [spoiler, setSpoiler] = useState(false);
  const [items, setItems] = useState<Review[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [watchedOn, setWatchedOn] = useState("");
  const [viewings, setViewings] = useState<
    Array<{ id: string; watched_on: string | null }>
  >([]);
  const [viewingKey, setViewingKey] = useState(() => crypto.randomUUID());
  async function loadList(cursor?: string) {
    const r = await fetch(
      `/api/v1/reviews?titleId=${titleId}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
    );
    if (!r.ok) throw Error();
    const result = await r.json();
    setItems((current) =>
      cursor ? [...current, ...result.data] : result.data,
    );
    setNextCursor(result.nextCursor || null);
  }
  async function loadMine() {
    const r = await fetch(`/api/v1/titles/${titleId}/my-review`, {
      cache: "no-store",
    });
    if (!r.ok) throw Error();
    const m: Mine | null = (await r.json()).data;
    setMine(m);
    setScore(m ? String(m.score) : "");
    setBody(m?.body || "");
    setSpoiler(m?.spoiler || false);
    setReady(true);
  }
  async function loadViewings() {
    const r = await fetch(`/api/v1/titles/${titleId}/my-viewings`, {
      cache: "no-store",
    });
    if (!r.ok) throw Error();
    setViewings((await r.json()).data);
  }
  useEffect(() => {
    void loadList().catch(() =>
      setError("Reviews are temporarily unavailable."),
    );
    if (member) {
      setReady(false);
      void loadMine().catch(() => {
        setError("Could not load your review. Refresh the page.");
        setReady(false);
      });
      void loadViewings().catch(() =>
        setError("Could not load your viewing history."),
      );
    }
  }, [titleId, member]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !ready) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await fetch(`/api/v1/titles/${titleId}/my-review`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": token,
          ...(mine
            ? { "If-Match": `"v${mine.version}"` }
            : { "If-None-Match": "*" }),
        },
        body: JSON.stringify({ score: Number(score), body, spoiler }),
      });
      if (!r.ok)
        throw Error(
          (await r.json()).error?.message || "Could not save your rating.",
        );
      setNotice("Your rating was saved.");
      try {
        await Promise.all([loadMine(), loadList()]);
        onChange();
      } catch {
        setReady(false);
        setError(
          "Your rating was saved, but the page could not refresh. Reload to continue.",
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save your rating.");
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!mine || busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await fetch(`/api/v1/titles/${titleId}/my-review`, {
        method: "DELETE",
        headers: { "X-CSRF-Token": token, "If-Match": `"v${mine.version}"` },
      });
      if (!r.ok)
        throw Error(
          (await r.json()).error?.message || "Could not delete your rating.",
        );
      setNotice("Your rating was deleted.");
      try {
        await Promise.all([loadMine(), loadList()]);
        onChange();
      } catch {
        setReady(false);
        setError(
          "Your rating was deleted, but the page could not refresh. Reload to continue.",
        );
      }
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not delete your rating.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function recordViewing(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await fetch("/api/v1/viewings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": token,
          "Idempotency-Key": viewingKey,
        },
        body: JSON.stringify({ titleId, watchedOn: watchedOn || null }),
      });
      if (!r.ok)
        throw Error(
          (await r.json()).error?.message || "Could not record your viewing.",
        );
      setViewingKey(crypto.randomUUID());
      setWatchedOn("");
      setNotice("Viewing recorded.");
      await loadViewings().catch(() =>
        setError(
          "Your viewing was recorded, but the history could not refresh.",
        ),
      );
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not record your viewing.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={styles.reviews}>
      <h2 className={styles.sectionTitle}>Ratings and reviews</h2>
      {member ? (
        <div className={styles.ratingPanels}>
          <form className={styles.reviewForm} onSubmit={(e) => void submit(e)}>
            <h3>{mine ? "Edit your rating" : "Share your rating"}</h3>
            <label>
              Rating (%)
              <input
                type="number"
                required
                min="0"
                max="100"
                step="1"
                value={score}
                onChange={(e) => setScore(e.target.value)}
              />
            </label>
            <label>
              Review (optional, up to 1,000 characters)
              <textarea
                rows={5}
                value={body}
                onChange={(e) => {
                  if (Array.from(e.target.value).length <= 1000)
                    setBody(e.target.value);
                }}
              />
            </label>
            <small>{Array.from(body).length}/1,000 characters</small>
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={spoiler}
                onChange={(e) => setSpoiler(e.target.checked)}
              />{" "}
              Contains spoilers
            </label>
            <button disabled={busy || !ready}>
              {busy ? "Saving…" : "Save rating"}
            </button>
            {mine && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void remove()}
              >
                Delete my rating
              </button>
            )}
          </form>
          <form
            className={styles.reviewForm}
            onSubmit={(e) => void recordViewing(e)}
          >
            <h3>Record a viewing</h3>
            <p>
              Use the date you watched it, or leave it blank if you don’t
              remember.
            </p>
            <label>
              Viewing date (optional)
              <input
                type="date"
                value={watchedOn}
                onChange={(e) => {
                  setWatchedOn(e.target.value);
                  setViewingKey(crypto.randomUUID());
                }}
              />
            </label>
            <button disabled={busy}>Record viewing</button>
            {viewings.length > 0 && (
              <div>
                <h4>Your recent viewings</h4>
                <ul>
                  {viewings.map((viewing) => (
                    <li key={viewing.id}>
                      {viewing.watched_on || "Date unknown"}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </form>
        </div>
      ) : (
        <p className={styles.signPrompt}>
          <a href="/account">Sign in</a> to rate or review this title.
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      <h3 className={styles.sectionTitle}>Written reviews</h3>
      {items.length ? (
        items.map((r) => <ReviewCard key={r.id} review={r} />)
      ) : (
        <p>No written reviews yet.</p>
      )}
      {nextCursor && (
        <button
          type="button"
          onClick={() =>
            void loadList(nextCursor).catch(() =>
              setError("Could not load more reviews."),
            )
          }
        >
          Load more reviews
        </button>
      )}
    </section>
  );
}

export function PublicReview({ id }: { id: string }) {
  const [review, setReview] = useState<Review | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    fetch(`/api/v1/reviews/${id}`)
      .then(async (r) => {
        if (!r.ok) throw Error();
        setReview((await r.json()).data);
      })
      .catch(() => setError("Review unavailable."));
  }, [id]);
  return (
    <main className={styles.page}>
      <section>
        <a href="/">← Discover</a>
        <h1>Review</h1>
        {review ? <ReviewCard review={review} /> : <p>{error || "Loading…"}</p>}
      </section>
    </main>
  );
}
export function PublicProfile({ id }: { id: string }) {
  const [profile, setProfile] = useState<{
    username: string;
    bio: string;
    avatar_url: string | null;
  } | null>(null);
  const [items, setItems] = useState<Review[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("harassment");
  const [reportDetails, setReportDetails] = useState("");
  const [reportMessage, setReportMessage] = useState("");
  const [csrf, setCsrf] = useState("");
  const [viewer, setViewer] = useState<{
    id: string;
    username: string;
    role: string;
  } | null>(null);
  useEffect(() => {
    void fetch("/api/v1/session", { cache: "no-store" })
      .then((r) => r.json())
      .then((result) => {
        setCsrf(result.data?.csrfToken || "");
        setViewer(result.data?.member || null);
      })
      .catch(() => {});
    Promise.all([
      fetch(`/api/v1/members/${id}`),
      fetch(`/api/v1/reviews?memberId=${id}`),
    ])
      .then(async ([p, r]) => {
        if (!p.ok || !r.ok) throw Error();
        setProfile((await p.json()).data);
        const result = await r.json();
        setItems(result.data);
        setNextCursor(result.nextCursor || null);
      })
      .catch(() => setError("Profile unavailable."));
  }, [id]);
  return (
    <main className={styles.page}>
      <section>
        <div className={styles.profileNav}>
          <strong>
            Fan<span>Reviewz</span>
          </strong>
          <a href="/">← Discover</a>
          {viewer && <a href="/account">Account settings</a>}
          {viewer?.role === "admin" && <a href="/admin">Moderation</a>}
        </div>
        {profile ? (
          <>
            <div className={styles.profilePanel}>
              <div className={styles.sky} aria-hidden="true" />
              <div className={styles.identity}>
                <div className={styles.avatarWrap}>
                  <span className={styles.avatar} aria-label={`${profile.username}'s profile image`}>
                    {profile.avatar_url ? <img src={profile.avatar_url} alt="" /> : Array.from(profile.username)[0]?.toUpperCase()}
                  </span>
                  {viewer?.id === id && <a className={styles.camera} href="/account#photo" aria-label="Change profile photo" title="Change profile photo">📷</a>}
                </div>
                <div>
                  <small>
                    {viewer?.id === id
                      ? "This is your public profile."
                      : "FanReviewz member"}
                  </small>
                  <h1>{profile.username} {viewer?.id === id && <a className={styles.nameEdit} href="/account#profile-details" aria-label="Edit your name and bio" title="Edit your name and bio">✎</a>}</h1>
                </div>
              </div>
              <div className={styles.about}>
                <h2>About me</h2>
                <p>
                  {profile.bio?.trim() ||
                    (viewer?.id === id
                      ? "Edit your profile to share a little about yourself."
                      : "No bio yet.")}
                </p>
              </div>
            </div>
            {viewer?.id !== id && (
              <button
                type="button"
                onClick={() => setReportOpen((open) => !open)}
              >
                {reportOpen ? "Cancel report" : "Report profile"}
              </button>
            )}
            {reportOpen && (
              <form
                onSubmit={async (event) => {
                  event.preventDefault();
                  try {
                    const response = await fetch("/api/v1/reports", {
                      method: "POST",
                      headers: {
                        "Content-Type": "application/json",
                        "X-CSRF-Token": csrf,
                      },
                      body: JSON.stringify({
                        targetType: "member",
                        targetId: id,
                        reason: reportReason,
                        details: reportDetails,
                      }),
                    });
                    if (!response.ok)
                      throw Error(
                        (await response.json()).error?.message ||
                          "Could not submit the report.",
                      );
                    setReportMessage("Report sent to the moderation team.");
                    setReportOpen(false);
                  } catch (e) {
                    setReportMessage(
                      e instanceof Error
                        ? e.message
                        : "Could not submit the report.",
                    );
                  }
                }}
              >
                <label>
                  Reason{" "}
                  <select
                    value={reportReason}
                    onChange={(event) => setReportReason(event.target.value)}
                  >
                    <option value="harassment">Harassment</option>
                    <option value="hate">Hateful content</option>
                    <option value="spam">Spam</option>
                    <option value="inappropriate">Inappropriate content</option>
                    <option value="other">Other</option>
                  </select>
                </label>
                <label>
                  Details (optional)
                  <textarea
                    maxLength={500}
                    value={reportDetails}
                    onChange={(event) => setReportDetails(event.target.value)}
                  />
                </label>
                <button type="submit">Send report</button>
              </form>
            )}
            {reportMessage && <p role="status">{reportMessage}</p>}
            <h2 className={styles.sectionTitle}>Written reviews</h2>
            {items.length ? (
              items.map((r) => <ReviewCard key={r.id} review={r} />)
            ) : (
              <p>No written reviews yet.</p>
            )}
            {nextCursor && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    const r = await fetch(
                      `/api/v1/reviews?memberId=${id}&cursor=${encodeURIComponent(nextCursor)}`,
                    );
                    if (!r.ok) throw Error();
                    const result = await r.json();
                    setItems([...items, ...result.data]);
                    setNextCursor(result.nextCursor || null);
                  } catch {
                    setError("Could not load more reviews.");
                  }
                }}
              >
                Load more reviews
              </button>
            )}
            {error && <p role="alert">{error}</p>}
          </>
        ) : (
          <p>{error || "Loading…"}</p>
        )}
      </section>
    </main>
  );
}
