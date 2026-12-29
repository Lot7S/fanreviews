import { useEffect, useRef, useState } from "react";
import styles from "./Moderation.module.css";
import { BackLink } from "./BackLink";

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
type MemberRecord = {
  id: string;
  username: string;
  role: "admin" | "member";
  state: "active" | "suspended";
  version: number;
  ratings: number;
  open_reports: number;
};
type AuditRecord = {
  id: string;
  action: string;
  reason: string;
  target_type: string;
  created_at: string;
  administrator: string | null;
};
type AuditDelete = { kind: "single"; record: AuditRecord } | { kind: "all" };
type SimilarPair = {
  first_id: string;
  first_name: string;
  second_id: string;
  second_name: string;
  release_year: number;
  format: string;
  similarity_percent: number;
};
const numericId = /^\d{1,18}$/;
type NoticeArea =
  | "reports"
  | "catalogue"
  | "titleLookup"
  | "merge"
  | "similar"
  | "review"
  | "member"
  | "audit";

export function Moderation() {
  const [token, setToken] = useState("");
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [reports, setReports] = useState<Report[]>([]);
  const [titles, setTitles] = useState<Title[]>([]);
  const [audit, setAudit] = useState<AuditRecord[]>([]);
  const [similarPairs, setSimilarPairs] = useState<SimilarPair[]>([]);
  const [similarError, setSimilarError] = useState("");
  const [auditPage, setAuditPage] = useState(1);
  const [auditTotalPages, setAuditTotalPages] = useState(1);
  const [auditTotal, setAuditTotal] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState<AuditDelete | null>(null);
  const [reportReasons, setReportReasons] = useState<Record<string, string>>(
    {},
  );
  const [titleReasons, setTitleReasons] = useState<Record<string, string>>({});
  const [mergeReason, setMergeReason] = useState("");
  const [reviewReason, setReviewReason] = useState("");
  const [memberReason, setMemberReason] = useState("");
  const [message, setMessageState] = useState("");
  const [messageArea, setMessageArea] = useState<NoticeArea | null>(null);
  const messageTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  function setMessage(nextMessage: string) {
    if (messageTimer.current !== null) clearTimeout(messageTimer.current);
    setMessageState(nextMessage);
    messageTimer.current = nextMessage
      ? setTimeout(() => {
          setMessageState("");
          messageTimer.current = null;
        }, 5000)
      : null;
  }
  useEffect(
    () => () => {
      if (messageTimer.current !== null) clearTimeout(messageTimer.current);
    },
    [],
  );
  const [pending, setPending] = useState(false);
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
  const [titleId, setTitleId] = useState("");
  const [foundTitle, setFoundTitle] = useState<Title | null>(null);
  const [memberId, setMemberId] = useState("");
  const [memberRecord, setMemberRecord] = useState<MemberRecord | null>(null);
  const [keep, setKeep] = useState<Record<string, "source" | "destination">>(
    {},
  );
  async function runAction(area: NoticeArea, action: () => Promise<void>) {
    if (pending) return;
    setPending(true);
    setMessageArea(area);
    setMessage("");
    try {
      await action();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Request failed. Try again.",
      );
    } finally {
      setPending(false);
    }
  }
  async function errorMessage(response: Response, fallback: string) {
    const body = await response.json().catch(() => null);
    return body?.error?.message || fallback;
  }
  function notice(area: NoticeArea) {
    return messageArea === area && (message || pending) ? (
      <p className={styles.feedback} role="status">
        {message || "Saving or loading…"}
      </p>
    ) : null;
  }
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
    const history = await a.json();
    setAudit(history.data);
    setAuditPage(history.pagination?.page ?? 1);
    setAuditTotalPages(history.pagination?.totalPages ?? 1);
    setAuditTotal(history.pagination?.total ?? history.data.length);
    await loadSimilar();
  }
  async function loadSimilar() {
    try {
      const response = await fetch("/api/v1/admin/similar-titles");
      if (!response.ok)
        throw Error(
          await errorMessage(response, "Could not load similar titles."),
        );
      setSimilarPairs((await response.json()).data);
      setSimilarError("");
    } catch (error) {
      setSimilarError(
        error instanceof Error
          ? error.message
          : "Could not load similar titles.",
      );
    }
  }
  async function dismissSimilar(pair: SimilarPair) {
    const response = await fetch("/api/v1/admin/similar-titles/dismiss", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
      body: JSON.stringify({
        firstId: pair.first_id,
        secondId: pair.second_id,
      }),
    });
    if (!response.ok)
      throw Error(
        await errorMessage(response, "Could not dismiss title pair."),
      );
    await loadSimilar();
    setMessage("These titles were marked as different works.");
  }
  async function loadAudit(page: number) {
    const response = await fetch(`/api/v1/admin/audit?page=${page}`);
    if (!response.ok)
      throw Error(
        await errorMessage(response, "Could not load audit history."),
      );
    const history = await response.json();
    setAudit(history.data);
    setAuditPage(history.pagination.page);
    setAuditTotalPages(history.pagination.totalPages);
    setAuditTotal(history.pagination.total);
  }
  async function deleteAudit() {
    if (!confirmDelete) return;
    const choice = confirmDelete;
    const response = await fetch(
      choice.kind === "all"
        ? "/api/v1/admin/audit"
        : `/api/v1/admin/audit/${choice.record.id}`,
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
        body: JSON.stringify({
          confirmation:
            choice.kind === "all"
              ? "DELETE ALL AUDIT RECORDS"
              : "DELETE AUDIT RECORD",
        }),
      },
    );
    if (!response.ok) {
      setMessage(await errorMessage(response, "Audit deletion failed."));
      return;
    }
    setConfirmDelete(null);
    await loadAudit(choice.kind === "all" ? 1 : auditPage);
    setMessage(
      choice.kind === "all"
        ? "All audit records deleted."
        : "Audit record deleted.",
    );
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
    const reason = reportReasons[report.id]?.trim() || "";
    if (reason.trim().length < 3) {
      setMessage(
        `Add a decision reason of at least three characters to report #${report.id}.`,
      );
      return;
    }
    const response = await fetch(`/api/v1/admin/reports/${report.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
      body: JSON.stringify({ decision, reason, version: report.version }),
    });
    if (!response.ok) {
      setMessage(await errorMessage(response, "Decision failed."));
      return;
    }
    setReportReasons((current) => {
      const next = { ...current };
      delete next[report.id];
      return next;
    });
    await load();
    const action =
      decision === "dismiss"
        ? "dismissed"
        : decision === "suspend"
          ? "member suspended"
          : `${report.target_type} removed`;
    const targetLabel =
      report.target_type === "review"
        ? `Review #${report.target_id}`
        : report.target_summary || `${report.target_type} #${report.target_id}`;
    setMessage(`${targetLabel}: ${action}.`);
  }
  async function approve(title: Title) {
    const reason = titleReasons[title.id]?.trim() || "";
    if (reason.trim().length < 3) {
      setMessage(
        `Add an approval reason of at least three characters to title #${title.id}.`,
      );
      return;
    }
    const response = await fetch(`/api/v1/admin/titles/${title.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
      body: JSON.stringify({ version: title.version, reason, approve: true }),
    });
    if (!response.ok) {
      setMessage(await errorMessage(response, "Title update failed."));
      return;
    }
    setTitleReasons((current) => {
      const next = { ...current };
      delete next[title.id];
      return next;
    });
    if (foundTitle?.id === title.id) {
      setFoundTitle(null);
      setTitleId("");
    }
    await load();
    setMessage(`${title.name}: approval saved.`);
  }
  async function correctTitle(title: Title) {
    const reason = titleReasons[title.id]?.trim() || "";
    if (reason.trim().length < 3) {
      setMessage(
        `Add a correction reason of at least three characters to title #${title.id}.`,
      );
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
      setMessage(await errorMessage(response, "Title correction failed."));
      return;
    }
    setTitleReasons((current) => {
      const next = { ...current };
      delete next[title.id];
      return next;
    });
    setEditingTitle(null);
    if (foundTitle?.id === title.id) {
      setFoundTitle(null);
      setTitleId("");
    }
    await load();
    setMessage(`${editName.trim() || title.name}: correction saved.`);
  }
  async function loadTitle(value = titleId) {
    if (!numericId.test(value)) {
      setFoundTitle(null);
      setMessage("Enter a numeric title ID from its page address.");
      return;
    }
    const response = await fetch(`/api/v1/admin/titles/${value}`);
    if (!response.ok) {
      setFoundTitle(null);
      setMessage(await errorMessage(response, "Could not load the title."));
      return;
    }
    setFoundTitle((await response.json()).data);
    setMessage("Title loaded. Choose Correct details to edit it.");
  }
  async function previewMerge() {
    setMergeTag("");
    setConflicts([]);
    setKeep({});
    if (!numericId.test(sourceId) || !numericId.test(destinationId)) {
      setMessage("Enter both numeric title IDs before previewing.");
      return;
    }
    const response = await fetch("/api/v1/admin/merges/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
      body: JSON.stringify({ sourceId, destinationId }),
    });
    if (!response.ok) {
      setMessage(await errorMessage(response, "Could not preview merge."));
      return;
    }
    setMergeTag(response.headers.get("ETag") || "");
    const preview = (await response.json()).data;
    setConflicts(preview.conflicts);
    setKeep({});
    setMessage(
      `Preview ready. ${preview.conflicts.length} member rating conflict(s) need an explicit choice.`,
    );
  }
  async function applyMerge() {
    const reason = mergeReason.trim();
    if (reason.length < 3 || !mergeTag) {
      setMessage("Preview the merge and enter a reason first.");
      return;
    }
    if (conflicts.some((conflict) => !keep[conflict.memberId])) {
      setMessage("Choose which rating to keep for every conflict.");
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
          keep: keep[c.memberId],
        })),
      }),
    });
    if (!response.ok) {
      setMessage(await errorMessage(response, "Merge failed."));
      return;
    }
    setConflicts([]);
    setMergeTag("");
    setMergeReason("");
    setSourceId("");
    setDestinationId("");
    setKeep({});
    await load();
    setMessage(
      "Titles merged. The source title now resolves to the destination.",
    );
  }
  async function loadReview() {
    if (!numericId.test(reviewId)) {
      setReviewRecord(null);
      setMessage("Enter a numeric review ID from its review link.");
      return;
    }
    const response = await fetch(`/api/v1/admin/reviews/${reviewId}`);
    if (!response.ok) {
      setMessage(await errorMessage(response, "Could not load the review."));
      setReviewRecord(null);
      return;
    }
    setReviewRecord((await response.json()).data);
    setMessage("Review loaded. Check its current status before taking action.");
  }
  async function saveReviewState(state: "active" | "removed") {
    const reason = reviewReason.trim();
    if (!reviewRecord || reason.length < 3) {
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
      setMessage(await errorMessage(response, "Review status change failed."));
      return;
    }
    setReviewReason("");
    setReviewRecord(null);
    setReviewId("");
    await load();
    setMessage(
      `${reviewRecord.title_name}: review ${state === "active" ? "restored" : "removed"}.`,
    );
  }
  async function loadMember() {
    if (!numericId.test(memberId)) {
      setMemberRecord(null);
      setMessage("Enter a numeric member ID from their profile address.");
      return;
    }
    const response = await fetch(`/api/v1/admin/members/${memberId}`);
    if (!response.ok) {
      setMemberRecord(null);
      setMessage(await errorMessage(response, "Could not load the member."));
      return;
    }
    setMemberRecord((await response.json()).data);
    setMessage("Member loaded. Check their status before taking action.");
  }
  async function saveMemberState(state: "active" | "suspended") {
    const reason = memberReason.trim();
    if (!memberRecord || reason.length < 3) {
      setMessage("Add a reason of at least three characters first.");
      return;
    }
    const response = await fetch(
      `/api/v1/admin/members/${memberRecord.id}/status`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
        body: JSON.stringify({ state, version: memberRecord.version, reason }),
      },
    );
    if (!response.ok) {
      setMessage(await errorMessage(response, "Member status change failed."));
      return;
    }
    setMemberReason("");
    setMemberRecord(null);
    setMemberId("");
    await load();
    setMessage(
      state === "active"
        ? `${memberRecord.username}: account reactivated.`
        : `${memberRecord.username}: account suspended.`,
    );
  }
  function titleCard(title: Title, location: "catalogue" | "titleLookup") {
    return (
      <article key={title.id}>
        <h3>
          <a href={`/titles/${title.id}`}>
            {title.name} {title.release_year ? `(${title.release_year})` : ""}
          </a>
        </h3>
        <p>
          {title.format} · {title.verification} · ID {title.id}
        </p>
        <label>
          Decision reason for title #{title.id}
          <small className={styles.fieldHelp}>
            Explain why you are approving or correcting this title (at least
            three characters).
          </small>
          <textarea
            value={titleReasons[title.id] || ""}
            maxLength={500}
            onChange={(event) =>
              setTitleReasons((current) => ({
                ...current,
                [title.id]: event.target.value,
              }))
            }
          />
        </label>
        <div className={styles.actions}>
          {title.verification === "unverified" && (
            <button
              disabled={pending}
              onClick={() => void runAction(location, () => approve(title))}
            >
              Approve title
            </button>
          )}
          <button
            disabled={pending}
            onClick={() => {
              setEditingTitle(title.id);
              setEditName(title.name);
              setEditYear(title.release_year ? String(title.release_year) : "");
              setEditSynopsis(title.synopsis || "");
            }}
          >
            Correct details
          </button>
        </div>
        {editingTitle === title.id && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void runAction(location, () => correctTitle(title));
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
                onChange={(event) => setEditSynopsis(event.target.value)}
              />
            </label>
            <div className={styles.actions}>
              <button disabled={pending} type="submit">
                Save correction
              </button>
              <button type="button" onClick={() => setEditingTitle(null)}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </article>
    );
  }
  const pageWindowStart = Math.max(
    1,
    Math.min(auditPage - 2, auditTotalPages - 4),
  );
  const auditPageNumbers = Array.from(
    { length: Math.min(5, auditTotalPages) },
    (_, index) => pageWindowStart + index,
  );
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
          <BackLink /> · <a href="/">Discover</a>
        </p>
      </main>
    );
  if (loadError)
    return (
      <main className={styles.page}>
        <h1>Moderation</h1>
        <p role="alert">{loadError}</p>
        <p>
          <a href="/account">Go to account settings</a> · <BackLink /> ·{" "}
          <a href="/">Discover</a>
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
          <BackLink />
          <a href="/">Discover</a>
          <a href="/account">Account</a>
        </nav>
      </header>
      <section className={styles.intro}>
        <p>TRUST &amp; SAFETY</p>
        <h1>Moderation</h1>
        <p>
          Review reports, approve catalogue submissions and keep a traceable
          record of decisions.
        </p>
      </section>
      <section className={styles.reportsSection}>
        <h2>Open reports</h2>
        {notice("reports")}
        {reports.length ? (
          reports.map((r) => (
            <article key={r.id}>
              <h3>
                Report #{r.id} · {r.target_type}
              </h3>
              <p>
                Reported by {r.reporter} ·{" "}
                {r.target_summary || "Target unavailable"}
              </p>
              <p>Report category: {r.reason}</p>
              <p>Target ID: {r.target_id}</p>
              <p>
                <strong>Report:</strong>{" "}
                {r.details || "No additional details provided."}
              </p>
              <label>
                Decision reason for report #{r.id}
                <small className={styles.fieldHelp}>
                  Each decision needs its own reason of at least three
                  characters. This reason will be saved with your action on this
                  report.
                </small>
                <textarea
                  value={reportReasons[r.id] || ""}
                  maxLength={500}
                  onChange={(event) =>
                    setReportReasons((current) => ({
                      ...current,
                      [r.id]: event.target.value,
                    }))
                  }
                />
              </label>
              <div className={styles.actions}>
                <button
                  disabled={pending}
                  onClick={() =>
                    void runAction("reports", () => decide(r, "dismiss"))
                  }
                >
                  Dismiss report
                </button>
                {r.target_type === "review" && (
                  <button
                    disabled={pending}
                    onClick={() =>
                      void runAction("reports", () => decide(r, "remove"))
                    }
                  >
                    Remove review
                  </button>
                )}
                {r.target_type === "member" && (
                  <button
                    disabled={pending}
                    onClick={() =>
                      void runAction("reports", () => decide(r, "suspend"))
                    }
                  >
                    Suspend member
                  </button>
                )}
                {r.target_type === "title" && (
                  <button
                    disabled={pending}
                    onClick={() =>
                      void runAction("reports", () => decide(r, "remove"))
                    }
                  >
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
        {notice("catalogue")}
        {titles.filter((title) => title.verification === "unverified")
          .length ? (
          titles
            .filter((title) => title.verification === "unverified")
            .map((title) => titleCard(title, "catalogue"))
        ) : (
          <p>No unverified titles.</p>
        )}
      </section>
      <section>
        <h2>Correct any title</h2>
        <p>
          Open a title and copy its numeric ID from the end of its address.
          Verified titles can also be corrected here.
        </p>
        <div className={styles.inputRow}>
          <label>
            Title ID
            <input
              inputMode="numeric"
              value={titleId}
              onChange={(event) => {
                setTitleId(event.target.value.trim());
                setFoundTitle(null);
              }}
            />
          </label>
          <button
            disabled={pending}
            onClick={() => void runAction("titleLookup", () => loadTitle())}
          >
            Load title
          </button>
        </div>
        {notice("titleLookup")}
        {foundTitle && titleCard(foundTitle, "titleLookup")}
      </section>
      <section>
        <h2>Possible duplicate titles</h2>
        <p>
          Titles from the same year and format with similar names appear here
          for review. Similarity is a clue, not proof that they are the same
          work.
        </p>
        {similarError && <p role="alert">{similarError}</p>}
        {notice("similar")}
        {similarPairs.length ? (
          similarPairs.map((pair) => (
            <article key={`${pair.first_id}-${pair.second_id}`}>
              <p>
                <a href={`/titles/${pair.first_id}`}>
                  {pair.first_name} (#{pair.first_id})
                </a>{" "}
                and{" "}
                <a href={`/titles/${pair.second_id}`}>
                  {pair.second_name} (#{pair.second_id})
                </a>
              </p>
              <p>
                {pair.release_year} · {pair.format} · {pair.similarity_percent}%
                name similarity
              </p>
              <div className={styles.actions}>
                <button
                  disabled={pending}
                  onClick={() => {
                    setSourceId(pair.second_id);
                    setDestinationId(pair.first_id);
                    setMergeTag("");
                    setConflicts([]);
                    setKeep({});
                    document
                      .getElementById("merge-duplicate-titles")
                      ?.scrollIntoView?.({ behavior: "smooth" });
                  }}
                >
                  Review merge
                </button>
                <button
                  disabled={pending}
                  onClick={() =>
                    void runAction("similar", () => dismissSimilar(pair))
                  }
                >
                  These are different
                </button>
              </div>
            </article>
          ))
        ) : (
          <p>No possible duplicates to review.</p>
        )}
      </section>
      <section id="merge-duplicate-titles">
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
              inputMode="numeric"
              value={sourceId}
              onChange={(e) => {
                setSourceId(e.target.value.trim());
                setMergeTag("");
                setConflicts([]);
                setKeep({});
                setMergeReason("");
              }}
            />
          </label>
          <label>
            Destination title ID
            <input
              inputMode="numeric"
              value={destinationId}
              onChange={(e) => {
                setDestinationId(e.target.value.trim());
                setMergeTag("");
                setConflicts([]);
                setKeep({});
                setMergeReason("");
              }}
            />
          </label>
          <button
            disabled={pending}
            onClick={() => void runAction("merge", () => previewMerge())}
          >
            Preview merge
          </button>
        </div>
        {notice("merge")}
        {conflicts.map((c) => (
          <label key={c.memberId}>
            Member {c.memberId}: keep{" "}
            <select
              value={keep[c.memberId] || ""}
              onChange={(e) =>
                setKeep({
                  ...keep,
                  [c.memberId]: e.target.value as "source" | "destination",
                })
              }
            >
              <option value="" disabled>
                Choose a rating
              </option>
              <option value="destination">destination rating</option>
              <option value="source">source rating</option>
            </select>
          </label>
        ))}
        {mergeTag && (
          <div>
            <label>
              Merge reason for titles #{sourceId} and #{destinationId}
              <textarea
                value={mergeReason}
                maxLength={500}
                onChange={(event) => setMergeReason(event.target.value)}
              />
            </label>
            <button
              disabled={
                pending ||
                conflicts.some((conflict) => !keep[conflict.memberId])
              }
              onClick={() => void runAction("merge", () => applyMerge())}
            >
              Apply merge
            </button>
          </div>
        )}
      </section>
      <section>
        <h2>Restore or remove a review</h2>
        <p>
          Open a review link and copy the numeric ID from the end of its
          address.
        </p>
        <div className={styles.inputRow}>
          <label>
            Review ID
            <input
              inputMode="numeric"
              value={reviewId}
              onChange={(event) => {
                setReviewId(event.target.value.trim());
                setReviewRecord(null);
                setReviewReason("");
              }}
            />
          </label>
          <button
            disabled={pending}
            onClick={() => void runAction("review", () => loadReview())}
          >
            Load review
          </button>
        </div>
        {notice("review")}
        {reviewRecord && (
          <article>
            <h3>
              {reviewRecord.title_name} · {reviewRecord.username} ·{" "}
              {reviewRecord.score}%
            </h3>
            <p>{reviewRecord.body || "Rating only"}</p>
            <p>Current status: {reviewRecord.state}</p>
            <label>
              Decision reason for review #{reviewRecord.id}
              <textarea
                value={reviewReason}
                maxLength={500}
                onChange={(event) => setReviewReason(event.target.value)}
              />
            </label>
            <div className={styles.actions}>
              <button
                disabled={pending || reviewRecord.state === "active"}
                onClick={() =>
                  void runAction("review", () => saveReviewState("active"))
                }
              >
                Restore review
              </button>
              <button
                disabled={pending || reviewRecord.state === "removed"}
                onClick={() =>
                  void runAction("review", () => saveReviewState("removed"))
                }
              >
                Remove review
              </button>
            </div>
          </article>
        )}
      </section>
      <section>
        <h2>Suspend or reactivate a member</h2>
        <p>
          Open a member profile and copy the numeric ID from the end of its
          address. Administrator accounts cannot be suspended here.
        </p>
        <div className={styles.inputRow}>
          <label>
            Member ID
            <input
              inputMode="numeric"
              value={memberId}
              onChange={(event) => {
                setMemberId(event.target.value.trim());
                setMemberRecord(null);
                setMemberReason("");
              }}
            />
          </label>
          <button
            disabled={pending}
            onClick={() => void runAction("member", () => loadMember())}
          >
            Load member
          </button>
        </div>
        {notice("member")}
        {memberRecord && (
          <article>
            <h3>
              {memberRecord.username} · ID {memberRecord.id}
            </h3>
            <p>
              Current status: {memberRecord.state} · {memberRecord.ratings}{" "}
              ratings · {memberRecord.open_reports} open reports
            </p>
            {memberRecord.role === "admin" ? (
              <p>Administrator accounts cannot be moderated here.</p>
            ) : (
              <>
                <label>
                  Decision reason for member #{memberRecord.id}
                  <textarea
                    value={memberReason}
                    maxLength={500}
                    onChange={(event) => setMemberReason(event.target.value)}
                  />
                </label>
                <div className={styles.actions}>
                  <button
                    disabled={pending || memberRecord.state === "suspended"}
                    onClick={() =>
                      void runAction("member", () =>
                        saveMemberState("suspended"),
                      )
                    }
                  >
                    Suspend member
                  </button>
                  <button
                    disabled={pending || memberRecord.state === "active"}
                    onClick={() =>
                      void runAction("member", () => saveMemberState("active"))
                    }
                  >
                    Reactivate member
                  </button>
                </div>
              </>
            )}
          </article>
        )}
      </section>
      <section>
        <h2>Recent audit history</h2>
        {notice("audit")}
        <p>
          {auditTotal} record{auditTotal === 1 ? "" : "s"} · Page {auditPage} of{" "}
          {auditTotalPages}
        </p>
        <button
          className={styles.destructive}
          disabled={pending || auditTotal === 0}
          onClick={() => setConfirmDelete({ kind: "all" })}
        >
          Delete all audit records
        </button>
        {audit.length ? (
          audit.map((entry) => (
            <article key={entry.id}>
              <strong>{entry.action}</strong> · {entry.target_type} ·{" "}
              {entry.administrator || "Former administrator"}
              <p>{entry.reason}</p>
              <small>{new Date(entry.created_at).toLocaleString()}</small>
              <div className={styles.actions}>
                <button
                  className={styles.destructive}
                  disabled={pending}
                  onClick={() =>
                    setConfirmDelete({ kind: "single", record: entry })
                  }
                >
                  Delete this record
                </button>
              </div>
            </article>
          ))
        ) : (
          <p>No audit records.</p>
        )}
        <nav className={styles.pagination} aria-label="Audit history pages">
          <button
            disabled={pending || auditPage <= 1}
            onClick={() =>
              void runAction("audit", () => loadAudit(auditPage - 1))
            }
          >
            Previous
          </button>
          {auditPageNumbers.map((page) => (
            <button
              key={page}
              disabled={pending || page === auditPage}
              aria-current={page === auditPage ? "page" : undefined}
              onClick={() => void runAction("audit", () => loadAudit(page))}
            >
              {page}
            </button>
          ))}
          <button
            disabled={pending || auditPage >= auditTotalPages}
            onClick={() =>
              void runAction("audit", () => loadAudit(auditPage + 1))
            }
          >
            Next
          </button>
        </nav>
      </section>
      {confirmDelete && (
        <div className={styles.dialogBackdrop}>
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="audit-delete-title"
            aria-describedby="audit-delete-description"
            className={styles.dialog}
            onKeyDown={(event) => {
              if (event.key === "Escape" && !pending) setConfirmDelete(null);
            }}
          >
            <h2 id="audit-delete-title">
              {confirmDelete.kind === "all"
                ? "Delete all audit records?"
                : "Delete this audit record?"}
            </h2>
            <p id="audit-delete-description">
              {confirmDelete.kind === "all"
                ? "This permanently clears every audit record from the database, removing the history of past moderation decisions. Are you sure?"
                : `Are you sure you want to permanently delete audit record #${confirmDelete.record.id}?`}
            </p>
            <div className={styles.actions}>
              <button
                autoFocus
                disabled={pending}
                onClick={() => setConfirmDelete(null)}
              >
                Cancel
              </button>
              <button
                className={styles.destructive}
                disabled={pending}
                onClick={() => void runAction("audit", () => deleteAudit())}
              >
                {confirmDelete.kind === "all"
                  ? "Yes, delete all"
                  : "Yes, delete record"}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
