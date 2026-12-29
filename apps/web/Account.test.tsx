// @vitest-environment jsdom
import React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  window.history.replaceState({}, "", "/");
});

test("matching Google email shows a visible message for three seconds", async () => {
  window.history.replaceState({}, "", "/account?auth=link-google");
  vi.stubGlobal("fetch", vi.fn(async () => ({
    ok: true,
    json: async () => ({ data: { member: null, google: true, pending: false, csrfToken: "test" } }),
  })));
  vi.useFakeTimers();
  const { Account } = await import("./src/Account");
  render(<Account />);
  const text = "This email already has an account. Sign in with your password to link Google.";
  expect(screen.getByRole("alert").textContent).toContain(text);
  await act(async () => vi.advanceTimersByTime(2999));
  expect(screen.getByRole("alert").textContent).toContain(text);
  await act(async () => vi.advanceTimersByTime(1));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByRole("heading", { name: "Welcome back" })).toBeTruthy();
});

test("the direct Create account link opens registration for a guest", async () => {
  window.history.replaceState({}, "", "/account?mode=register");
  vi.stubGlobal("fetch", vi.fn(async () => ({
    ok: true,
    json: async () => ({ data: { member: null, google: false, pending: false, csrfToken: "test" } }),
  })));
  const { Account } = await import("./src/Account");
  render(<Account />);
  expect(await screen.findByRole("heading", { name: "Join FanReviewz" })).toBeTruthy();
  expect(await screen.findByRole("button", { name: "Send verification link" })).toBeTruthy();
});

test("the Create account link opens the profile for an existing session", async () => {
  window.history.replaceState({}, "", "/account?mode=register");
  vi.stubGlobal("fetch", vi.fn(async () => ({
    ok: true,
    json: async () => ({ data: {
      member: { id: "7", username: "Fan", email: "fan@example.com", bio: "", role: "member", avatar_url: null, local: true, google: false },
      google: false, pending: false, csrfToken: "test",
    } }),
  })));
  const { Account } = await import("./src/Account");
  render(<Account />);
  expect(await screen.findByRole("heading", { name: "Your profile" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Send verification link" })).toBeNull();
});
