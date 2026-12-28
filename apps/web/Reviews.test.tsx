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
import { PublicProfile, PublicReview, ReviewSection } from "./src/Reviews";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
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
  let releaseReveal!: (value: { ok: boolean; json: () => Promise<object> }) => void;
  const revealResponse = new Promise<{ ok: boolean; json: () => Promise<object> }>((resolve) => {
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
  vi.stubGlobal(
    "fetch",
    fetchMock,
  );
  render(<PublicReview id="9" />);
  const button = await screen.findByRole("button", { name: "Reveal review" }, { timeout: 10000 });
  expect(screen.queryByText("The ending is surprising.")).toBeNull();
  expect(fetchMock).not.toHaveBeenCalledWith("/api/v1/reviews/9/reveal", expect.anything());
  fireEvent.click(button);
  expect(fetchMock).toHaveBeenCalledWith("/api/v1/reviews/9/reveal", { cache: "no-store" });
  expect(screen.queryByText("The ending is surprising.")).toBeNull();
  releaseReveal({ ok: true, json: async () => ({ data: { body: "The ending is surprising." } }) });
  expect(await screen.findByText("The ending is surprising.", {}, { timeout: 5000 })).toBeTruthy();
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
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url === "/api/v1/session") return { ok: true, json: async () => ({ data: { member: { id: "4", username: "Test Admin" }, csrfToken: "token" } }) };
    if (url === "/api/v1/members/4") return { ok: true, json: async () => ({ data: { username: "Test Admin", bio: "Movie fan" } }) };
    return { ok: true, json: async () => ({ data: [], nextCursor: null }) };
  }));
  render(<PublicProfile id="4" />);
  expect(await screen.findByText("This is your public profile.", { exact: false })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Change profile photo" }).getAttribute("href")).toBe("/account#photo");
  expect(screen.getByRole("link", { name: "Edit your name and bio" }).getAttribute("href")).toBe("/account#profile-details");
  expect(screen.queryByRole("button", { name: "Report profile" })).toBeNull();
});
