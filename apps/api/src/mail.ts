import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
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
  if (process.env.SMTP_URL && process.env.MAIL_FROM) {
    await nodemailer
      .createTransport(process.env.SMTP_URL)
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
