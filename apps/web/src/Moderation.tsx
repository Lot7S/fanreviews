import { useEffect, useState } from "react";
import styles from "./Moderation.module.css";

type Report = {
  id: string;
  target_type: "review" | "title" | "member";
  target_id: string;
  reason: string;
  details: string;
  state: string;
  version: number;
  created_at: string;
  reporter: string;
  target_summary: string | null;
};
type Title = {
  id: string;
  name: string;
  release_year: number | null;
  format: string;
  classifications: string[];
  synopsis: string;
  verification: string;
  version: number;
};
type Conflict = {
  memberId: string;
  sourceReviewId: string;
  destinationReviewId: string;
};
type ReviewRecord = {
  id: string;
  title_id: string;
  title_name: string;
  username: string;
  score: number;
  body: string | null;
  spoiler: boolean;
  state: "active" | "removed";
  version: number;
};

export function Moderation() {
  const [token, setToken] = useState("");
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [reports, setReports] = useState<Report[]>([]);
  const [titles, setTitles] = useState<Title[]>([]);
  const [audit, setAudit] = useState<
    Array<{
      id: string;
      action: string;
      reason: string;
      target_type: string;
      created_at: string;
      administrator: string | null;
    }>
  >([]);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [loadError, setLoadError] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [destinationId, setDestinationId] = useState("");
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [mergeTag, setMergeTag] = useState("");
  const [editingTitle, setEditingTitle] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editYear, setEditYear] = useState("");
  const [editSynopsis, setEditSynopsis] = useState("");
  const [reviewId, setReviewId] = useState("");
  const [reviewRecord, setReviewRecord] = useState<ReviewRecord | null>(null);
  const [keep, setKeep] = useState<Record<string, "source" | "destination">>(
    {},
  );
  async function load() {
    setLoadError("");
    const session = await fetch("/api/v1/session", { cache: "no-store" }).then(
      (r) => r.json(),
    );
    setToken(session.data?.csrfToken || "");
    if (!session.data?.member) {
      setAllowed(false);
      return;
    }
    const isAdmin = session.data.member.role === "admin";
    setAllowed(isAdmin);
    if (!isAdmin) return;
    const [r, t, a] = await Promise.all([
      fetch("/api/v1/admin/reports"),
      fetch("/api/v1/admin/titles"),
      fetch("/api/v1/admin/audit"),
    ]);
    const failed = [r, t, a].find((response) => !response.ok);
    if (failed) {
      const body = await failed.json().catch(() => null);
      throw Error(
        body?.error?.message ||
          "Moderation data is unavailable. Please try again.",
      );
    }
    setReports((await r.json()).data);
    setTitles((await t.json()).data);
    setAudit((await a.json()).data);
  }
  useEffect(() => {
    void load().catch((error: unknown) =>
      setLoadError(
        error instanceof Error
          ? error.message
          : "Moderation data is unavailable. Please try again.",
      ),
    );
  }, []);
  async function decide(
    report: Report,
    decision: "dismiss" | "remove" | "suspend",
  ) {
    if (reason.trim().length < 3) {
      setMessage("Add a reason of at least three characters first.");
      return;
    }
    const response = await fetch(`/api/v1/admin/reports/${report.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
      body: JSON.stringify({ decision, reason, version: report.version }),
    });
    if (!response.ok) {
      setMessage((await response.json()).error?.message || "Decision failed.");
      return;
    }
    setReason("");
    setMessage("Report decision saved and audited.");
    await load();
  }
  async function approve(title: Title) {
    if (reason.trim().length < 3) {
      setMessage("Add a correction or approval reason first.");
      return;
    }
    const response = await fetch(`/api/v1/admin/titles/${title.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
      body: JSON.stringify({ version: title.version, reason, approve: true }),
    });
    if (!response.ok) {
      setMessage(
        (await response.json()).error?.message || "Title update failed.",
      );
      return;
    }
    setReason("");
    setMessage(`${title.name} approved.`);
    await load();
  }
  async function correctTitle(title: Title) {
    if (reason.trim().length < 3) {
      setMessage("Add a correction reason first.");
      return;
    }
    const response = await fetch(`/api/v1/admin/titles/${title.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
      body: JSON.stringify({
        version: title.version,
        reason,
        name: editName,
        releaseYear: editYear ? Number(editYear) : null,
        synopsis: editSynopsis,
      }),
    });
    if (!response.ok) {
      setMessage(
        (await response.json()).error?.message || "Title correction failed.",
      );
      return;
    }
    setReason("");
    setEditingTitle(null);
    setMessage("Title correction saved and audited.");
    await load();
  }
  async function previewMerge() {
    const response = await fetch("/api/v1/admin/merges/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
      body: JSON.stringify({ sourceId, destinationId }),
    });
    if (!response.ok) {
      setMessage(
        (await response.json()).error?.message || "Could not preview merge.",
      );
      return;
    }
    setMergeTag(response.headers.get("ETag") || "");
    const preview = (await response.json()).data;
    setConflicts(preview.conflicts);
    setKeep(
      Object.fromEntries(
        preview.conflicts.map((c: Conflict) => [c.memberId, "destination"]),
      ),
    );
    setMessage(
      `Preview ready. ${preview.conflicts.length} member rating conflict(s) need an explicit choice.`,
    );
  }
  async function applyMerge() {
    if (reason.trim().length < 3 || !mergeTag) {
      setMessage("Preview the merge and enter a reason first.");
      return;
    }
    const response = await fetch("/api/v1/admin/merges", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": token,
        "If-Match": mergeTag,
      },
      body: JSON.stringify({
        sourceId,
        destinationId,
        reason,
        resolutions: conflicts.map((c) => ({
          memberId: c.memberId,
          keep: keep[c.memberId] || "destination",
        })),
      }),
    });
    if (!response.ok) {
      setMessage((await response.json()).error?.message || "Merge failed.");
      return;
    }
    setConflicts([]);
    setMergeTag("");
    setReason("");
    setMessage(
      "Titles merged; old title links now resolve to the destination.",
    );
    await load();
  }
  async function loadReview() {
    const response = await fetch(`/api/v1/admin/reviews/${reviewId}`);
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      setMessage(body?.error?.message || "Could not load the review.");
      setReviewRecord(null);
      return;
    }
    setReviewRecord((await response.json()).data);
  }
  async function saveReviewState(state: "active" | "removed") {
    if (!reviewRecord || reason.trim().length < 3) {
      setMessage("Add a reason of at least three characters first.");
      return;
    }
    const response = await fetch(
      `/api/v1/admin/reviews/${reviewRecord.id}/status`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
        body: JSON.stringify({ state, version: reviewRecord.version, reason }),
      },
    );
    if (!response.ok) {
      setMessage(
        (await response.json()).error?.message ||
          "Review status change failed.",
      );
      return;
    }
    setReason("");
    setReviewRecord(null);
    setMessage("Review status saved and audited.");
    await load();
  }
  if (allowed === null)
    return (
      <main className={styles.page}>
        <p>Checking administrator access…</p>
      </main>
    );
  if (!allowed)
    return (
      <main className={styles.page}>
        <h1>Administrator access required</h1>
        <p>
          Sign in with an authorized administrator account to use moderation.
        </p>
        <a href="/account">Go to account</a>
        <p>
          <a href="/">Back to FanReviewz</a>
        </p>
      </main>
    );
  if (loadError)
    return (
      <main className={styles.page}>
        <h1>Moderation</h1>
        <p role="alert">{loadError}</p>
        {loadError === "Confirm your identity before moderating." && (
          <p>
            For your security, sign out and sign back in to confirm your
            identity, then return to Moderation.
          </p>
        )}
        <p>
          <a href="/account">Go to account settings</a> ·{" "}
          <a href="/">Back to Discover</a>
        </p>
        <button
          onClick={() =>
            void load().catch((error: unknown) =>
              setLoadError(
                error instanceof Error
                  ? error.message
                  : "Moderation data is unavailable. Please try again.",
              ),
            )
          }
        >
          Try again
        </button>
      </main>
    );
  return (
    <main className={styles.page}>
      <header>
        <a href="/">
          Fan<span>Reviewz</span>
        </a>
        <nav>
          <a href="/">Discover</a>
          <a href="/account">Account</a>
        </nav>
      </header>
      <section>
        <p>TRUST &amp; SAFETY</p>
        <h1>Moderation</h1>
        <p>
          Review reports, approve catalogue submissions and keep a traceable
          record of decisions.
        </p>
        {message && <p role="status">{message}</p>}
        <label>
          Decision reason (required)
          <textarea
            value={reason}
            maxLength={500}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
      </section>
      <section>
        <h2>Open reports</h2>
        {reports.length ? (
          reports.map((r) => (
            <article key={r.id}>
              <h3>
                {r.target_type} · {r.reason}
              </h3>
              <p>
                Reported by {r.reporter} ·{" "}
                {r.target_summary || "Target unavailable"}
              </p>
              {r.details && <p>{r.details}</p>}
              <div className={styles.actions}>
                <button onClick={() => void decide(r, "dismiss")}>
                  Dismiss report
                </button>
                {r.target_type === "review" && (
                  <button onClick={() => void decide(r, "remove")}>
                    Remove review
                  </button>
                )}
                {r.target_type === "member" && (
                  <button onClick={() => void decide(r, "suspend")}>
                    Suspend member
                  </button>
                )}
                {r.target_type === "title" && (
                  <button onClick={() => void decide(r, "remove")}>
                    Remove title
                  </button>
                )}
              </div>
            </article>
          ))
        ) : (
          <p>No open reports.</p>
        )}
      </section>
      <section>
        <h2>Catalogue review</h2>
        {titles.filter((t) => t.verification === "unverified").length ? (
          titles
            .filter((t) => t.verification === "unverified")
            .map((t) => (
              <article key={t.id}>
                <h3>
                  <a href={`/titles/${t.id}`}>
                    {t.name} {t.release_year ? `(${t.release_year})` : ""}
                  </a>
                </h3>
                <p>
                  {t.format}
                  {t.classifications.length
                    ? ` · ${t.classifications.map((label) => label.charAt(0).toUpperCase() + label.slice(1)).join(" · ")}`
                    : ""}{" "}
                  · Unverified
                </p>
                <div className={styles.actions}>
                  <button onClick={() => void approve(t)}>Approve title</button>
                  <button
                    onClick={() => {
                      setEditingTitle(t.id);
                      setEditName(t.name);
                      setEditYear(t.release_year ? String(t.release_year) : "");
                      setEditSynopsis(t.synopsis);
                    }}
                  >
                    Correct details
                  </button>
                </div>
                {editingTitle === t.id && (
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      void correctTitle(t);
                    }}
                  >
                    <label>
                      Correct title
                      <input
                        required
                        maxLength={200}
                        value={editName}
                        onChange={(event) => setEditName(event.target.value)}
                      />
                    </label>
                    <label>
                      Release year
                      <input
                        type="number"
                        min={1888}
                        max={2100}
                        value={editYear}
                        onChange={(event) => setEditYear(event.target.value)}
                      />
                    </label>
                    <label>
                      Correct description
                      <textarea
                        maxLength={2000}
                        value={editSynopsis}
                        onChange={(event) =>
                          setEditSynopsis(event.target.value)
                        }
                      />
                    </label>
                    <button type="submit">Save correction</button>
                    <button type="button" onClick={() => setEditingTitle(null)}>
                      Cancel
                    </button>
                  </form>
                )}
              </article>
            ))
        ) : (
          <p>No unverified titles.</p>
        )}
      </section>
      <section>
        <h2>Merge duplicate titles</h2>
        <p>
          Enter a source title and the canonical destination. The preview lists
          members who rated both; select which review to keep for every
          conflict.
        </p>
        <div className={styles.inputRow}>
          <label>
            Source title ID
            <input
              value={sourceId}
              onChange={(e) => setSourceId(e.target.value)}
            />
          </label>
          <label>
            Destination title ID
            <input
              value={destinationId}
              onChange={(e) => setDestinationId(e.target.value)}
            />
          </label>
          <button onClick={() => void previewMerge()}>Preview merge</button>
        </div>
        {conflicts.map((c) => (
          <label key={c.memberId}>
            Member {c.memberId}: keep{" "}
            <select
              value={keep[c.memberId] || "destination"}
              onChange={(e) =>
                setKeep({
                  ...keep,
                  [c.memberId]: e.target.value as "source" | "destination",
                })
              }
            >
              <option value="destination">destination rating</option>
              <option value="source">source rating</option>
            </select>
          </label>
        ))}
        {mergeTag && (
          <button onClick={() => void applyMerge()}>Apply merge</button>
        )}
      </section>
      <section>
        <h2>Restore or remove a review</h2>
        <div className={styles.inputRow}>
          <label>
            Review ID
            <input
              value={reviewId}
              onChange={(event) => setReviewId(event.target.value)}
            />
          </label>
          <button onClick={() => void loadReview()}>Load review</button>
        </div>
        {reviewRecord && (
          <article>
            <h3>
              {reviewRecord.title_name} · {reviewRecord.username} ·{" "}
              {reviewRecord.score}%
            </h3>
            <p>{reviewRecord.body || "Rating only"}</p>
            <p>Current status: {reviewRecord.state}</p>
            <div className={styles.actions}>
              <button onClick={() => void saveReviewState("active")}>
                Restore review
              </button>
              <button onClick={() => void saveReviewState("removed")}>
                Remove review
              </button>
            </div>
          </article>
        )}
      </section>
      <section>
        <h2>Recent audit history</h2>
        {audit.slice(0, 20).map((entry) => (
          <article key={entry.id}>
            <strong>{entry.action}</strong> · {entry.target_type} ·{" "}
            {entry.administrator || "Former administrator"}
            <p>{entry.reason}</p>
            <small>{new Date(entry.created_at).toLocaleString()}</small>
          </article>
        ))}
      </section>
    </main>
  );
}
