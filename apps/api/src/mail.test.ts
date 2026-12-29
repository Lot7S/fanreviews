import { afterEach, expect, test, vi } from "vitest";
import { deliver } from "./mail.js";

const originalKey = process.env.BREVO_API_KEY;
const originalSender = process.env.MAIL_FROM;

afterEach(() => {
  if (originalKey === undefined) delete process.env.BREVO_API_KEY;
  else process.env.BREVO_API_KEY = originalKey;
  if (originalSender === undefined) delete process.env.MAIL_FROM;
  else process.env.MAIL_FROM = originalSender;
  vi.unstubAllGlobals();
});

test("verification mail uses Brevo HTTPS with the verified sender", async () => {
  process.env.BREVO_API_KEY = "test-api-key";
  process.env.MAIL_FROM = "FanReviewz <sender@example.com>";
  const send = vi.fn(async (url: string, options?: RequestInit) => {
    void url;
    void options;
    return { ok: true, status: 201 };
  });
  vi.stubGlobal("fetch", send);

  await deliver("https://fanreviewz.onrender.com", "member@example.com", "one-use-token", "register");

  expect(send).toHaveBeenCalledOnce();
  const call = send.mock.calls[0];
  if (!call) throw Error("Expected a Brevo request");
  expect(call[0]).toBe("https://api.brevo.com/v3/smtp/email");
  const options = call[1] as RequestInit;
  expect(options.headers).toMatchObject({ "api-key": "test-api-key" });
  expect(JSON.parse(String(options.body))).toMatchObject({
    sender: { name: "FanReviewz", email: "sender@example.com" },
    to: [{ email: "member@example.com" }],
    subject: "Finish joining FanReviewz",
    textContent: "Finish joining FanReviewz\nhttps://fanreviewz.onrender.com/#register=one-use-token",
  });
});

test("Brevo rejection fails delivery without exposing the response body", async () => {
  process.env.BREVO_API_KEY = "test-api-key";
  process.env.MAIL_FROM = "sender@example.com";
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 401 })));
  await expect(deliver("https://fanreviewz.onrender.com", "member@example.com", "private-token", "reset"))
    .rejects.toThrow("Brevo mail delivery failed (HTTP 401)");
});
