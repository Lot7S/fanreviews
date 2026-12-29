// @vitest-environment jsdom
import React from "react";
import { afterEach, expect, test, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { Catalogue } from "./src/Catalogue";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState({}, "", "/");
});

test("an open Discover page refreshes when another member adds a title", async () => {
  let titles = [{ id: "1", name: "First film", release_year: 2026, format: "movie", classifications: [], genres: [], synopsis: "", poster_url: null, verification: "unverified", production_status: null, average_score: null, rating_count: 0, written_count: 0 }];
  class FakeEventSource {
    static current: FakeEventSource;
    private listeners = new Map<string, Array<() => void>>();
    constructor(readonly url: string) { FakeEventSource.current = this; }
    addEventListener(name: string, listener: () => void) {
      this.listeners.set(name, [...(this.listeners.get(name) || []), listener]);
    }
    emit(name: string) { this.listeners.get(name)?.forEach((listener) => listener()); }
    close() {}
  }
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url === "/api/v1/session")
      return { ok: true, json: async () => ({ data: { member: null } }) };
    if (url.startsWith("/api/v1/titles?"))
      return { ok: true, json: async () => ({ data: titles }) };
    if (url.startsWith("/api/v1/reviews?limit=10"))
      return { ok: true, json: async () => ({ data: [] }) };
    throw Error(`Unexpected request ${url}`);
  }));
  render(<Catalogue />);
  expect(await screen.findByText("First film")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/account");
  expect(screen.getByRole("link", { name: "Create account" }).getAttribute("href")).toBe("/account?mode=register");
  expect(FakeEventSource.current.url).toBe("/api/v1/titles/events");
  titles = [{ ...titles[0], id: "2", name: "Newly added film" }, ...titles];
  FakeEventSource.current.emit("title");
  expect(await screen.findByText("Newly added film")).toBeTruthy();
});

