import helmet from "helmet";
import type { Router } from "express";
import express from "express";
import { health } from "@fr/shared";
import { fileURLToPath } from "node:url";
export function createApp(
  probe: () => Promise<unknown>,
  accounts?: Router,
  catalogue?: Router,
  reviews?: Router,
  moderation?: Router,
  titleUpdates?: Router,
) {
  const app = express();
  if (process.env.NODE_ENV === "production") {
    if (process.env.TRUST_PROXY_HOPS !== "1")
      throw new Error("Set TRUST_PROXY_HOPS=1 only when exactly one trusted proxy fronts the app.");
    app.set("trust proxy", 1);
  }
  app.use(
    helmet({
      referrerPolicy: { policy: "same-origin" },
      contentSecurityPolicy: {
        directives: {
          formAction: ["'self'", "https://accounts.google.com"],
          imgSrc: [
            "'self'",
            "https://image.tmdb.org",
            "https://res.cloudinary.com",
          ],
        },
      },
    }),
  );
  app.disable("x-powered-by");
  app.get("/api/v1/health", async (_req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      await probe();
      res.json({ data: health.parse({ status: "ready" }) });
    } catch {
      res.status(503).json({ data: health.parse({ status: "unavailable" }) });
    }
  });
  if (accounts) app.use("/api/v1", accounts);
  if (titleUpdates) app.use("/api/v1", titleUpdates);
  if (catalogue) app.use("/api/v1", catalogue);
  if (reviews) app.use("/api/v1", reviews);
  if (moderation) app.use("/api/v1", moderation);
  app.use("/api", (_req, res) => {
    res
      .status(404)
      .json({ error: { code: "NOT_FOUND", message: "Unknown API endpoint" } });
  });
  const web = fileURLToPath(new URL("../../web/dist/", import.meta.url));
  app.use(express.static(web));
  app.get("/{*path}", (_req, res) => {
    res.sendFile("index.html", { root: web });
  });
  return app;
}
