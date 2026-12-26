import { accounts } from "./accounts.js";
import { catalogue } from "./catalogue.js";
import { reviews } from "./reviews.js";
import { moderation } from "./moderation.js";
import { Pool } from "pg";
import { z } from "zod";
import { createApp } from "./app.js";
const config = z
  .object({
    DATABASE_URL: z
      .string()
      .url()
      .regex(/^postgres(ql)?:/),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  })
  .safeParse(process.env);
if (!config.success) {
  console.error(
    "Invalid configuration. Set DATABASE_URL to a PostgreSQL URL and PORT to a valid port.",
  );
  process.exit(1);
}
const pool = new Pool({
  connectionString: config.data.DATABASE_URL,
  connectionTimeoutMillis: 3000,
  query_timeout: 4000,
});
pool.on("error", () => console.error("Database connection interrupted"));
const rateLimitCleanup = setInterval(() => {
  void pool.query("DELETE FROM fanreviewz.rate_limits WHERE reset_at < now() - interval '1 day'").catch(() => console.error("Rate limit cleanup failed"));
}, 3600000);
rateLimitCleanup.unref();
const server = createApp(
  () => pool.query("SELECT 1"),
  accounts(pool, config.data.PORT),
  catalogue(pool),
  reviews(pool),
  moderation(pool),
).listen(config.data.PORT, process.env.HOST ?? "127.0.0.1");
server.on("listening", () =>
  console.log("FanReviewz listening on port", config.data.PORT),
);
server.on("error", (error: NodeJS.ErrnoException) => {
  console.error(
    error.code === "EADDRINUSE"
      ? `Port ${config.data.PORT} is already in use. Stop the existing FanReviewz server before starting another.`
      : `Server failed to start: ${error.code ?? "unknown error"}`,
  );
  process.exitCode = 1;
  void pool.end();
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => server.close(() => void pool.end()));
server.on("listening", () => process.send?.("ready"));
process.once("disconnect", () => server.close(() => void pool.end()));