test.each([
  ["uploader", true],
  ["another member", false],
])("title page credits the %s and limits editing", async (_, ownsTitle) => {
  window.history.replaceState({}, "", "/titles/42");
  let titleName = "My film";
  const fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
    if (url === "/api/v1/session")
      return { ok: true, json: async () => ({ data: { member: { id: ownsTitle ? "7" : "8", username: "Fan", role: "member" }, csrfToken: "csrf" } }) };
    if (url === "/api/v1/titles/42" && options?.method === "PATCH") {
      expect(options.headers).toMatchObject({ "X-CSRF-Token": "csrf" });
      titleName = JSON.parse(String(options.body)).name;
      return { ok: true, json: async () => ({ data: { version: 2 } }) };
    }
    if (url === "/api/v1/titles/42")
      return { ok: true, json: async () => ({ data: {
        id: "42", version: titleName === "My film" ? 1 : 2, name: titleName,
        release_year: 2026, format: "movie", classifications: [], genres: [],
        synopsis: "", poster_url: null, verification: "unverified",
        production_status: null, rating_count: 0, written_count: 0,
        average_score: null, uploader_id: "7", uploader_name: "Creator",
        posted_by_you: ownsTitle, can_edit_title: ownsTitle,
      } }) };
    if (url.startsWith("/api/v1/titles?"))
      return { ok: true, json: async () => ({ data: [] }) };
    if (url.startsWith("/api/v1/reviews?titleId="))
      return { ok: true, json: async () => ({ data: [] }) };
    if (url.endsWith("/my-review"))
      return { ok: true, json: async () => ({ data: null }) };
    if (url.endsWith("/my-viewings"))
      return { ok: true, json: async () => ({ data: [] }) };
    throw Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<Catalogue />);
  const uploaderLink = await screen.findByRole("link", { name: ownsTitle ? "you" : "Creator" });
  expect(uploaderLink.getAttribute("href")).toBe("/members/7");
  expect(screen.getByRole("link", { name: "My profile (Fan)" })).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Create account" })).toBeNull();
  expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
  expect(Boolean(screen.queryByRole("button", { name: "Edit title information" }))).toBe(ownsTitle);
  if (ownsTitle) {
    fireEvent.click(screen.getByRole("button", { name: "Edit title information" }));
    fireEvent.change(screen.getByLabelText("Title name"), { target: { value: "My corrected film" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("heading", { name: "My corrected film" })).toBeTruthy();
    expect(screen.queryByLabelText("Title name")).toBeNull();
  }
});

test("Discover paginates 18 titles and 10 recent reviews independently", async () => {
  const titles = Array.from({ length: 20 }, (_, i) => ({
    id: String(i + 1),
    name: `Discover title ${i + 1}`,
    release_year: 2026,
    format: "movie",
    classifications: [],
    genres: [],
    synopsis: "",
    poster_url: null,
    verification: "unverified",
    production_status: null,
    average_score: null,
    rating_count: 0,
    written_count: 0,
  }));
  const reviews = Array.from({ length: 21 }, (_, i) => ({
    id: String(i + 1),
    title_id: String(i + 1),
    title_name: `Reviewed work ${i + 1}`,
    author_id: "4",
    username: "Fan",
    score: 80,
    body: `Review text ${i + 1}`,
    spoiler: false,
    written_at: "2026-01-01",
  }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url === "/api/v1/session")
        return { ok: true, json: async () => ({ data: { member: null } }) };
      if (url.startsWith("/api/v1/titles?")) {
        const page = Number(
          new URL(url, "http://local.test").searchParams.get("page") || 1,
        );
        return {
          ok: true,
          json: async () => ({
            data: titles.slice((page - 1) * 18, page * 18),
            page,
            nextPage: page * 18 < titles.length ? page + 1 : null,
          }),
        };
      }
      if (url.startsWith("/api/v1/reviews?limit=10")) {
        const start = Number(
          new URL(url, "http://local.test").searchParams.get("cursor") || 0,
        );
        return {
          ok: true,
          json: async () => ({
            data: reviews.slice(start, start + 10),
            nextCursor: start + 10 < reviews.length ? String(start + 10) : null,
          }),
        };
      }
      throw Error(`Unexpected request ${url}`);
    }),
  );
  render(<Catalogue />);
  expect(await screen.findByText("Discover title 1")).toBeTruthy();
  expect(screen.getAllByText(/^Discover title \d+$/)).toHaveLength(18);
  expect(await screen.findByText("Review text 1")).toBeTruthy();
  expect(screen.getAllByText(/^Review text \d+$/)).toHaveLength(10);
  fireEvent.click(screen.getByRole("button", { name: "Next titles" }));
  expect(await screen.findByText("Discover title 19")).toBeTruthy();
  expect(screen.queryByText("Discover title 1")).toBeNull();
  expect(screen.getByText("Review text 1")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Next reviews" }));
  expect(await screen.findByText("Review text 11")).toBeTruthy();
  expect(screen.queryByText("Review text 1")).toBeNull();
  expect(screen.getByText("Discover title 19")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Previous titles" }));
  expect(await screen.findByText("Discover title 1")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Previous reviews" }));
  expect(await screen.findByText("Review text 1")).toBeTruthy();
});

test.each([
  ["admin", true],
  ["member", false],
])("%s session controls moderation navigation", async (role, shouldSeeLink) => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url === "/api/v1/session")
        return {
          ok: true,
          json: async () => ({
            data: {
              member: { id: "1", username: "Movie Fan", role },
              csrfToken: "token",
            },
          }),
        };
      if (url.startsWith("/api/v1/titles?"))
        return { ok: true, json: async () => ({ data: [] }) };
      throw Error(`Unexpected request: ${url}`);
    }),
  );
  render(<Catalogue />);
  await screen.findByRole("link", { name: "My profile (Movie Fan)" });
  const moderation = screen.queryByRole("link", { name: "Moderation" });
  expect(Boolean(moderation)).toBe(shouldSeeLink);
  if (moderation) expect(moderation.getAttribute("href")).toBe("/admin");
});

