import { useEffect, useRef, useState, type FormEvent } from "react";
import styles from "./Catalogue.module.css";
import { RecentReviews, ReviewSection } from "./Reviews";
import { BackLink } from "./BackLink";

type Title = {
  id: string;
  version?: number;
  name: string;
  release_year: number | null;
  format: "movie" | "series";
  classifications: string[];
  genres: string[];
  synopsis: string;
  verification: string;
  poster_url: string | null;
  can_upload_poster?: boolean;
  can_edit_title?: boolean;
  uploader_id?: string | null;
  uploader_name?: string | null;
  posted_by_you?: boolean;
  production_status: string | null;
  average_score: number | null;
  rating_count: number;
  written_count: number;
};
const classificationLabels: Record<string, string> = {
  anime: "Anime",
  animation: "Animation",
  documentary: "Documentary",
};
function titleTypeLabel(title: Pick<Title, "format" | "classifications">) {
  const format = title.format === "series" ? "Series" : "Movie";
  return [
    format,
    ...title.classifications.map(
      (label) => classificationLabels[label] || label,
    ),
  ].join(" · ");
}
type Season = { number: number; name: string; episodeCount: number };
type Episode = { number: number; name: string; airDate: string | null };
function TitleDetailEditor({ title, token, onSaved }: {
  title: Title;
  token: string;
  onSaved: (title: Title) => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState({
    name: title.name,
    year: title.release_year?.toString() || "",
    format: title.format,
    classifications: title.classifications,
    synopsis: title.synopsis,
  });
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !title.version) return;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch(`/api/v1/titles/${title.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
        body: JSON.stringify({
          version: title.version,
          name: draft.name,
          releaseYear: draft.year ? Number(draft.year) : null,
          format: draft.format,
          classifications: draft.classifications,
          synopsis: draft.synopsis,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setNotice(result.error?.message || "Could not save title details.");
        return;
      }
      const refreshed = await fetch(`/api/v1/titles/${title.id}`);
      if (!refreshed.ok) throw Error();
      const updated: Title = (await refreshed.json()).data;
      onSaved(updated);
      setDraft({
        name: updated.name,
        year: updated.release_year?.toString() || "",
        format: updated.format,
        classifications: updated.classifications,
        synopsis: updated.synopsis,
      });
      setOpen(false);
      setNotice("Title information saved.");
    } catch {
      setNotice("Could not refresh the title. Reload the page and check your changes.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={styles.detailEditor}>
      <button type="button" onClick={() => { setOpen(!open); setNotice(""); }}>
        {open ? "Cancel editing" : "Edit title information"}
      </button>
      {notice && <p role="status">{notice}</p>}
      {open && (
        <form onSubmit={save}>
          <h2>Edit title information</h2>
          <label>Title name<input required maxLength={200} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
          <label>Release year<input type="number" min="1888" max="2100" value={draft.year} onChange={(event) => setDraft({ ...draft, year: event.target.value })} /></label>
          <label>Main format<select value={draft.format} onChange={(event) => setDraft({ ...draft, format: event.target.value as Title["format"] })}><option value="movie">Movie</option><option value="series">Series</option></select></label>
          <fieldset><legend>Additional categories</legend>
            {(["anime", "documentary", "animation"] as const).map((category) => <label key={category}><input type="checkbox" checked={draft.classifications.includes(category)} onChange={(event) => setDraft({ ...draft, classifications: event.target.checked ? [...draft.classifications, category] : draft.classifications.filter((value) => value !== category) })} />{classificationLabels[category]}</label>)}
          </fieldset>
          <label>Description<textarea maxLength={2000} value={draft.synopsis} onChange={(event) => setDraft({ ...draft, synopsis: event.target.value })} /></label>
          <button type="submit" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button>
        </form>
      )}
    </div>
  );
}
export function Catalogue() {
  const [items, setItems] = useState<Title[]>([]);
  const [query, setQuery] = useState("");
  const detailId = location.pathname.match(/^\/titles\/(\d+)\/?$/)?.[1];
  const [selected, setSelected] = useState<Title | null>(null);
  const [detailError, setDetailError] = useState("");
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [episodes, setEpisodes] = useState<Record<number, Episode[]>>({});
  const [seriesMessage, setSeriesMessage] = useState("");
  const [category, setCategory] = useState("all");
  const [sort, setSort] = useState("recent");
  const [appliedSort, setAppliedSort] = useState("recent");
  const [loadingTitles, setLoadingTitles] = useState(true);
  const [titlesPage, setTitlesPage] = useState(1);
  const [titlesNextPage, setTitlesNextPage] = useState<number | null>(null);
  const appliedSearch = useRef<URLSearchParams | null>(null);
  const searchSerial = useRef(0);
  const liveRefresh = useRef<() => void>(() => {});
  const [year, setYear] = useState("");
  const [genre, setGenre] = useState("");
  const [minScore, setMinScore] = useState("");
  const [message, setMessage] = useState("");
  const [member, setMember] = useState(false);
  const [profile, setProfile] = useState<{
    id: string;
    username: string;
    role: string;
  } | null>(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [token, setToken] = useState("");
  const [titleReportOpen, setTitleReportOpen] = useState(false);
  const [titleReportReason, setTitleReportReason] = useState("inappropriate");
  const [titleReportDetails, setTitleReportDetails] = useState("");
  const [titleReportMessage, setTitleReportMessage] = useState("");
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [posterRetryId, setPosterRetryId] = useState<string | null>(null);
  const [posterRetryFile, setPosterRetryFile] = useState<File | null>(null);
  const [matches, setMatches] = useState<Title[]>([]);
  const [importConflict, setImportConflict] = useState<{
    id: number;
    mediaType: string;
  } | null>(null);
  const [poster, setPoster] = useState<File | null>(null);
  const [external, setExternal] = useState<
    Array<{
      id: number;
      mediaType: string;
      name: string;
      year: string;
      poster: string | null;
    }>
  >([]);
  const [tmdbQuery, setTmdbQuery] = useState("");
  const [tmdbMessage, setTmdbMessage] = useState("");
  const [tmdbLoading, setTmdbLoading] = useState(false);
  const [draft, setDraft] = useState({
    name: "",
    year: "",
    format: "" as "" | "movie" | "series",
    classifications: [] as string[],
    genres: "",
    synopsis: "",
  });
  function clearPublishedEntry() {
    setDraft({
      name: "",
      year: "",
      format: "",
      classifications: [],
      genres: "",
      synopsis: "",
    });
    setPoster(null);
    setTmdbQuery("");
    setTmdbMessage("");
    setExternal([]);
    setMatches([]);
    setImportConflict(null);
  }
  async function search(
    q: string,
    selectedCategory = category,
    page = 1,
    useApplied = false,
    silent = false,
  ) {
    const serial = ++searchSerial.current;
    if (!silent) setLoadingTitles(true);
    try {
      const params =
        useApplied && appliedSearch.current
          ? new URLSearchParams(appliedSearch.current)
          : new URLSearchParams({ q, category: selectedCategory, sort });
      if (!useApplied) {
        if (year) params.set("year", year);
        if (genre.trim()) params.set("genre", genre.trim());
        if (minScore !== "") params.set("minScore", minScore);
      }
      params.set("page", String(page));
      const r = await fetch(`/api/v1/titles?${params}`);
      if (!r.ok) throw new Error();
      const result = await r.json();
      if (serial !== searchSerial.current) return;
      setItems(result.data);
      setTitlesPage(result.page ?? page);
      setTitlesNextPage(result.nextPage || null);
      setAppliedSort(params.get("sort") || "recent");
      if (!useApplied) appliedSearch.current = new URLSearchParams(params);
      if (!silent) setMessage("");
    } catch {
      if (!silent && serial === searchSerial.current)
        setMessage("The catalogue is unavailable. Please try again.");
    } finally {
      if (serial === searchSerial.current) setLoadingTitles(false);
    }
  }
  liveRefresh.current = () => {
    void search(query, category, titlesPage, true, true);
  };
  useEffect(() => {
    if (detailId) return;
    let fallback: ReturnType<typeof setInterval> | null = null;
    const refresh = () => liveRefresh.current();
    const startFallback = () => {
      if (!fallback)
        fallback = setInterval(() => {
          if (document.visibilityState === "visible") refresh();
        }, 15000);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    if (typeof EventSource === "undefined") {
      startFallback();
      return () => {
        document.removeEventListener("visibilitychange", onVisible);
        if (fallback) clearInterval(fallback);
      };
    }
    const events = new EventSource("/api/v1/titles/events");
    let connectedOnce = false;
    events.addEventListener("title", refresh);
    events.addEventListener("error", startFallback);
    events.addEventListener("open", () => {
      if (fallback) {
        clearInterval(fallback);
        fallback = null;
      }
      if (connectedOnce) refresh();
      connectedOnce = true;
    });
    return () => {
      events.close();
      document.removeEventListener("visibilitychange", onVisible);
      if (fallback) clearInterval(fallback);
    };
  }, [detailId]);
  useEffect(() => {
    void search("", "all");
    if (detailId) {
      fetch(`/api/v1/titles/${detailId}`)
        .then(async (r) => {
          if (!r.ok) throw Error();
          const title: Title = (await r.json()).data;
          setSelected(title);
          if (title.format === "series") {
            const response = await fetch(`/api/v1/titles/${detailId}/seasons`);
            if (!response.ok)
              setSeriesMessage(
                "Series information is temporarily unavailable.",
              );
            else setSeasons((await response.json()).data);
          }
        })
        .catch(() =>
          setDetailError(
            "This title could not be found or is temporarily unavailable.",
          ),
        );
    }
    fetch("/api/v1/session")
      .then((r) => r.json())
      .then((j) => {
        setMember(!!j.data?.member);
        setProfile(j.data?.member || null);
        setToken(j.data?.csrfToken || "");
      })
      .catch(() => {})
      .finally(() => setSessionReady(true));
  }, []);
  async function signOut() {
    try {
      const response = await fetch("/api/v1/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
        body: "{}",
      });
      if (!response.ok) throw Error();
      location.assign("/");
    } catch {
      setMessage("Could not sign out. Please try again.");
    }
  }
  async function submit(e: FormEvent, confirmDistinct = false) {
    e.preventDefault();
    if (saving) return;
    if (!draft.format) {
      setMessage("Choose Movie or Series as the title's main format.");
      return;
    }
    setSaving(true);
    try {
      const r = await fetch("/api/v1/titles", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
        body: JSON.stringify({
          name: draft.name,
          releaseYear: draft.year ? Number(draft.year) : null,
          format: draft.format,
          classifications: draft.classifications,
          genres: draft.genres
            .split(",")
            .map((g) => g.trim())
            .filter(Boolean),
          synopsis: draft.synopsis,
          confirmDistinct,
        }),
      });
      const j = await r.json();
      if (!r.ok) {
        setMessage(j.error?.message || "Unable to save title.");
        setMatches(j.error?.matches || []);
        return;
      }
      const titleId = String(j.data.id);
      let notice = "Title added as unverified.";
      if (poster) {
        const upload = await uploadPoster(titleId);
        if (!upload.ok) {
          setPosterRetryId(titleId);
          setPosterRetryFile(poster);
          notice = `Title added, but the poster upload failed: ${upload.message}`;
        } else {
          setPosterRetryId(null);
          setPosterRetryFile(null);
        }
      } else {
        setPosterRetryId(null);
        setPosterRetryFile(null);
      }
      setAdding(false);
      clearPublishedEntry();
      await search("");
      setMessage(notice);
    } catch {
      setMessage(
        "Unable to save the title. Check your connection and try again.",
      );
    } finally {
      setSaving(false);
    }
  }
  async function uploadPoster(
    titleId: string,
    file: File | null = poster,
  ): Promise<{ ok: boolean; message: string }> {
    if (!file) return { ok: false, message: "Choose a poster image first." };
    try {
      const form = new FormData();
      form.set("poster", file);
      const response = await fetch(`/api/v1/titles/${titleId}/poster`, {
        method: "POST",
        headers: { "X-CSRF-Token": token },
        body: form,
      });
      const result = await response.json().catch(() => null);
      return response.ok
        ? { ok: true, message: "Poster uploaded." }
        : {
            ok: false,
            message:
              result?.error?.message ||
              `The server rejected the poster upload (HTTP ${response.status}).`,
          };
    } catch {
      return {
        ok: false,
        message: "Could not reach the poster upload service. Try again.",
      };
    }
  }
  async function importTitle(
    t: { id: number; mediaType: string },
    confirmDistinct = false,
  ) {
    try {
      const r = await fetch("/api/v1/titles/import", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
        body: JSON.stringify({ ...t, confirmDistinct }),
      });
      const j = await r.json();
      if (!r.ok) {
        setMessage(j.error?.message || "Unable to import title.");
        setMatches(j.error?.matches || []);
        setImportConflict(r.status === 409 ? t : null);
        return;
      }
      setAdding(false);
      clearPublishedEntry();
      await search("");
      setMessage(
        r.status === 200
          ? "This title is already in the catalogue."
          : "Title imported from TMDB.",
      );
    } catch {
      setMessage("Unable to reach the server. Please try again.");
    }
  }
  async function searchTmdb(event: FormEvent) {
    event.preventDefault();
    const title = tmdbQuery.trim() || draft.name.trim();
    if (!title) {
      setTmdbMessage("Enter a title to search TMDB.");
      return;
    }
    setTmdbLoading(true);
    setTmdbMessage("");
    setExternal([]);
    try {
      const response = await fetch(
        `/api/v1/catalogue/tmdb?q=${encodeURIComponent(title)}`,
      );
      const result = await response.json();
      if (!response.ok) {
        setTmdbMessage(result.error?.message || "TMDB search failed.");
        return;
      }
      setExternal(result.data);
      if (result.data.length === 0)
        setTmdbMessage(
          "No TMDB matches found. You can add the title manually.",
        );
    } catch {
      setTmdbMessage("Could not reach TMDB search. Please try again.");
    } finally {
      setTmdbLoading(false);
    }
  }
  return (
    <main className={styles.page}>
      <header className={styles.discoverNav}>
        <strong>
          Fan<span>Reviewz</span>
        </strong>
        <nav>
          <a href="/">Discover</a>
          {profile ? (
            <>
              <a href={`/members/${profile.id}`}>
                My profile ({profile.username})
              </a>
              <a href="/account">Account settings</a>
              {profile.role === "admin" && <a href="/admin">Moderation</a>}
              <button type="button" onClick={() => void signOut()}>Sign out</button>
            </>
          ) : sessionReady ? (
            <>
              <a href="/account">Sign in</a>
              <a href="/account?mode=register">Create account</a>
            </>
          ) : null}
        </nav>
      </header>
      <section>
        {!detailId && (
          <>
            <div className={styles.hero}>
              <small>REAL FANS. HONEST REVIEWS.</small>
              <h1>Find your next favourite movie.</h1>
              <p>
                Explore films, series, animation, anime and documentaries shared
                by the community.
              </p>
            </div>
            <div className={styles.filters}>
              <label className={styles.categoryControl}>
                Category
                <select
                  value={category}
                  onChange={(e) => {
                    setCategory(e.target.value);
                    void search(query, e.target.value);
                  }}
                >
                  <option value="all">All titles</option>
                  <option value="movie">Movies</option>
                  <option value="series">Series</option>
                  <option value="anime">Anime</option>
                  <option value="documentary">Documentaries</option>
                  <option value="animation">Animation</option>
                </select>
              </label>
              <form
                className={styles.searchForm}
                onSubmit={(e) => {
                  e.preventDefault();
                  void search(query);
                }}
              >
                <label>
                  Search FanReviewz catalogue{" "}
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search titles"
                  />
                </label>
                <label>
                  Sort by{" "}
                  <select
                    value={sort}
                    onChange={(e) => setSort(e.target.value)}
                  >
                    <option value="recent">Recently added</option>
                    <option value="highest">Highest rated</option>
                    <option value="mostRated">Most rated</option>
                    <option value="mostReviewed">Most reviewed</option>
                  </select>
                </label>
                <label>
                  Year{" "}
                  <input
                    type="number"
                    min="1888"
                    max="2100"
                    value={year}
                    onChange={(e) => setYear(e.target.value)}
                  />
                </label>
                <label>
                  Genre{" "}
                  <input
                    maxLength={40}
                    value={genre}
                    onChange={(e) => setGenre(e.target.value)}
                  />
                </label>
                <label>
                  Minimum average %{" "}
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={minScore}
                    onChange={(e) => setMinScore(e.target.value)}
                  />
                </label>
                <button>Search</button>
              </form>
            </div>
            <div className={styles.addTitleCallout}>
              <p>
                Want to share a movie, series, anime, animation or documentary?
                Click <strong>Add a title manually</strong> to open the form and
                add its details and poster.
              </p>
              <button aria-expanded={adding} onClick={() => setAdding(!adding)}>
                {adding ? "Close" : "Add a title manually"}
              </button>
            </div>
            {adding && member && (
              <div className={styles.tmdbSearch}>
                <h2>Find a title on TMDB</h2>
                <form
                  className={styles.tmdbSearchForm}
                  onSubmit={(event) => void searchTmdb(event)}
                >
                  <label>
                    Search TMDB to automatically generate movie by title if
                    available
                    <input
                      value={tmdbQuery}
                      maxLength={100}
                      placeholder="Enter a movie or series title"
                      onChange={(event) => setTmdbQuery(event.target.value)}
                    />
                  </label>
                  <button type="submit" disabled={tmdbLoading}>
                    {tmdbLoading ? "Searching…" : "Search TMDB"}
                  </button>
                </form>
                {tmdbMessage && <p role="status">{tmdbMessage}</p>}
                {external.map((t) => (
                  <p className={styles.match} key={`${t.mediaType}-${t.id}`}>
                    {t.poster && (
                      <img
                        className={styles.resultPoster}
                        src={t.poster}
                        alt=""
                      />
                    )}{" "}
                    {t.name} · {t.year || "Year unknown"} ·{" "}
                    {t.mediaType === "tv" ? "Series" : "Movie"}{" "}
                    <button
                      onClick={() =>
                        void importTitle({ id: t.id, mediaType: t.mediaType })
                      }
                    >
                      Add this title
                    </button>
                  </p>
                ))}
                {importConflict && (
                  <div>
                    <p>This title is already in the catalogue:</p>
                    {matches.map((t) => (
                      <p key={t.id}>
                        <a href={`/titles/${t.id}`}>
                          {t.name} · {t.release_year || "Year unknown"}
                        </a>
                      </p>
                    ))}
                    <p>
                      This title is already in FanReviewz. Open its existing
                      page to rate or review it.
                    </p>
                  </div>
                )}
                <small>
                  This product uses the TMDB API but is not endorsed or
                  certified by TMDB.
                </small>
              </div>
            )}
            {adding &&
              (!member ? (
                <p>
                  {" "}
                  <a href="/account">Sign in</a> to add a title.
                </p>
              ) : (
                <form
                  className={styles.manualTitleForm}
                  onSubmit={(e) => void submit(e)}
                >
                  <h2>Add a title manually</h2>
                  <label>
                    Title
                    <input
                      value={draft.name}
                      required
                      maxLength={200}
                      onChange={(e) =>
                        setDraft({ ...draft, name: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    Release year
                    <input
                      type="number"
                      min="1888"
                      max="2100"
                      value={draft.year}
                      onChange={(e) =>
                        setDraft({ ...draft, year: e.target.value })
                      }
                    />
                  </label>
                  <fieldset className={styles.typeFieldset}>
                    <legend>Title type</legend>
                    <p>
                      Choose Movie or Series, then check any labels that also
                      fit.
                    </p>
                    <div className={styles.typeOptions}>
                      {[
                        "movie",
                        "series",
                        "documentary",
                        "animation",
                        "anime",
                      ].map((classification) => (
                        <label key={classification}>
                          <input
                            type="checkbox"
                            checked={
                              classification === "movie" ||
                              classification === "series"
                                ? draft.format === classification
                                : draft.classifications.includes(classification)
                            }
                            onChange={(e) => {
                              if (
                                classification === "movie" ||
                                classification === "series"
                              ) {
                                setDraft({
                                  ...draft,
                                  format: e.target.checked
                                    ? classification
                                    : "",
                                });
                                return;
                              }
                              setDraft({
                                ...draft,
                                classifications: e.target.checked
                                  ? [...draft.classifications, classification]
                                  : draft.classifications.filter(
                                      (c) => c !== classification,
                                    ),
                              });
                            }}
                          />
                          {classificationLabels[classification] ||
                            (classification === "movie" ? "Movie" : "Series")}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <label>
                    Genres (optional, separated by commas)
                    <input
                      value={draft.genres}
                      maxLength={400}
                      onChange={(e) =>
                        setDraft({ ...draft, genres: e.target.value })
                      }
                      placeholder="Science fiction, adventure"
                    />
                  </label>
                  <label>
                    Description
                    <textarea
                      maxLength={2000}
                      value={draft.synopsis}
                      onChange={(e) =>
                        setDraft({ ...draft, synopsis: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    Poster (optional)
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => setPoster(e.target.files?.[0] || null)}
                    />
                  </label>
                  <button disabled={saving}>
                    {saving ? "Saving…" : "Publish unverified title"}
                  </button>
                  {!importConflict &&
                    matches.map((t) => (
                      <p key={t.id}>
                        <a href={`/titles/${t.id}`}>
                          {t.name} · {t.release_year || "Year unknown"}
                        </a>
                      </p>
                    ))}
                </form>
              ))}
            {message && <p role="status">{message}</p>}
            {posterRetryId && (
              <div>
                <label>
                  Choose a different poster (optional)
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => setPosterRetryFile(e.target.files?.[0] || null)}
                  />
                </label>
                <button
                  disabled={saving || !posterRetryFile}
                  onClick={async () => {
                    setSaving(true);
                    const upload = await uploadPoster(posterRetryId, posterRetryFile);
                    if (upload.ok) {
                      setPosterRetryId(null);
                      setPosterRetryFile(null);
                      await search("");
                      setMessage("Poster uploaded.");
                    } else
                      setMessage(`Poster upload failed: ${upload.message}`);
                    setSaving(false);
                  }}
                >
                  Retry poster upload
                </button>
              </div>
            )}
          </>
        )}
        {detailId && (
          <div className={styles.detailBack}>
            <BackLink />
          </div>
        )}
        {detailId && detailError && <p role="alert">{detailError}</p>}
        {detailId && !selected && !detailError && <p>Loading title…</p>}
        {selected ? (
          <article className={styles.movie}>
            <div className={styles.movieHero}>
              {selected.poster_url && (
                <img
                  className={styles.detailPoster}
                  src={selected.poster_url}
                  alt={`Poster for ${selected.name}`}
                />
              )}
              <div>
                <h1>{selected.name}</h1>
                <p className={styles.postedBy}>
                  Posted by {selected.uploader_id ? <a href={`/members/${selected.uploader_id}`}>{selected.posted_by_you ? "you" : selected.uploader_name}</a> : "a FanReviewz member"}
                </p>
                <p className={styles.titleMeta}>
                  {selected.release_year || "Year unknown"} ·{" "}
                  {titleTypeLabel(selected)}
                </p>
                <p className={styles.titleMeta}>
                  {selected.verification === "unverified"
                    ? "Unverified"
                    : "Verified"}
                </p>
                <p>{selected.synopsis || "No description yet."}</p>
                {selected.genres.length > 0 && (
                  <p>Genres: {selected.genres.join(", ")}</p>
                )}
                <div className={styles.community}>
                  <p>
                    {selected.rating_count
                      ? `${Number(selected.average_score?.toFixed(1))}% community average · ${selected.rating_count} ${selected.rating_count === 1 ? "rating" : "ratings"} · ${selected.written_count} written ${selected.written_count === 1 ? "review" : "reviews"}`
                      : "No ratings yet."}
                  </p>
                </div>
              </div>
            </div>
            {selected.can_edit_title && <TitleDetailEditor key={selected.id} title={selected} token={token} onSaved={setSelected} />}
            {selected.can_upload_poster && !selected.poster_url && (
              <form
                className={styles.posterUploadForm}
                onSubmit={async (event) => {
                  event.preventDefault();
                  setSaving(true);
                  const upload = await uploadPoster(selected.id, poster);
                  if (upload.ok) {
                    setPoster(null);
                    setPosterRetryId(null);
                    const response = await fetch(
                      `/api/v1/titles/${selected.id}`,
                    );
                    if (response.ok) setSelected((await response.json()).data);
                    setMessage("Poster uploaded.");
                  } else {
                    setMessage(`Poster upload failed: ${upload.message}`);
                  }
                  setSaving(false);
                }}
              >
                <p>
                  The poster is missing. Choose a JPEG, PNG or WebP image under
                  5 MB and upload it here.
                </p>
                <label>
                  Poster image
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(event) =>
                      setPoster(event.target.files?.[0] || null)
                    }
                    required
                  />
                </label>
                <button type="submit" disabled={saving || !poster}>
                  {saving ? "Uploading…" : "Upload poster"}
                </button>
              </form>
            )}
            <button
              type="button"
              onClick={() => setTitleReportOpen((open) => !open)}
            >
              {titleReportOpen ? "Cancel report" : "Report title"}
            </button>
            {titleReportOpen && (
              <form
                onSubmit={async (event) => {
                  event.preventDefault();
                  setTitleReportMessage("");
                  try {
                    const response = await fetch("/api/v1/reports", {
                      method: "POST",
                      headers: {
                        "Content-Type": "application/json",
                        "X-CSRF-Token": token,
                      },
                      body: JSON.stringify({
                        targetType: "title",
                        targetId: selected.id,
                        reason: titleReportReason,
                        details: titleReportDetails,
                      }),
                    });
                    if (!response.ok)
                      throw Error(
                        (await response.json()).error?.message ||
                          "Could not submit the report.",
                      );
                    setTitleReportMessage(
                      "Report sent to the moderation team.",
                    );
                    setTitleReportOpen(false);
                  } catch (error) {
                    setTitleReportMessage(
                      error instanceof Error
                        ? error.message
                        : "Could not submit the report.",
                    );
                  }
                }}
              >
                <label>
                  Reason{" "}
                  <select
                    value={titleReportReason}
                    onChange={(event) =>
                      setTitleReportReason(event.target.value)
                    }
                  >
                    <option value="inappropriate">
                      Inappropriate title information
                    </option>
                    <option value="spam">Spam</option>
                    <option value="other">Other</option>
                  </select>
                </label>
                <label>
                  Details (optional)
                  <textarea
                    maxLength={500}
                    value={titleReportDetails}
                    onChange={(event) =>
                      setTitleReportDetails(event.target.value)
                    }
                  />
                </label>
                <button type="submit">Send report</button>
              </form>
            )}
            {titleReportMessage && <p role="status">{titleReportMessage}</p>}
            {selected.format === "series" && (
              <div>
                <h3>Series information</h3>
                <p>
                  Production status: {selected.production_status || "Unknown"}
                </p>
                {seriesMessage && <p>{seriesMessage}</p>}
                {seasons.length === 0 && !seriesMessage && (
                  <p>No season information available.</p>
                )}
                {seasons.map((s) => (
                  <div key={s.number}>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const r = await fetch(
                            `/api/v1/titles/${selected.id}/seasons/${s.number}/episodes`,
                          );
                          if (!r.ok) throw Error();
                          setEpisodes({
                            ...episodes,
                            [s.number]: (await r.json()).data,
                          });
                        } catch {
                          setSeriesMessage(
                            "Episode information is temporarily unavailable.",
                          );
                        }
                      }}
                    >
                      {s.name || `Season ${s.number}`} · {s.episodeCount}{" "}
                      episodes
                    </button>
                    {episodes[s.number] && (
                      <ol>
                        {episodes[s.number]?.map((e) => (
                          <li key={e.number}>
                            {e.number}. {e.name}
                            {e.airDate ? ` (${e.airDate})` : ""}
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                ))}
              </div>
            )}
            <ReviewSection
              titleId={selected.id}
              member={member}
              token={token}
              viewerId={profile?.id}
              onChange={() => {
                void fetch(`/api/v1/titles/${selected.id}`)
                  .then((r) => r.json())
                  .then((j) => setSelected(j.data));
              }}
            />
          </article>
        ) : !detailId ? (
          <>
            <h2 className={styles.sectionTitle}>
              {appliedSort === "highest"
                ? "Highest rated"
                : appliedSort === "mostRated"
                  ? "Most rated"
                  : appliedSort === "mostReviewed"
                    ? "Most reviewed"
                    : "Recently added"}
            </h2>
            {appliedSort === "highest" && (
              <p>
                Titles with more ratings carry more weight. Verified titles need
                at least 10 ratings to appear.
              </p>
            )}
            {loadingTitles ? (
              <p role="status">Loading titles…</p>
            ) : items.length === 0 ? (
              <p>
                No titles match these filters. Try recently added titles or
                adjust your filters.
              </p>
            ) : (
              <div className={styles.grid}>
                {items.map((t) => (
                  <a
                    className={styles.card}
                    key={t.id}
                    href={`/titles/${t.id}`}
                  >
                    <div className={styles.poster}>
                      {t.poster_url ? <img src={t.poster_url} alt="" /> : "▶"}
                    </div>
                    <strong>{t.name}</strong>
                    <small>
                      {t.release_year || "Year unknown"} · {titleTypeLabel(t)}
                    </small>
                    <small>
                      {t.verification === "unverified"
                        ? "Unverified"
                        : "Verified"}
                    </small>
                    <small>
                      {t.rating_count
                        ? `${Number(t.average_score?.toFixed(1))}% · ${t.rating_count} ${t.rating_count === 1 ? "rating" : "ratings"}`
                        : "No ratings yet"}
                    </small>
                  </a>
                ))}
              </div>
            )}
            <nav
              className={styles.profilePagination}
              aria-label="Catalogue pages"
            >
              <button
                type="button"
                disabled={titlesPage <= 1 || loadingTitles}
                onClick={() =>
                  void search(query, category, titlesPage - 1, true)
                }
              >
                Previous titles
              </button>
              <span>Page {titlesPage}</span>
              <button
                type="button"
                disabled={!titlesNextPage || loadingTitles}
                onClick={() => {
                  if (titlesNextPage)
                    void search(query, category, titlesNextPage, true);
                }}
              >
                Next titles
              </button>
            </nav>
            <RecentReviews viewerId={profile?.id} />
          </>
        ) : null}
      </section>
    </main>
  );
}
