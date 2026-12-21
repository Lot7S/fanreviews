import helmet from "helmet";
import type { Router } from "express";
import express from "express";
import { health } from "@fr/shared";
import { fileURLToPath } from "node:url";
export function createApp(probe: () => Promise<unknown>, accounts?: Router) {
  const app = express();
  app.use(helmet());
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
