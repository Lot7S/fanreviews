// @vitest-environment jsdom
import React from "react";
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { BackLink, canReturnToPreviousPage } from "./src/BackLink";

const originalReferrer = Object.getOwnPropertyDescriptor(document, "referrer");

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  if (originalReferrer)
    Object.defineProperty(document, "referrer", originalReferrer);
});

test("back navigation uses in-site history and has a Discover fallback", () => {
  expect(
    canReturnToPreviousPage(
      "https://fanreviewz.test/members/4",
      "https://fanreviewz.test/titles/8",
      2,
    ),
  ).toBe(true);
  expect(
    canReturnToPreviousPage(
      "https://elsewhere.test/",
      "https://fanreviewz.test/titles/8",
      2,
    ),
  ).toBe(false);
  expect(
    canReturnToPreviousPage("", "https://fanreviewz.test/titles/8", 2),
  ).toBe(false);
  expect(
    canReturnToPreviousPage(
      "https://fanreviewz.test/members/4",
      "https://fanreviewz.test/titles/8",
      1,
    ),
  ).toBe(false);
  Object.defineProperty(document, "referrer", {
    configurable: true,
    value: `${window.location.origin}/members/4`,
  });
  window.history.pushState({}, "", "/titles/8");
  const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
  render(<BackLink />);
  const control = screen.getByRole("link", { name: "← Back" });
  expect(control.getAttribute("href")).toBe("/");
  fireEvent.click(control);
  expect(back).toHaveBeenCalledOnce();
});
