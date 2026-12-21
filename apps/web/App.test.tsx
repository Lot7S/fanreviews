// @vitest-environment jsdom
import React from "react";
import { test, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { App } from "./src/App";
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
test("retries after disconnection", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockRejectedValueOnce(Error())
      .mockResolvedValue({
        ok: true,
        json: async () => ({ data: { status: "ready" } }),
      }),
  );
  render(<App />);
  await screen.findByText("API unavailable");
  fireEvent.click(screen.getByRole("button"));
  expect(await screen.findByText("API and PostgreSQL connected")).toBeTruthy();
});