test("a saved title can retry a failed poster upload without creating another title", async () => {
  let posts = 0;
  let uploads = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, options?: RequestInit) => {
      if (url === "/api/v1/session")
        return {
          ok: true,
          json: async () => ({
            data: { member: { id: "1" }, csrfToken: "token" },
          }),
        };
      if (url === "/api/v1/titles" && options?.method === "POST") {
        posts++;
        return { ok: true, json: async () => ({ data: { id: "42" } }) };
      }
      if (url === "/api/v1/titles/42/poster") {
        uploads++;
        return {
          ok: uploads > 1,
          json: async () =>
            uploads > 1
              ? { data: {} }
              : { error: { message: "Upload failed." } },
        };
      }
      if (url.startsWith("/api/v1/titles?"))
        return { ok: true, json: async () => ({ data: [] }) };
      throw Error(`Unexpected request: ${url}`);
    }),
  );
  render(<Catalogue />);
  await screen.findByText("Account settings");
  fireEvent.click(screen.getByRole("button", { name: "Add a title manually" }));
  fireEvent.change(screen.getByLabelText("Title"), {
    target: { value: "Test title" },
  });
  fireEvent.click(screen.getByRole("checkbox", { name: "Movie" }));
  fireEvent.change(screen.getByLabelText("Poster (optional)"), {
    target: {
      files: [new File(["image"], "poster.png", { type: "image/png" })],
    },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Publish unverified title" }),
  );
  await screen.findByRole("button", { name: "Retry poster upload" });
  fireEvent.click(screen.getByRole("button", { name: "Add a title manually" }));
  expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("");
  expect((screen.getByLabelText("Description") as HTMLTextAreaElement).value).toBe("");
  expect((screen.getByRole("checkbox", { name: "Movie" }) as HTMLInputElement).checked).toBe(false);
  fireEvent.click(
    await screen.findByRole("button", { name: "Retry poster upload" }),
  );
  await waitFor(() =>
    expect(screen.getByRole("status").textContent).toBe("Poster uploaded."),
  );
  expect(posts).toBe(1);
  expect(uploads).toBe(2);
});

test("TMDB search uses its own title field and shows matches beside the form", async () => {
  const requests: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      requests.push(url);
      if (url === "/api/v1/session")
        return {
          ok: true,
          json: async () => ({
            data: { member: { id: "1", username: "Fan", role: "member" } },
          }),
        };
      if (url.startsWith("/api/v1/titles?"))
        return { ok: true, json: async () => ({ data: [] }) };
      if (url === "/api/v1/catalogue/tmdb?q=Snowpiercer")
        return {
          ok: true,
          json: async () => ({
            data: [
              {
                id: 1,
                mediaType: "movie",
                name: "Snowpiercer",
                year: "2013",
                poster: null,
              },
            ],
          }),
        };
      if (url === "/api/v1/titles/import")
        return { ok: true, status: 201, json: async () => ({ data: { id: "42" } }) };
      throw Error(`Unexpected request: ${url}`);
    }),
  );
  render(<Catalogue />);
  await screen.findByRole("link", { name: "My profile (Fan)" });
  fireEvent.click(screen.getByRole("button", { name: "Add a title manually" }));
  fireEvent.change(
    screen.getByLabelText(
      "Search TMDB to automatically generate movie by title if available",
    ),
    {
      target: { value: "Snowpiercer" },
    },
  );
  fireEvent.click(screen.getByRole("button", { name: "Search TMDB" }));
  expect(
    await screen.findByRole("button", { name: "Add this title" }),
  ).toBeTruthy();
  expect(requests).toContain("/api/v1/catalogue/tmdb?q=Snowpiercer");
  fireEvent.click(screen.getByRole("button", { name: "Add this title" }));
  await screen.findByText("Title imported from TMDB.");
  fireEvent.click(screen.getByRole("button", { name: "Add a title manually" }));
  expect((screen.getByLabelText("Search TMDB to automatically generate movie by title if available") as HTMLInputElement).value).toBe("");
  expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("");
  expect(screen.queryByRole("button", { name: "Add this title" })).toBeNull();
});
