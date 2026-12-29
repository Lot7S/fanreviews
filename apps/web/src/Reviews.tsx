import { useEffect, useRef, useState, type FormEvent } from "react";
import styles from "./Catalogue.module.css";
import { BackLink } from "./BackLink";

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
type UploadedTitle = {
  id: string;
  name: string;
  release_year: number | null;
  format: "movie" | "series";
  classifications: Array<"anime" | "documentary" | "animation">;
  synopsis: string;
  poster_url: string | null;
  verification: string;
  version: number;
  can_edit: boolean;
  can_delete: boolean;
};

function ReviewCard({ review, viewerId }: { review: Review; viewerId?: string | null }) {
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
            <a href={`/members/${review.author_id}`}>
              {viewerId && String(viewerId) === String(review.author_id)
                ? "you"
                : review.username}
            </a> ·{" "}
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

export function RecentReviews({ viewerId }: { viewerId?: string | null }) {
  const [items, setItems] = useState<Review[]>([]);
  const [page, setPage] = useState(1);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const pageStarts = useRef<(string | null)[]>([null]);
  async function loadPage(nextPage: number, cursor: string | null) {
    setLoading(true);
    setError("");
    try {
      const suffix = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
      const response = await fetch(`/api/v1/reviews?limit=10${suffix}`);
      if (!response.ok) throw Error();
      const result = await response.json();
      setItems(result.data);
      setNextCursor(result.nextCursor || null);
      pageStarts.current[nextPage - 1] = cursor;
      setPage(nextPage);
    } catch {
      setError("Recent reviews are unavailable.");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void loadPage(1, null);
  }, []);
  return (
    <section className={styles.recentReviews}>
      <h2>Recent reviews</h2>
      {error && <p role="alert">{error}</p>}
      {loading && !items.length ? (
        <p>Loading reviews…</p>
      ) : items.length ? (
        items.map((review) => <ReviewCard key={review.id} review={review} viewerId={viewerId} />)
      ) : (
        <p>No written reviews yet.</p>
      )}
      <nav
        className={styles.profilePagination}
        aria-label="Recent review pages"
      >
        <button
          type="button"
          disabled={page <= 1 || loading}
          onClick={() =>
            void loadPage(page - 1, pageStarts.current[page - 2] ?? null)
          }
        >
          Previous reviews
        </button>
        <span>Page {page}</span>
        <button
          type="button"
          disabled={!nextCursor || loading}
          onClick={() => {
            if (nextCursor) void loadPage(page + 1, nextCursor);
          }}
        >
          Next reviews
        </button>
      </nav>
    </section>
  );
}

export function ReviewSection({
  titleId,
  member,
  token,
  viewerId,
  onChange,
}: {
  titleId: string;
  member: boolean;
  token: string;
  viewerId?: string | null;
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
        items.map((r) => <ReviewCard key={r.id} review={r} viewerId={viewerId} />)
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
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    fetch("/api/v1/session", { cache: "no-store" })
      .then((r) => r.json())
      .then((result) => setViewerId(result.data?.member?.id || null))
      .catch(() => {});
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
        <BackLink /> <a href="/">Discover</a>
        <h1>Review</h1>
        {review ? <ReviewCard review={review} viewerId={viewerId} /> : <p>{error || "Loading…"}</p>}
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
  const [uploads, setUploads] = useState<UploadedTitle[]>([]);
  const [uploadsPage, setUploadsPage] = useState(1);
  const [uploadsNextPage, setUploadsNextPage] = useState<number | null>(null);
  const [uploadsPageBusy, setUploadsPageBusy] = useState(false);
  const [editingUpload, setEditingUpload] = useState<string | null>(null);
  const [deleteUpload, setDeleteUpload] = useState<string | null>(null);
  const [uploadDraft, setUploadDraft] = useState({
    name: "",
    year: "",
    format: "movie" as "movie" | "series",
    classifications: [] as UploadedTitle["classifications"],
    synopsis: "",
  });
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadMessage, setUploadMessage] = useState("");
  const [editFlash, setEditFlash] = useState<{
    text: string;
    kind: "error" | "success";
  } | null>(null);
  const [successClosingId, setSuccessClosingId] = useState<string | null>(null);
  const editFlashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (editFlashTimer.current) clearTimeout(editFlashTimer.current);
    },
    [],
  );
  function showEditFlash(
    text: string,
    kind: "error" | "success",
    closeId?: string,
  ) {
    if (editFlashTimer.current) clearTimeout(editFlashTimer.current);
    setEditFlash({ text, kind });
    setSuccessClosingId(closeId || null);
    editFlashTimer.current = setTimeout(() => {
      setEditFlash(null);
      setSuccessClosingId(null);
      if (closeId)
        setEditingUpload((current) => (current === closeId ? null : current));
      editFlashTimer.current = null;
    }, 2000);
  }
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [reviewsPage, setReviewsPage] = useState(1);
  const [reviewsPageBusy, setReviewsPageBusy] = useState(false);
  const reviewPageStarts = useRef<(string | null)[]>([null]);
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
      fetch(`/api/v1/reviews?memberId=${id}&limit=10`),
      fetch(`/api/v1/members/${id}/titles`),
    ])
      .then(async ([p, r, t]) => {
        if (!p.ok || !r.ok || !t.ok) throw Error();
        setProfile((await p.json()).data);
        const result = await r.json();
        setItems(result.data);
        setNextCursor(result.nextCursor || null);
        setReviewsPage(1);
        reviewPageStarts.current = [null];
        const titles = await t.json();
        setUploads(titles.data);
        setUploadsPage(1);
        setUploadsNextPage(titles.nextPage || null);
      })
      .catch(() => setError("Profile unavailable."));
  }, [id]);
  async function refreshUploads() {
    await loadUploadsPage(uploadsPage);
  }
  async function loadUploadsPage(page: number): Promise<void> {
    const response = await fetch(`/api/v1/members/${id}/titles?page=${page}`);
    if (!response.ok) throw Error("Could not load your titles.");
    const result = await response.json();
    if (page > 1 && result.data.length === 0) return loadUploadsPage(page - 1);
    setUploads(result.data);
    setUploadsPage(page);
    setUploadsNextPage(result.nextPage || null);
  }
  async function changeUploadsPage(page: number) {
    setUploadsPageBusy(true);
    setUploadMessage("");
    try {
      await loadUploadsPage(page);
    } catch {
      setUploadMessage("Could not load that title page.");
    } finally {
      setUploadsPageBusy(false);
    }
  }
  async function changeReviewsPage(page: number, cursor: string | null) {
    setReviewsPageBusy(true);
    setError("");
    try {
      const suffix = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
      const response = await fetch(
        `/api/v1/reviews?memberId=${id}&limit=10${suffix}`,
      );
      if (!response.ok) throw Error();
      const result = await response.json();
      setItems(result.data);
      setNextCursor(result.nextCursor || null);
      reviewPageStarts.current[page - 1] = cursor;
      setReviewsPage(page);
    } catch {
      setError("Could not load that review page.");
    } finally {
      setReviewsPageBusy(false);
    }
  }
  function startUploadEdit(title: UploadedTitle) {
    if (editFlashTimer.current) clearTimeout(editFlashTimer.current);
    setEditFlash(null);
    setSuccessClosingId(null);
    setDeleteUpload(null);
    setEditingUpload(title.id);
    setUploadDraft({
      name: title.name,
      year: title.release_year?.toString() || "",
      format: title.format,
      classifications: title.classifications,
      synopsis: title.synopsis,
    });
    setUploadMessage("");
  }
  async function saveUpload(event: FormEvent, title: UploadedTitle) {
    event.preventDefault();
    setUploadMessage("");
    setUploadBusy(true);
    try {
      const response = await fetch(`/api/v1/titles/${title.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
        body: JSON.stringify({
          version: title.version,
          name: uploadDraft.name,
          releaseYear: uploadDraft.year ? Number(uploadDraft.year) : null,
          format: uploadDraft.format,
          classifications: uploadDraft.classifications,
          synopsis: uploadDraft.synopsis,
        }),
      });
      if (!response.ok) {
        const message =
          (await response.json()).error?.message ||
          "Could not save this title.";
        if (
          response.status === 409 &&
          message.includes("already in FanReviewz")
        ) {
          showEditFlash(message, "error");
          return;
        }
        throw Error(message);
      }
      await refreshUploads();
      showEditFlash("Title updated successfully.", "success", title.id);
    } catch (error) {
      setUploadMessage(
        error instanceof Error ? error.message : "Could not save this title.",
      );
    } finally {
      setUploadBusy(false);
    }
  }
  async function removeUpload(title: UploadedTitle) {
    setUploadBusy(true);
    try {
      const response = await fetch(`/api/v1/titles/${title.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
        body: JSON.stringify({ version: title.version }),
      });
      if (!response.ok)
        throw Error(
          (await response.json()).error?.message ||
            "Could not delete this title.",
        );
      setDeleteUpload(null);
      await refreshUploads();
      setUploadMessage("Title deleted from the catalogue.");
    } catch (error) {
      setUploadMessage(
        error instanceof Error ? error.message : "Could not delete this title.",
      );
    } finally {
      setUploadBusy(false);
    }
  }
  return (
    <main className={styles.page}>
      <section>
        <div className={styles.profileNav}>
          <strong>
            Fan<span>Reviewz</span>
          </strong>
          <BackLink />
          <a href="/">Discover</a>
          {viewer && <a href="/account">Account settings</a>}
          {viewer?.role === "admin" && <a href="/admin">Moderation</a>}
        </div>
        {profile ? (
          <>
            <div className={styles.profilePanel}>
              <div className={styles.sky} aria-hidden="true" />
              <div className={styles.identity}>
                <div className={styles.avatarWrap}>
                  <span
                    className={styles.avatar}
                    aria-label={`${profile.username}'s profile image`}
                  >
                    {profile.avatar_url ? (
                      <img src={profile.avatar_url} alt="" />
                    ) : (
                      Array.from(profile.username)[0]?.toUpperCase()
                    )}
                  </span>
                  {viewer?.id === id && (
                    <a
                      className={styles.camera}
                      href="/account#photo"
                      aria-label="Change profile photo"
                      title="Change profile photo"
                    >
                      📷
                    </a>
                  )}
                </div>
                <div>
                  <small>
                    {viewer?.id === id
                      ? "This is your public profile."
                      : "FanReviewz member"}
                  </small>
                  <h1>
                    {profile.username}{" "}
                    {viewer?.id === id && (
                      <a
                        className={styles.nameEdit}
                        href="/account#profile-details"
                        aria-label="Edit your name and bio"
                        title="Edit your name and bio"
                      >
                        ✎
                      </a>
                    )}
                  </h1>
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
            <h2 className={styles.sectionTitle} id="added-titles">
              Titles added
            </h2>
            <p className={styles.uploadIntro}>
              Movies and series{" "}
              {viewer?.id === id ? "you have" : "this member has"} added to
              FanReviewz, including titles without a review.
            </p>
            {uploadMessage && <p role="status">{uploadMessage}</p>}
            {uploads.length ? (
              <div className={styles.uploadGrid}>
                {uploads.map((title) => (
                  <article className={styles.uploadCard} key={title.id}>
                    {title.poster_url ? (
                      <img src={title.poster_url} alt="" />
                    ) : (
                      <div
                        className={styles.uploadPlaceholder}
                        aria-hidden="true"
                      >
                        FR
                      </div>
                    )}
                    <div className={styles.uploadDetails}>
                      <a href={`/titles/${title.id}`}>{title.name}</a>
                      <p>
                        {title.release_year || "Year unknown"} · {title.format}{" "}
                        · {title.verification}
                      </p>
                      {title.classifications.length > 0 && (
                        <small>{title.classifications.join(" · ")}</small>
                      )}
                      {viewer?.id === id && (
                        <div className={styles.uploadActions}>
                          {title.can_edit && (
                            <button
                              type="button"
                              disabled={uploadBusy || !!successClosingId}
                              onClick={() => startUploadEdit(title)}
                            >
                              Edit title
                            </button>
                          )}
                          {title.can_delete && (
                            <button
                              type="button"
                              disabled={uploadBusy || !!successClosingId}
                              onClick={() => {
                                setEditingUpload(null);
                                setDeleteUpload(title.id);
                                setUploadMessage("");
                              }}
                            >
                              Delete title
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    {editingUpload === title.id && (
                      <form
                        className={styles.uploadEditor}
                        onSubmit={(event) => void saveUpload(event, title)}
                      >
                        <label>
                          Title name
                          <input
                            required
                            maxLength={200}
                            value={uploadDraft.name}
                            onChange={(event) =>
                              setUploadDraft({
                                ...uploadDraft,
                                name: event.target.value,
                              })
                            }
                          />
                        </label>
                        <label>
                          Release year
                          <input
                            type="number"
                            min="1888"
                            max="2100"
                            value={uploadDraft.year}
                            onChange={(event) =>
                              setUploadDraft({
                                ...uploadDraft,
                                year: event.target.value,
                              })
                            }
                          />
                        </label>
                        <label>
                          Main format
                          <select
                            value={uploadDraft.format}
                            onChange={(event) =>
                              setUploadDraft({
                                ...uploadDraft,
                                format: event.target.value as
                                  "movie" | "series",
                              })
                            }
                          >
                            <option value="movie">Movie</option>
                            <option value="series">Series</option>
                          </select>
                        </label>
                        <fieldset>
                          <legend>Additional categories</legend>
                          {(["anime", "documentary", "animation"] as const).map(
                            (category) => (
                              <label key={category}>
                                <input
                                  type="checkbox"
                                  checked={uploadDraft.classifications.includes(
                                    category,
                                  )}
                                  onChange={(event) =>
                                    setUploadDraft({
                                      ...uploadDraft,
                                      classifications: event.target.checked
                                        ? [
                                            ...uploadDraft.classifications,
                                            category,
                                          ]
                                        : uploadDraft.classifications.filter(
                                            (value) => value !== category,
                                          ),
                                    })
                                  }
                                />
                                {category}
                              </label>
                            ),
                          )}
                        </fieldset>
                        <label>
                          Description
                          <textarea
                            maxLength={2000}
                            value={uploadDraft.synopsis}
                            onChange={(event) =>
                              setUploadDraft({
                                ...uploadDraft,
                                synopsis: event.target.value,
                              })
                            }
                          />
                        </label>
                        <div className={styles.uploadActions}>
                          <button
                            disabled={
                              uploadBusy || successClosingId === title.id
                            }
                            type="submit"
                          >
                            Save changes
                          </button>
                          <button
                            type="button"
                            disabled={
                              uploadBusy || successClosingId === title.id
                            }
                            onClick={() => setEditingUpload(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}
                    {deleteUpload === title.id && (
                      <div
                        className={styles.uploadConfirm}
                        role="alertdialog"
                        aria-label={`Delete ${title.name}`}
                      >
                        <p>
                          Delete “{title.name}” from FanReviewz? It will
                          disappear from Discover and profiles.
                        </p>
                        <div className={styles.uploadActions}>
                          <button
                            type="button"
                            disabled={uploadBusy}
                            onClick={() => void removeUpload(title)}
                          >
                            Yes, delete title
                          </button>
                          <button
                            type="button"
                            disabled={uploadBusy}
                            onClick={() => setDeleteUpload(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            ) : (
              <p>No titles added yet.</p>
            )}
            <nav
              className={styles.profilePagination}
              aria-label="Added title pages"
            >
              <button
                type="button"
                disabled={uploadsPage <= 1 || uploadsPageBusy || uploadBusy}
                onClick={() => void changeUploadsPage(uploadsPage - 1)}
              >
                Previous titles
              </button>
              <span>Page {uploadsPage}</span>
              <button
                type="button"
                disabled={!uploadsNextPage || uploadsPageBusy || uploadBusy}
                onClick={() => {
                  if (uploadsNextPage) void changeUploadsPage(uploadsNextPage);
                }}
              >
                Next titles
              </button>
            </nav>
            <h2 className={styles.sectionTitle} id="written-reviews">
              Written reviews
            </h2>
            {items.length ? (
              items.map((r) => <ReviewCard key={r.id} review={r} viewerId={viewer?.id} />)
            ) : (
              <p>No written reviews yet.</p>
            )}
            <nav
              className={styles.profilePagination}
              aria-label="Written review pages"
            >
              <button
                type="button"
                disabled={reviewsPage <= 1 || reviewsPageBusy}
                onClick={() =>
                  void changeReviewsPage(
                    reviewsPage - 1,
                    reviewPageStarts.current[reviewsPage - 2] ?? null,
                  )
                }
              >
                Previous reviews
              </button>
              <span>Page {reviewsPage}</span>
              <button
                type="button"
                disabled={!nextCursor || reviewsPageBusy}
                onClick={() => {
                  if (nextCursor)
                    void changeReviewsPage(reviewsPage + 1, nextCursor);
                }}
              >
                Next reviews
              </button>
            </nav>
            {error && <p role="alert">{error}</p>}
          </>
        ) : (
          <p>{error || "Loading…"}</p>
        )}
      </section>
      {editFlash && (
        <div className={styles.editFlashLayer}>
          <p
            className={styles.editFlash}
            role={editFlash.kind === "error" ? "alert" : "status"}
          >
            {editFlash.text}
          </p>
        </div>
      )}
    </main>
  );
}
