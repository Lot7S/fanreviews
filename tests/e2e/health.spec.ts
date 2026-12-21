import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
let server: ChildProcess;
test.beforeAll(async () => {
  server = fork("apps/api/dist/server.js", [], {
    execArgv: ["--env-file=.env"],
    env: { ...process.env, PORT: "3107", HOST: "127.0.0.1" },
  });
  await once(server, "message", { signal: AbortSignal.timeout(12000) });
});
test.afterAll(async () => {
  if (server?.exitCode === null && server.connected) {
    const stopped = once(server, "exit", { signal: AbortSignal.timeout(8000) });
    server.disconnect();
    await stopped;
  }
});
import { test, expect } from "@playwright/test";
for (const width of [320, 768, 1440])
  test("connection at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 760 });
    await page.goto("/");
    await expect(page.getByRole("status")).toHaveText(
      "API and PostgreSQL connected",
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  });
