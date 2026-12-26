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
});

test.each([
  ["admin", true],
  ["member", false],
])("%s session controls moderation navigation", async (role, shouldSeeLink) => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url === "/api/v1/session")
      return { ok: true, json: async () => ({ data: { member: { id: "1", username: "Movie Fan", role }, csrfToken: "token" } }) };
    if (url.startsWith("/api/v1/titles?"))
      return { ok: true, json: async () => ({ data: [] }) };
    throw Error(`Unexpected request: ${url}`);
  }));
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
            uploads > 1 ? { data: {} } : { error: { message: "Upload failed." } },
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
          json: async () => ({ data: { member: { id: "1", username: "Fan", role: "member" } } }),
        };
      if (url.startsWith("/api/v1/titles?"))
        return { ok: true, json: async () => ({ data: [] }) };
      if (url === "/api/v1/catalogue/tmdb?q=Snowpiercer")
        return {
          ok: true,
          json: async () => ({
            data: [{ id: 1, mediaType: "movie", name: "Snowpiercer", year: "2013", poster: null }],
          }),
        };
      throw Error(`Unexpected request: ${url}`);
    }),
  );
  render(<Catalogue />);
  await screen.findByRole("link", { name: "My profile (Fan)" });
  fireEvent.click(screen.getByRole("button", { name: "Add a title manually" }));
  fireEvent.change(screen.getByLabelText("Search TMDB to automatically generate movie by title if available"), {
    target: { value: "Snowpiercer" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Search TMDB" }));
  expect(await screen.findByRole("button", { name: "Add this title" })).toBeTruthy();
  expect(requests).toContain("/api/v1/catalogue/tmdb?q=Snowpiercer");
});
