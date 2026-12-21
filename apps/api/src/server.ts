import { accounts } from "./accounts.js";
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
const server = createApp(
  () => pool.query("SELECT 1"),
  accounts(pool, config.data.PORT),
).listen(config.data.PORT, process.env.HOST ?? "127.0.0.1", () =>
  console.log("FanReviewz listening on port", config.data.PORT),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => server.close(() => void pool.end()));
server.on("listening", () => process.send?.("ready"));
process.once("disconnect", () => server.close(() => void pool.end()));
