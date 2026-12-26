import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
let server: ChildProcess;
test.beforeAll(async () => {
  server = fork("apps/api/dist/server.js", [], {
    execArgv: ["--env-file=.env"],
    env: {
      ...process.env,
      TEST_MAIL_DIR: ".local/testmail",
      SMTP_URL: "",
      GOOGLE_CLIENT_ID: "",
      PORT: "3107",
      HOST: "127.0.0.1",
    },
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
    await page.goto("/system");
    await expect(page.getByRole("status")).toHaveText(
      "API and PostgreSQL connected",
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  });
import { readdir, readFile, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
test("member lifecycle with local verification and recovery", async ({
  page,
  request,
}) => {
  test.setTimeout(90000);
  const name = "test_" + randomUUID().slice(0, 8);
  const email = name + "@example.com",
    pw = "Example passphrase 123!",
    fresh = "Different test password 42!";
  const origin = "http://127.0.0.1:3107";
  async function mail(kind: string) {
    let url = "";
    await expect
      .poll(async () => {
        for (const file of await readdir(".local/testmail").catch(() => [])) {
          const path = ".local/testmail/" + file;
          const content = await readFile(path, "utf8");
          if (
            content.startsWith(email + "\n") &&
            content.includes("#" + kind + "=")
          ) {
            url = content.trim().split("\n").at(-1)!;
            await unlink(path);
            return true;
          }
        }
        return false;
      })
      .toBe(true);
    expect(url.startsWith(origin + "/")).toBeTruthy();
    return url;
  }
  const click = async (name: string) =>
    page.getByRole("button", { name, exact: true }).click({ timeout: 6000 });
  const fill = async (label: string, v: string) =>
    page.getByLabel(label, { exact: true }).fill(v, { timeout: 6000 });
  const login = async (p: string) => {
    await fill("Email", email);
    await fill("Password", p);
    await click("Sign in");
    await page.waitForURL(/\/members\/\d+$/);
    await page.goto("/account");
    await expect(page.getByText(email)).toBeVisible();
  };
  await page.goto("/account");
  await click("Create account");
  await fill("Email", email);
  await click("Send verification link");
  await expect(page.getByRole("alert")).toContainText("Check your email");
  await page.goto("about:blank");
  await page.goto(await mail("register"));
  await expect(page.getByRole("heading", { name: "Create your profile" })).toBeVisible();
  await page.getByLabel(/Username/).fill(name);
  await fill("New password", pw);
  await fill("Confirm new password", pw + "wrong");
  await click("Create account");
  await expect(page.getByRole("alert")).toContainText("Passwords do not match");
  await fill("Confirm new password", pw);
  await click("Create account");
  await expect(page.getByRole("alert")).toContainText("Profile created");
  await login(pw);
  await fill("Bio", "I watch documentaries.");
  await click("Save profile");
  await page.waitForURL(/\/members\/\d+$/);
  await page.goto("/account");
  await expect(page.getByLabel("Bio")).toHaveValue("I watch documentaries.");
  const session = (await (await request.get("/api/v1/session")).json()).data;
  const headers = { Origin: origin, "X-CSRF-Token": session.csrfToken };
  expect(
    (
      await request.patch("/api/v1/me", {
        headers,
        data: { username: name, bio: "No" },
      })
    ).status(),
  ).toBe(401);
  expect(
    (
      await request.post("/api/v1/auth/login", {
        data: { email, password: pw },
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await request.post("/api/v1/auth/login", {
        headers,
        data: { email, password: pw },
      })
    ).status(),
  ).toBe(204);
  await click("Sign out");
  await click("Forgot password?");
  await fill("Email", email);
  await click("Send reset link");
  await expect(page.getByRole("alert")).toContainText("If eligible");
  await page.goto("about:blank");
  const reset = await mail("reset");
  await page.goto(reset);
  await fill("New password", fresh);
  await fill("Confirm new password", fresh);
  await click("Reset password");
  await expect(page.getByRole("alert")).toContainText("Password reset");
  expect((await request.get("/api/v1/me")).status()).toBe(401);
  const csrf = (await (await request.get("/api/v1/session")).json()).data
    .csrfToken;
  expect(
    (
      await request.post("/api/v1/auth/reset-password", {
        headers: { Origin: origin, "X-CSRF-Token": csrf },
        data: { token: reset.split("=")[1], password: pw },
      })
    ).status(),
  ).toBe(422);
  await login(fresh);
  await click("Confirm identity");
  await fill("Password", fresh);
  await click("Confirm your identity");
  await expect(page.getByRole("alert")).toContainText("Identity confirmed");
  await click("Change password");
  await fill("Current password", fresh);
  await fill("New password", pw);
  await fill("Confirm new password", pw);
  await click("Change password");
  await expect(page.getByRole("alert")).toContainText("Password changed");
  await login(pw);
  await click("Delete account");
  await click("Permanently delete account");
  await expect(page.getByRole("alert")).toContainText("Account deleted");
});

for (const width of [320, 768, 1440])
  test("account layout " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await expect(
      page.getByRole("button", { name: "Sign in", exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  });
