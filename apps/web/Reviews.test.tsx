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
import { PublicProfile, PublicReview, RecentReviews, ReviewSection } from "./src/Reviews";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("review links say you only for the signed-in author", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => ({
    ok: true,
    json: async () => ({ data: [
      { id: "1", title_id: "10", title_name: "First film", author_id: "4", username: "Rosie", score: 80, body: "Good", spoiler: false, written_at: "2026-01-01" },
      { id: "2", title_id: "11", title_name: "Second film", author_id: "5", username: "Taylor", score: 70, body: "Fine", spoiler: false, written_at: "2026-01-02" },
    ] }),
  })));
  render(<RecentReviews viewerId="4" />);
  expect((await screen.findByRole("link", { name: "you" })).getAttribute("href")).toBe("/members/4");
  expect(screen.getByRole("link", { name: "Taylor" }).getAttribute("href")).toBe("/members/5");
  expect(screen.queryByRole("link", { name: "Rosie" })).toBeNull();
});

test("a member can save zero percent with no written review", async () => {
  let saved = false;
  const send = vi.fn(async (url: string, options?: RequestInit) => {
    if (options?.method === "PUT") {
      saved = true;
      return {
        ok: true,
        json: async () => ({ data: { id: "1", version: 1 } }),
      };
    }
    if (url.endsWith("/my-review"))
      return {
        ok: true,
        json: async () => ({
          data: saved
            ? { id: "1", score: 0, body: null, spoiler: false, version: 1 }
            : null,
        }),
      };
    if (url.endsWith("/my-viewings"))
      return { ok: true, json: async () => ({ data: [] }) };
    if (url.startsWith("/api/v1/reviews?"))
      return { ok: true, json: async () => ({ data: [] }) };
    throw Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal("fetch", send);
  render(
    <ReviewSection
      titleId="4"
      member={true}
      token="csrf"
      onChange={() => {}}
    />,
  );
  await waitFor(() =>
    expect(
      screen
        .getByRole("button", { name: "Save rating" })
        .hasAttribute("disabled"),
    ).toBe(false),
  );
  fireEvent.change(screen.getByLabelText("Rating (%)"), {
    target: { value: "0" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save rating" }));
  await screen.findByText("Your rating was saved.");
  const call = send.mock.calls.find(([, options]) => options?.method === "PUT");
  expect(JSON.parse(String(call?.[1]?.body))).toEqual({
    score: 0,
    body: "",
    spoiler: false,
  });
  expect(screen.getByText("No written reviews yet.")).toBeTruthy();
});

test("spoiler text remains hidden until the reader reveals it", async () => {
  let releaseReveal!: (value: {
    ok: boolean;
    json: () => Promise<object>;
  }) => void;
  const revealResponse = new Promise<{
    ok: boolean;
    json: () => Promise<object>;
  }>((resolve) => {
    releaseReveal = resolve;
  });
  const fetchMock = vi.fn(async (url: string) =>
    url.endsWith("/reveal")
      ? revealResponse
      : {
          ok: true,
          json: async () => ({
            data: {
              id: "9",
              title_id: "4",
              title_name: "Test film",
              author_id: "2",
              username: "fan",
              score: 90,
              body: null,
              spoiler: true,
              written_at: "2026-01-01T00:00:00Z",
            },
          }),
        },
  );
  vi.stubGlobal("fetch", fetchMock);
  render(<PublicReview id="9" />);
  const button = await screen.findByRole(
    "button",
    { name: "Reveal review" },
    { timeout: 10000 },
  );
  expect(screen.queryByText("The ending is surprising.")).toBeNull();
  expect(fetchMock).not.toHaveBeenCalledWith(
    "/api/v1/reviews/9/reveal",
    expect.anything(),
  );
  fireEvent.click(button);
  expect(fetchMock).toHaveBeenCalledWith("/api/v1/reviews/9/reveal", {
    cache: "no-store",
  });
  expect(screen.queryByText("The ending is surprising.")).toBeNull();
  releaseReveal({
    ok: true,
    json: async () => ({ data: { body: "The ending is surprising." } }),
  });
  expect(
    await screen.findByText("The ending is surprising.", {}, { timeout: 5000 }),
  ).toBeTruthy();
}, 15000);

test("the review limit counts Unicode characters consistently", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url.endsWith("/my-review")
        ? { ok: true, json: async () => ({ data: null }) }
        : { ok: true, json: async () => ({ data: [] }) },
    ),
  );
  render(
    <ReviewSection
      titleId="4"
      member={true}
      token="csrf"
      onChange={() => {}}
    />,
  );
  await waitFor(() =>
    expect(
      screen
        .getByRole("button", { name: "Save rating" })
        .hasAttribute("disabled"),
    ).toBe(false),
  );
  const input = screen.getByLabelText(
    "Review (optional, up to 1,000 characters)",
  ) as HTMLTextAreaElement;
  fireEvent.change(input, { target: { value: "🎬".repeat(1000) } });
  expect(Array.from(input.value)).toHaveLength(1000);
  fireEvent.change(input, { target: { value: "🎬".repeat(1001) } });
  expect(Array.from(input.value)).toHaveLength(1000);
});

test("a signed-in member sees their public profile and edit link", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url === "/api/v1/session")
        return {
          ok: true,
          json: async () => ({
            data: {
              member: { id: "4", username: "Test Admin" },
              csrfToken: "token",
            },
          }),
        };
      if (url === "/api/v1/members/4")
        return {
          ok: true,
          json: async () => ({
            data: { username: "Test Admin", bio: "Movie fan" },
          }),
        };
      return { ok: true, json: async () => ({ data: [], nextCursor: null }) };
    }),
  );
  render(<PublicProfile id="4" />);
  expect(
    await screen.findByText("This is your public profile.", { exact: false }),
  ).toBeTruthy();
  expect(
    screen
      .getByRole("link", { name: "Change profile photo" })
      .getAttribute("href"),
  ).toBe("/account#photo");
  expect(
    screen
      .getByRole("link", { name: "Edit your name and bio" })
      .getAttribute("href"),
  ).toBe("/account#profile-details");
  expect(screen.queryByRole("button", { name: "Report profile" })).toBeNull();
});

