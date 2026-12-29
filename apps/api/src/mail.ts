import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
function smtpOptions(value: string) {
 const url = new URL(value);
 if (!["smtp:", "smtps:"].includes(url.protocol)) throw Error("Invalid SMTP protocol");
 return { host: url.hostname, port: Number(url.port || (url.protocol === "smtps:" ? 465 : 587)), secure: url.protocol === "smtps:", requireTLS: true, tls: { rejectUnauthorized: true, minVersion: "TLSv1.2" as const }, auth: { user: decodeURIComponent(url.username), pass: decodeURIComponent(url.password) } };
}
function brevoSender(value: string) {
  const match = /^([^<>]*)<([^<>]+)>$/.exec(value.trim());
  const name = (match?.[1] ?? "FanReviewz").trim().replace(/^"|"$/g, "");
  const address = (match?.[2] ?? value).trim();
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(address))
    throw Error("Invalid MAIL_FROM address");
  return { name: name || "FanReviewz", email: address };
}
export async function deliver(
  origin: string,
  email: string,
  token: string,
  purpose: string,
) {
  const subject =
    purpose === "register"
      ? "Finish joining FanReviewz"
      : "Reset your FanReviewz password";
  const text = subject + "\n" + origin + "/#" + purpose + "=" + token;
  if (process.env.BREVO_API_KEY && process.env.MAIL_FROM) {
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": process.env.BREVO_API_KEY,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        sender: brevoSender(process.env.MAIL_FROM),
        to: [{ email }],
        subject,
        textContent: text,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw Error(`Brevo mail delivery failed (HTTP ${response.status})`);
  } else if (process.env.SMTP_URL && process.env.MAIL_FROM) {
    await nodemailer
      .createTransport(smtpOptions(process.env.SMTP_URL))
      .sendMail({ from: process.env.MAIL_FROM, to: email, subject, text });
  } else if (
    process.env.NODE_ENV !== "production" &&
    ["localhost", "127.0.0.1"].includes(new URL(origin).hostname)
  ) {
    const dir = process.env.TEST_MAIL_DIR || ".local/mail";
    await mkdir(dir, { recursive: true });
    await writeFile(
      dir + "/" + Date.now() + "-" + randomUUID() + ".txt",
      email + "\n" + text,
      { mode: 0o600 },
    );
  } else throw Error("Mail provider unavailable");
}
