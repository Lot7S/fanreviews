import { useEffect, useState } from "react";
import { health } from "@fr/shared";
import styles from "./App.module.css";
export function App() {
  const [message, setMessage] = useState("Checking connection…");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/v1/health", { signal: controller.signal })
      .then(async (r) => {
        const data = health.parse((await r.json()).data);
        if (!controller.signal.aborted)
          setMessage(
            r.ok && data.status === "ready"
              ? "API and PostgreSQL connected"
              : "Database unavailable",
          );
      })
      .catch(() => {
        if (!controller.signal.aborted) setMessage("API unavailable");
      });
    return () => controller.abort();
  }, [attempt]);
  return (
    <main className={styles.shell}>
      <section>
        <small>DEVELOPMENT / 01</small>
        <h1>
          Fan<span>Reviewz</span>
        </h1>
        <p role="status">{message}</p>
        <button
          onClick={() => {
            setMessage("Checking connection…");
            retry((n) => n + 1);
          }}
        >
          Check again
        </button>
      </section>
    </main>
  );
}
