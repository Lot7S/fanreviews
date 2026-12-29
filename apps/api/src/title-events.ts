import { Router, type Response } from "express";
import { Client } from "pg";

const channel = "fanreviewz_title_updates";

export function titleEvents(connectionString: string) {
  const router = Router();
  const subscribers = new Set<Response>();
  let listener: Client | null = null;
  let opening: Promise<void> | null = null;
  let closing = false;

  function disconnect(client: Client) {
    if (listener !== client) return;
    listener = null;
    for (const response of subscribers) response.end();
    subscribers.clear();
    void client.end().catch(() => {});
  }

  async function ensureListener() {
    if (closing) throw new Error("Server is shutting down");
    if (new URL(connectionString).hostname.includes("-pooler"))
      throw new Error("Live updates need a direct PostgreSQL connection");
    if (listener) return;
    if (opening) return opening;
    opening = (async () => {
      const client = new Client({ connectionString, connectionTimeoutMillis: 3000 });
      try {
        await client.connect();
        client.on("notification", (message) => {
          if (message.channel !== channel) return;
          for (const response of subscribers)
            if (!response.destroyed) response.write("event: title\ndata: {}\n\n");
        });
        client.on("error", () => disconnect(client));
        client.on("end", () => disconnect(client));
        await client.query(`LISTEN ${channel}`);
        listener = client;
      } catch (error) {
        await client.end().catch(() => {});
        throw error;
      }
    })();
    try {
      await opening;
    } finally {
      opening = null;
    }
  }

  router.get("/titles/events", async (req, res) => {
    try {
      await ensureListener();
    } catch {
      return res.status(503).json({ error: { message: "Live updates unavailable." } });
    }
    res.set({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders();
    subscribers.add(res);
    res.write(": connected\n\n");
    const heartbeat = setInterval(() => res.write(": keepalive\n\n"), 25000);
    req.on("close", () => {
      clearInterval(heartbeat);
      subscribers.delete(res);
    });
  });

  return {
    router,
    async close() {
      closing = true;
      await opening?.catch(() => {});
      for (const response of subscribers) response.end();
      subscribers.clear();
      if (listener) {
        const client = listener;
        listener = null;
        await client.end().catch(() => {});
      }
    },
  };
}
