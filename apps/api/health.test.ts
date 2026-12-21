import { test, expect } from "vitest";
import request from "supertest";
import { createApp } from "./src/app.js";
test("reports a working database", async () => {
  await request(createApp(async () => 1))
    .get("/api/v1/health")
    .expect(200, { data: { status: "ready" } });
});
test("hides database error details", async () => {
  const r = await request(
    createApp(async () => {
      throw Error("private");
    }),
  )
    .get("/api/v1/health")
    .expect(503);
  expect(r.body).toEqual({ data: { status: "unavailable" } });
});
test("unknown API routes return JSON", async () => {
  await request(createApp(async () => 1))
    .get("/api/bad")
    .expect(404)
    .expect("Content-Type", /json/);
});