test("an uploader can find a title without a review, correct it, and delete it", async () => {
  let title: Record<string, unknown> | null = {
    id: "19",
    name: "Unfinished Mov",
    release_year: 2026,
    format: "movie",
    classifications: [],
    synopsis: "",
    poster_url: null,
    verification: "unverified",
    version: 1,
    can_edit: true,
    can_delete: true,
  };
  const send = vi.fn(async (url: string, options?: RequestInit) => {
    if (url === "/api/v1/session")
      return {
        ok: true,
        json: async () => ({
          data: {
            member: { id: "4", username: "Uploader" },
            csrfToken: "csrf",
          },
        }),
      };
    if (url === "/api/v1/members/4")
      return {
        ok: true,
        json: async () => ({ data: { username: "Uploader", bio: "" } }),
      };
    if (url === "/api/v1/reviews?memberId=4&limit=10")
      return { ok: true, json: async () => ({ data: [], nextCursor: null }) };
    if (url.startsWith("/api/v1/members/4/titles"))
      return {
        ok: true,
        json: async () => ({ data: title ? [title] : [], nextPage: null }),
      };
    if (url === "/api/v1/titles/19" && options?.method === "PATCH") {
      title = {
        ...title,
        name: JSON.parse(String(options.body)).name,
        version: 2,
      };
      return {
        ok: true,
        json: async () => ({ data: { id: "19", version: 2 } }),
      };
    }
    if (url === "/api/v1/titles/19" && options?.method === "DELETE") {
      title = null;
      return { ok: true, status: 204 };
    }
    throw Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal("fetch", send);
  render(<PublicProfile id="4" />);
  expect(
    await screen.findByRole("link", { name: "Unfinished Mov" }),
  ).toBeTruthy();
  expect(screen.getByText("No written reviews yet.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Edit title" }));
  fireEvent.change(screen.getByLabelText("Title name"), {
    target: { value: "Unfinished Movie" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(
    await screen.findByRole("link", { name: "Unfinished Movie" }),
  ).toBeTruthy();
  expect((await screen.findByRole("status")).textContent).toBe(
    "Title updated successfully.",
  );
  expect(screen.getByLabelText("Title name")).toBeTruthy();
  await waitFor(
    () => expect(screen.queryByLabelText("Title name")).toBeNull(),
    { timeout: 3000 },
  );
  expect(screen.queryByRole("status")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Delete title" }));
  expect(screen.getByRole("alertdialog").textContent).toContain(
    "Unfinished Movie",
  );
  fireEvent.click(screen.getByRole("button", { name: "Yes, delete title" }));
  expect(await screen.findByText("No titles added yet.")).toBeTruthy();
  const deletion = send.mock.calls.find(
    ([url, options]) =>
      url === "/api/v1/titles/19" && options?.method === "DELETE",
  );
  expect(JSON.parse(String(deletion?.[1]?.body))).toEqual({ version: 2 });
});

test("duplicate title edit flashes in the center and leaves the editor open", async () => {
  const title = {
    id: "19",
    name: "Snowpier",
    release_year: 2013,
    format: "movie",
    classifications: [],
    synopsis: "",
    poster_url: null,
    verification: "unverified",
    version: 1,
    can_edit: true,
    can_delete: true,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, options?: RequestInit) => {
      if (url === "/api/v1/session")
        return {
          ok: true,
          json: async () => ({
            data: {
              member: { id: "4", username: "Uploader" },
              csrfToken: "csrf",
            },
          }),
        };
      if (url === "/api/v1/members/4")
        return {
          ok: true,
          json: async () => ({ data: { username: "Uploader", bio: "" } }),
        };
      if (url === "/api/v1/reviews?memberId=4&limit=10")
        return { ok: true, json: async () => ({ data: [], nextCursor: null }) };
      if (url.startsWith("/api/v1/members/4/titles"))
        return {
          ok: true,
          json: async () => ({ data: [title], nextPage: null }),
        };
      if (url === "/api/v1/titles/19" && options?.method === "PATCH")
        return {
          ok: false,
          status: 409,
          json: async () => ({
            error: {
              message: "That title and year are already in FanReviewz.",
            },
          }),
        };
      throw Error(`Unexpected request ${url}`);
    }),
  );
  render(<PublicProfile id="4" />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit title" }));
  fireEvent.change(screen.getByLabelText("Title name"), {
    target: { value: "Snowpiercer" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  const flash = await screen.findByRole("alert");
  expect(flash.textContent).toBe(
    "That title and year are already in FanReviewz.",
  );
  expect(flash.parentElement?.className).toContain("editFlashLayer");
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull(), {
    timeout: 3000,
  });
  expect(screen.getByLabelText("Title name")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Edit title" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Delete title" })).toBeTruthy();
});

test("profile pages show six titles and ten reviews independently", async () => {
  const titles = Array.from({ length: 12 }, (_, i) => ({
    id: String(i + 1),
    name: `Added title ${i + 1}`,
    release_year: 2026,
    format: "movie",
    classifications: [],
    synopsis: "",
    poster_url: null,
    verification: "unverified",
    version: 1,
    can_edit: false,
    can_delete: false,
  }));
  const reviews = Array.from({ length: 21 }, (_, i) => ({
    id: String(i + 1),
    title_id: String(i + 1),
    title_name: `Reviewed title ${i + 1}`,
    author_id: "4",
    username: "Uploader",
    score: 80,
    body: `Opinion ${i + 1}`,
    spoiler: false,
    written_at: "2026-01-01",
  }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url === "/api/v1/session")
        return {
          ok: true,
          json: async () => ({
            data: {
              member: { id: "4", username: "Uploader" },
              csrfToken: "csrf",
            },
          }),
        };
      if (url === "/api/v1/members/4")
        return {
          ok: true,
          json: async () => ({ data: { username: "Uploader", bio: "" } }),
        };
      if (url.startsWith("/api/v1/members/4/titles")) {
        const page = Number(
          new URL(url, "http://local.test").searchParams.get("page") || 1,
        );
        return {
          ok: true,
          json: async () => ({
            data: titles.slice((page - 1) * 6, page * 6),
            nextPage: page * 6 < titles.length ? page + 1 : null,
          }),
        };
      }
      if (url.startsWith("/api/v1/reviews?memberId=4&limit=10")) {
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
  render(<PublicProfile id="4" />);
  expect(
    await screen.findByRole("link", { name: "Added title 1" }),
  ).toBeTruthy();
  expect(screen.getAllByRole("link", { name: /Added title \d+/ })).toHaveLength(
    6,
  );
  expect(screen.getByText("Opinion 1")).toBeTruthy();
  expect(screen.getAllByText(/Opinion \d+/)).toHaveLength(10);
  fireEvent.click(screen.getByRole("button", { name: "Next titles" }));
  expect(
    await screen.findByRole("link", { name: "Added title 7" }),
  ).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Added title 1" })).toBeNull();
  expect(screen.getByText("Opinion 1")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Next reviews" }));
  expect(await screen.findByText("Opinion 11")).toBeTruthy();
  expect(screen.queryByText("Opinion 1")).toBeNull();
  expect(screen.getByRole("link", { name: "Added title 7" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Previous reviews" }));
  expect(await screen.findByText("Opinion 1")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Previous titles" }));
  expect(
    await screen.findByRole("link", { name: "Added title 1" }),
  ).toBeTruthy();
});
