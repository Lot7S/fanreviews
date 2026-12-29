// Run after building: node --env-file=.env tests/catalogue-integration.mjs
// Creates and drops a uniquely named, isolated PostgreSQL database.
import assert from "node:assert/strict";
import process from "node:process";
import console from "node:console";
import { Buffer } from "node:buffer";
import { URL } from "node:url";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { setTimeout, clearTimeout } from "node:timers";
import express from "express";
import pg from "pg";
import request from "supertest";
import bcrypt from "bcrypt";
import { catalogue } from "../apps/api/dist/catalogue.js";
import { reviews } from "../apps/api/dist/reviews.js";
import { accounts } from "../apps/api/dist/accounts.js";
import { moderation } from "../apps/api/dist/moderation.js";
import { sharedRateStore } from "../apps/api/dist/rate-store.js";
import { createApp } from "../apps/api/dist/app.js";
import { titleEvents } from "../apps/api/dist/title-events.js";

if (!process.env.DATABASE_URL) throw Error("DATABASE_URL is required");
const name = `fanreviewz_test_${randomBytes(6).toString("hex")}`;
const admin = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const url = new URL(process.env.DATABASE_URL);
url.pathname = `/${name}`;
let pool;
let liveTitles;
let created = false;
const originalFetch = globalThis.fetch;
const realToken = process.env.TMDB_READ_TOKEN;
try {
  await admin.query(`CREATE DATABASE "${name}"`);
  created = true;
  const migration = spawnSync(
    process.execPath,
    [
      "node_modules/node-pg-migrate/bin/node-pg-migrate.js",
      "-m",
      "apps/api/migrations",
      "up",
    ],
    {
      env: { ...process.env, DATABASE_URL: url.toString() },
      encoding: "utf8",
    },
  );
  if (migration.status !== 0)
    throw Error("Could not migrate isolated test database");
  pool = new pg.Pool({ connectionString: url.toString() });
  const limiterA = sharedRateStore(pool, "shared-test", 60000);
  const limiterB = sharedRateStore(pool, "shared-test", 60000);
  const increments = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      (i % 2 ? limiterA : limiterB).increment("same-client"),
    ),
  );
  assert.deepEqual(
    increments.map((v) => v.totalHits).sort((a, b) => a - b),
    Array.from({ length: 20 }, (_, i) => i + 1),
  );
  console.log(
    "Shared rate limit counters passed concurrent cross-instance check.",
  );
  const member = await pool.query(
    "INSERT INTO fanreviewz.members(email,username) VALUES('test@example.invalid','catalogue_test') RETURNING id",
  );
  const id = member.rows[0].id;
  const secondMember = await pool.query(
    "INSERT INTO fanreviewz.members(email,username) VALUES('second@example.invalid','catalogue_second') RETURNING id",
  );
  const adminMember = await pool.query(
    "INSERT INTO fanreviewz.members(email,username,role) VALUES('admin@example.invalid','catalogue_admin','admin') RETURNING id",
  );
  const adminId = adminMember.rows[0].id;
  let actor = id;
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.session = { uid: actor, version: 1, proof: Date.now() };
    res.locals.member = {
      id: actor,
      role: actor === adminId ? "admin" : "member",
    };
    next();
  });
  liveTitles = titleEvents(url.toString());
  app.use("/api/v1", liveTitles.router);
  app.use("/api/v1", catalogue(pool));
  app.use("/api/v1", reviews(pool));
  app.use("/api/v1", moderation(pool));
  const submit = {
    name: "Test Documentary Series",
    releaseYear: 2020,
    format: "series",
    classifications: ["documentary", "anime"],
    synopsis: "Test",
  };
  const added = await request(app)
    .post("/api/v1/titles")
    .send(submit)
    .expect(201);
  const titleId = added.body.data.id;
  const reviewPath = `/api/v1/titles/${titleId}/my-review`;
  for (const score of [-1, 101, 1.5])
    await request(app)
      .put(reviewPath)
      .set("If-None-Match", "*")
      .send({ score, body: null, spoiler: false })
      .expect(422);
  await request(app)
    .put(reviewPath)
    .set("If-None-Match", "*")
    .send({ score: 0, body: "x".repeat(1001), spoiler: false })
    .expect(422);
  await request(app)
    .put(reviewPath)
    .set("If-None-Match", "*")
    .send({ score: 0, body: "   ", spoiler: false })
    .expect(201);
  let detailStats = await request(app)
    .get(`/api/v1/titles/${titleId}`)
    .expect(200);
  assert.equal(detailStats.body.data.average_score, 0);
  assert.equal(detailStats.body.data.rating_count, 1);
  assert.equal(detailStats.body.data.written_count, 0);
  assert.equal(
    (await request(app).get(`/api/v1/reviews?titleId=${titleId}`).expect(200))
      .body.data.length,
    0,
  );
  const updates = await Promise.all(
    [1, 2].map(() =>
      request(app)
        .put(reviewPath)
        .set("If-Match", '"v1"')
        .send({ score: 100, body: "Secret spoiler text", spoiler: true }),
    ),
  );
  assert.deepEqual(updates.map((r) => r.status).sort(), [200, 412]);
  let publicList = await request(app)
    .get(`/api/v1/reviews?titleId=${titleId}`)
    .expect(200);
  assert.equal(publicList.body.data.length, 1);
  assert.equal(publicList.body.data[0].body, null);
  assert.ok(!JSON.stringify(publicList.body).includes("Secret spoiler text"));
  const reviewId = publicList.body.data[0].id;
  const publicReview = await request(app)
    .get(`/api/v1/reviews/${reviewId}`)
    .expect(200);
  assert.equal(publicReview.body.data.body, null);
  const revealed = await request(app)
    .get(`/api/v1/reviews/${reviewId}/reveal`)
    .expect(200);
  assert.equal(revealed.body.data.body, "Secret spoiler text");
  assert.match(revealed.headers["cache-control"], /no-store/);
  actor = secondMember.rows[0].id;
  await request(app)
    .put(reviewPath)
    .set("If-None-Match", "*")
    .send({ score: 0, body: "x".repeat(1000), spoiler: false })
    .expect(201);
  detailStats = await request(app).get(`/api/v1/titles/${titleId}`).expect(200);
  assert.equal(detailStats.body.data.average_score, 50);
  assert.equal(detailStats.body.data.rating_count, 2);
  assert.equal(detailStats.body.data.written_count, 2);
  await request(app).delete(reviewPath).set("If-Match", '"v2"').expect(412);
  await request(app).delete(reviewPath).set("If-Match", '"v1"').expect(204);
  detailStats = await request(app).get(`/api/v1/titles/${titleId}`).expect(200);
  assert.equal(detailStats.body.data.average_score, 100);
  assert.equal(detailStats.body.data.rating_count, 1);
  const viewingKey = "7a7ed38a-6613-4a1a-8d89-2cc6d6fda803";
  await request(app)
    .post("/api/v1/viewings")
    .set("Idempotency-Key", viewingKey)
    .send({ titleId, watchedOn: "2020-07-14" })
    .expect(201);
  await request(app)
    .post("/api/v1/viewings")
    .set("Idempotency-Key", viewingKey)
    .send({ titleId, watchedOn: "2020-07-14" })
    .expect(200);
  await request(app)
    .post("/api/v1/viewings")
    .set("Idempotency-Key", viewingKey)
    .send({ titleId, watchedOn: "2021-07-14" })
    .expect(409);
  const recorded = await pool.query(
    "SELECT watched_on::text FROM fanreviewz.viewings WHERE member_id=$1",
    [actor],
  );
  assert.equal(recorded.rows[0].watched_on, "2020-07-14");
  const ownViewings = await request(app)
    .get(`/api/v1/titles/${titleId}/my-viewings`)
    .expect(200);
  assert.equal(ownViewings.body.data.length, 1);
  assert.equal(ownViewings.body.data[0].watched_on, "2020-07-14");
  actor = id;
  assert.equal(
    (
      await request(app)
        .get(`/api/v1/titles/${titleId}/my-viewings`)
        .expect(200)
    ).body.data.length,
    0,
  );
  actor = secondMember.rows[0].id;
  await pool.query("DELETE FROM fanreviewz.members WHERE id=$1", [id]);
  detailStats = await request(app).get(`/api/v1/titles/${titleId}`).expect(200);
  assert.equal(detailStats.body.data.average_score, null);
  assert.equal(detailStats.body.data.rating_count, 0);
  actor = secondMember.rows[0].id;
  await pool.query("UPDATE fanreviewz.titles SET submitted_by=$1 WHERE id=$2", [
    actor,
    titleId,
  ]);
  console.log(
    "Review checks passed: score boundaries, conflicts, averages, spoiler privacy, viewing dates and account deletion.",
  );
  for (const category of ["series", "documentary", "anime"]) {
    const response = await request(app)
      .get(`/api/v1/titles?category=${category}`)
      .expect(200);
    assert.equal(response.body.data.length, 1);
    assert.equal(response.body.data[0].verification, "unverified");
  }
  await request(app).post("/api/v1/titles").send(submit).expect(409);
  await request(app)
    .post("/api/v1/titles")
    .send({ ...submit, name: "Test: Documentary   Series" })
    .expect(409);
  await request(app)
    .post("/api/v1/titles")
    .send({ ...submit, confirmDistinct: true })
    .expect(409);
  const nearMatch = await request(app)
    .post("/api/v1/titles")
    .send({ ...submit, name: "Test Documentary Serie" })
    .expect(201);
  await request(app).get("/api/v1/admin/similar-titles").expect(403);
  actor = adminId;
  const suggestions = await request(app)
    .get("/api/v1/admin/similar-titles")
    .expect(200);
  const suggested = suggestions.body.data.find(
    (pair) =>
      [pair.first_id, pair.second_id].includes(String(titleId)) &&
      [pair.first_id, pair.second_id].includes(String(nearMatch.body.data.id)),
  );
  assert.ok(suggested, "Near-matching titles should reach moderation");
  await request(app)
    .post("/api/v1/admin/similar-titles/dismiss")
    .send({ firstId: suggested.first_id, secondId: suggested.second_id })
    .expect(204);
  const afterDismissal = await request(app)
    .get("/api/v1/admin/similar-titles")
    .expect(200);
  assert.ok(
    !afterDismissal.body.data.some(
      (pair) =>
        pair.first_id === suggested.first_id &&
        pair.second_id === suggested.second_id,
    ),
  );
  actor = secondMember.rows[0].id;
  await request(app)
    .post("/api/v1/titles")
    .send({ ...submit, releaseYear: 2022 })
    .expect(201);
  const simultaneous = await Promise.all(
    Array.from({ length: 4 }, () =>
      request(app)
        .post("/api/v1/titles")
        .send({ ...submit, name: "Simultaneous Manual Test" }),
    ),
  );
  assert.deepEqual(
    simultaneous.map((r) => r.status).sort(),
    [201, 409, 409, 409],
  );
  await request(app).get(`/api/v1/titles/${added.body.data.id}`).expect(200);
  await request(app)
    .post(`/api/v1/titles/${added.body.data.id}/poster`)
    .attach("poster", Buffer.from("not an image"), "invalid.jpg")
    .expect(422);
  await request(app)
    .post(`/api/v1/titles/${added.body.data.id}/poster`)
    .attach("poster", Buffer.alloc(5 * 1024 * 1024 + 1), "large.jpg")
    .expect(400);
  process.env.TMDB_READ_TOKEN = "test-token";
  globalThis.fetch = async () =>
    new globalThis.Response(
      JSON.stringify({
        name: "Test Imported Series",
        first_air_date: "2019-01-01",
        genres: [{ id: 99 }],
        status: "Ended",
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  actor = adminId;
  const results = await Promise.all(
    Array.from({ length: 4 }, () =>
      request(app)
        .post("/api/v1/titles/import")
        .send({ id: 12345, mediaType: "tv" }),
    ),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 200, 200, 201]);
  assert.equal(new Set(results.map((r) => r.body.data.id)).size, 1);
  const count = await pool.query(
    "SELECT count(*)::integer AS count FROM fanreviewz.external_titles WHERE external_id='12345'",
  );
  assert.equal(count.rows[0].count, 1);
  await request(app)
    .post("/api/v1/titles/import")
    .send({ id: 67890, mediaType: "tv", confirmDistinct: true })
    .expect(409);
  globalThis.fetch = async () => {
    throw Error("provider offline");
  };
  await request(app).get("/api/v1/catalogue/tmdb?q=test").expect(503);
  await request(app).get("/api/v1/titles?q=Test").expect(200);
  await request(app)
    .post("/api/v1/titles")
    .send({ ...submit, name: "Manual While Offline" })
    .expect(201);
  const ranked = await pool.query(
    "INSERT INTO fanreviewz.titles(name,format,verification,release_year,genres) VALUES('Rank one','movie','verified',2020,ARRAY['Drama']),('Rank nine','movie','verified',2020,ARRAY['Drama']),('Rank ten','movie','verified',2020,ARRAY['Drama']),('Rank established','movie','verified',2020,ARRAY['Drama']),('Rank pending','movie','unverified',2020,ARRAY['Drama']) RETURNING id,name",
  );
  const rankingIds = Object.fromEntries(
    ranked.rows.map((row) => [row.name, row.id]),
  );
  await pool.query(
    "INSERT INTO fanreviewz.members(email,username) SELECT 'rank'||n||'@example.invalid','rank_'||n FROM generate_series(1,2000) n",
  );
  await pool.query(
    "INSERT INTO fanreviewz.reviews(member_id,title_id,score,body,written_at) SELECT m.id,t.id,CASE WHEN t.name='Rank established' THEN 95 ELSE 100 END,CASE WHEN t.name='Rank ten' THEN 'Written opinion' ELSE NULL END,CASE WHEN t.name='Rank ten' THEN now() ELSE NULL END FROM fanreviewz.members m CROSS JOIN fanreviewz.titles t WHERE m.username LIKE 'rank_%' AND t.name LIKE 'Rank %' AND substring(m.username from 6)::int <= CASE t.name WHEN 'Rank one' THEN 1 WHEN 'Rank nine' THEN 9 WHEN 'Rank ten' THEN 10 ELSE 2000 END",
  );
  const baseline = await pool.query(
    "INSERT INTO fanreviewz.titles(name,format,verification) VALUES('Baseline population','movie','verified') RETURNING id",
  );
  await pool.query(
    "INSERT INTO fanreviewz.reviews(member_id,title_id,score) SELECT id,$1,50 FROM fanreviewz.members WHERE username LIKE 'rank_%'",
    [baseline.rows[0].id],
  );
  const leaderboard = await request(app)
    .get("/api/v1/titles?sort=highest")
    .expect(200);
  const ranks = leaderboard.body.data.map((t) => t.name);
  assert.ok(ranks.indexOf("Rank established") < ranks.indexOf("Rank ten"));
  assert.ok(
    !ranks.includes("Rank one") &&
      !ranks.includes("Rank nine") &&
      !ranks.includes("Rank pending"),
  );
  const filteredRanks = await request(app)
    .get("/api/v1/titles?sort=highest&year=2020&genre=Drama&minScore=96")
    .expect(200);
  assert.deepEqual(
    filteredRanks.body.data.map((t) => t.name),
    ["Rank ten"],
  );
  await pool.query(
    "UPDATE fanreviewz.reviews SET state='removed' WHERE title_id=$1 AND member_id=(SELECT id FROM fanreviewz.members WHERE username='rank_1')",
    [rankingIds["Rank ten"]],
  );
  const afterRemoval = await request(app)
    .get("/api/v1/titles?sort=highest")
    .expect(200);
  assert.ok(!afterRemoval.body.data.some((t) => t.name === "Rank ten"));
  const mostReviewed = await request(app)
    .get("/api/v1/titles?sort=mostReviewed")
    .expect(200);
  assert.equal(mostReviewed.body.data[0].written_count, 9);
  console.log(
    "M6 ranking checks passed: eligibility, weighted ordering, filters and moderation removal.",
  );
  const moderationTitles = await pool.query(
    "INSERT INTO fanreviewz.titles(name,format,verification) VALUES('Merge source fixture','movie','verified'),('Merge destination fixture','movie','verified'),('Report fixture','movie','verified') RETURNING id,name",
  );
  const reporter = await pool.query(
    "INSERT INTO fanreviewz.members(email,username) VALUES('reporter@example.invalid','reporter_test') RETURNING id",
  );
  const reporterId = reporter.rows[0].id;
  const sourceId = moderationTitles.rows.find(
    (t) => t.name === "Merge source fixture",
  ).id;
  const destinationId = moderationTitles.rows.find(
    (t) => t.name === "Merge destination fixture",
  ).id;
  const reportTitleId = moderationTitles.rows.find(
    (t) => t.name === "Report fixture",
  ).id;
  const sharedReview = await pool.query(
    "INSERT INTO fanreviewz.reviews(member_id,title_id,score,body,written_at) VALUES($1,$2,20,'A negative but allowed review',now()) RETURNING id",
    [secondMember.rows[0].id, sourceId],
  );
  await pool.query(
    "INSERT INTO fanreviewz.reviews(member_id,title_id,score,body,written_at) VALUES($1,$2,95,'Destination review',now()),($3,$2,40,'Source-only reviewer',now())",
    [secondMember.rows[0].id, destinationId, reporterId],
  );
  const abusive = await pool.query(
    "INSERT INTO fanreviewz.reviews(member_id,title_id,score,body,written_at) VALUES($1,$2,50,'Reported text',now()) RETURNING id",
    [secondMember.rows[0].id, reportTitleId],
  );
  actor = reporterId;
  const report = await request(app)
    .post("/api/v1/reports")
    .send({
      targetType: "review",
      targetId: abusive.rows[0].id,
      reason: "harassment",
      details: "Please review this text.",
    })
    .expect(201);
  actor = adminId;
  const queue = await request(app).get("/api/v1/admin/reports").expect(200);
  assert.equal(queue.body.data.length, 1);
  await request(app)
    .patch(`/api/v1/admin/reports/${report.body.data.id}`)
    .send({
      decision: "remove",
      reason: "Targeted abusive content",
      version: 1,
    })
    .expect(204);
  await request(app).get(`/api/v1/reviews/${abusive.rows[0].id}`).expect(404);
  const negative = await pool.query(
    "SELECT state,score FROM fanreviewz.reviews WHERE id=$1",
    [sharedReview.rows[0].id],
  );
  assert.equal(negative.rows[0].state, "active");
  assert.equal(negative.rows[0].score, "20");
  const stalePreview = await request(app)
    .post("/api/v1/admin/merges/preview")
    .send({ sourceId, destinationId })
    .expect(200);
  await pool.query(
    "UPDATE fanreviewz.reviews SET score=21,version=version+1 WHERE id=$1",
    [sharedReview.rows[0].id],
  );
  await request(app)
    .post("/api/v1/admin/merges")
    .set("If-Match", stalePreview.headers.etag)
    .send({
      sourceId,
      destinationId,
      reason: "Duplicate catalogue records",
      resolutions: [{ memberId: secondMember.rows[0].id, keep: "destination" }],
    })
    .expect(412);
  const preview = await request(app)
    .post("/api/v1/admin/merges/preview")
    .send({ sourceId, destinationId })
    .expect(200);
  assert.equal(preview.body.data.conflicts.length, 1);
  await request(app)
    .post("/api/v1/admin/merges")
    .set("If-Match", preview.headers.etag)
    .send({
      sourceId,
      destinationId,
      reason: "Duplicate catalogue records",
      resolutions: [],
    })
    .expect(409);
  await request(app)
    .post("/api/v1/admin/merges")
    .set("If-Match", preview.headers.etag)
    .send({
      sourceId,
      destinationId,
      reason: "Duplicate catalogue records",
      resolutions: [{ memberId: secondMember.rows[0].id, keep: "destination" }],
    })
    .expect(200);
  const mergedDetail = await request(app)
    .get(`/api/v1/titles/${sourceId}`)
    .expect(200);
  assert.equal(String(mergedDetail.body.data.id), String(destinationId));
  assert.equal(mergedDetail.body.data.rating_count, 2);
  assert.equal(mergedDetail.body.data.average_score, 67.5);
  const oldReview = await request(app)
    .get(`/api/v1/reviews/${sharedReview.rows[0].id}`)
    .expect(200);
  assert.equal(oldReview.body.data.body, "Destination review");
  assert.equal(String(oldReview.body.data.title_id), String(destinationId));
  const history = await request(app).get("/api/v1/admin/audit").expect(200);
  assert.equal(history.body.data.length, 4);
  assert.ok(history.body.data.some((entry) => entry.action === "dismiss_pair"));
  await request(app)
    .patch(`/api/v1/admin/titles/${titleId}`)
    .send({ version: 1, reason: "Verified catalogue metadata", approve: true })
    .expect(200);
  const sessionId = "moderation-session-fixture";
  await pool.query(
    "INSERT INTO fanreviewz.sessions(sid,sess,expire) VALUES($1,$2,now()+interval '1 day')",
    [sessionId, JSON.stringify({ uid: secondMember.rows[0].id })],
  );
  await request(app)
    .put(`/api/v1/admin/members/${secondMember.rows[0].id}/status`)
    .send({
      state: "suspended",
      version: 1,
      reason: "Repeated abusive conduct",
    })
    .expect(204);
  const revoked = await pool.query(
    "SELECT 1 FROM fanreviewz.sessions WHERE sid=$1",
    [sessionId],
  );
  assert.equal(revoked.rowCount, 0);
  const updatedHistory = await request(app)
    .get("/api/v1/admin/audit")
    .expect(200);
  assert.equal(updatedHistory.body.data.length, 5);
  const suspended = await request(app)
    .get(`/api/v1/admin/members/${secondMember.rows[0].id}`)
    .expect(200);
  assert.equal(suspended.body.data.state, "suspended");
  await request(app)
    .put(`/api/v1/admin/members/${secondMember.rows[0].id}/status`)
    .send({
      state: "active",
      version: suspended.body.data.version,
      reason: "Appeal accepted after review",
    })
    .expect(204);
  const reactivated = await request(app)
    .get(`/api/v1/admin/members/${secondMember.rows[0].id}`)
    .expect(200);
  assert.equal(reactivated.body.data.state, "active");
  actor = reporterId;
  await request(app).get("/api/v1/admin/reports").expect(403);
  actor = adminId;
  const corrected = await request(app)
    .patch(`/api/v1/admin/titles/${titleId}`)
    .send({
      version: 2,
      reason: "Corrected catalogue title",
      name: "Corrected Documentary Series",
      releaseYear: 2021,
      synopsis: "Updated synopsis",
    })
    .expect(200);
  assert.equal(corrected.body.data.version, 3);
  const verifiedTitle = await request(app)
    .get(`/api/v1/admin/titles/${titleId}`)
    .expect(200);
  assert.equal(verifiedTitle.body.data.verification, "verified");
  const correctedTitle = await pool.query(
    "SELECT name,release_year,synopsis FROM fanreviewz.titles WHERE id=$1",
    [titleId],
  );
  assert.deepEqual(
    [
      correctedTitle.rows[0].name,
      correctedTitle.rows[0].release_year,
      correctedTitle.rows[0].synopsis,
    ],
    ["Corrected Documentary Series", 2021, "Updated synopsis"],
  );
  const removedReview = await request(app)
    .get(`/api/v1/admin/reviews/${abusive.rows[0].id}`)
    .expect(200);
  assert.equal(removedReview.body.data.state, "removed");
  await request(app)
    .patch(`/api/v1/admin/reviews/${abusive.rows[0].id}/status`)
    .send({
      state: "active",
      version: removedReview.body.data.version,
      reason: "Appeal accepted after review",
    })
    .expect(204);
  await request(app).get(`/api/v1/reviews/${abusive.rows[0].id}`).expect(200);
  const restoredReview = await request(app)
    .get(`/api/v1/admin/reviews/${abusive.rows[0].id}`)
    .expect(200);
  await request(app)
    .patch(`/api/v1/admin/reviews/${abusive.rows[0].id}/status`)
    .send({
      state: "removed",
      version: restoredReview.body.data.version,
      reason: "Further review confirmed removal",
    })
    .expect(204);
  await request(app).get(`/api/v1/reviews/${abusive.rows[0].id}`).expect(404);
  actor = reporterId;
  const dismissedReport = await request(app)
    .post("/api/v1/reports")
    .send({
      targetType: "title",
      targetId: titleId,
      reason: "other",
      details: "Review metadata",
    })
    .expect(201);
  actor = adminId;
  await request(app)
    .patch(`/api/v1/admin/reports/${dismissedReport.body.data.id}`)
    .send({ decision: "dismiss", reason: "Metadata is acceptable", version: 1 })
    .expect(204);
  const dismissed = await pool.query(
    "SELECT state FROM fanreviewz.reports WHERE id=$1",
    [dismissedReport.body.data.id],
  );
  assert.equal(dismissed.rows[0].state, "dismissed");
  actor = reporterId;
  const titleReport = await request(app)
    .post("/api/v1/reports")
    .send({
      targetType: "title",
      targetId: reportTitleId,
      reason: "spam",
      details: "Spam title",
    })
    .expect(201);
  const memberReport = await request(app)
    .post("/api/v1/reports")
    .send({
      targetType: "member",
      targetId: secondMember.rows[0].id,
      reason: "harassment",
      details: "Repeated harassment",
    })
    .expect(201);
  actor = adminId;
  await request(app)
    .patch(`/api/v1/admin/reports/${titleReport.body.data.id}`)
    .send({
      decision: "remove",
      reason: "Spam submission confirmed",
      version: 1,
    })
    .expect(204);
  const removedTitle = await pool.query(
    "SELECT removed_at FROM fanreviewz.titles WHERE id=$1",
    [reportTitleId],
  );
  assert.ok(removedTitle.rows[0].removed_at);
  const staleTargetReport = await pool.query(
    "INSERT INTO fanreviewz.reports(reporter_id,target_type,target_id,reason,details) VALUES($1,'title',$2,'spam','Already removed') RETURNING id",
    [adminId, reportTitleId],
  );
  await request(app)
    .patch(`/api/v1/admin/reports/${staleTargetReport.rows[0].id}`)
    .send({
      decision: "remove",
      reason: "Duplicate removal request",
      version: 1,
    })
    .expect(422);
  const stillOpen = await pool.query(
    "SELECT state FROM fanreviewz.reports WHERE id=$1",
    [staleTargetReport.rows[0].id],
  );
  assert.equal(stillOpen.rows[0].state, "open");
  await request(app)
    .patch(`/api/v1/admin/reports/${memberReport.body.data.id}`)
    .send({ decision: "suspend", reason: "Harassment confirmed", version: 1 })
    .expect(204);
  const suspendedMember = await pool.query(
    "SELECT state FROM fanreviewz.members WHERE id=$1",
    [secondMember.rows[0].id],
  );
  assert.equal(suspendedMember.rows[0].state, "suspended");
  const moderationAudit = await request(app)
    .get("/api/v1/admin/audit")
    .expect(200);
  assert.ok(moderationAudit.body.data.length <= 5);
  const allAudit = [...moderationAudit.body.data];
  for (
    let page = 2;
    page <= moderationAudit.body.pagination.totalPages;
    page++
  ) {
    const next = await request(app)
      .get(`/api/v1/admin/audit?page=${page}`)
      .expect(200);
    assert.ok(next.body.data.length <= 5);
    allAudit.push(...next.body.data);
  }
  assert.equal(allAudit.length, moderationAudit.body.pagination.total);
  assert.equal(
    new Set(allAudit.map((entry) => entry.id)).size,
    allAudit.length,
  );
  assert.ok(
    allAudit.some(
      (entry) =>
        entry.action === "correct" && entry.target_id === String(titleId),
    ),
  );
  assert.ok(
    allAudit.some(
      (entry) =>
        entry.action === "active" &&
        entry.target_id === String(abusive.rows[0].id),
    ),
  );
  assert.ok(
    allAudit.some(
      (entry) =>
        entry.action === "dismiss" &&
        entry.target_id === String(dismissedReport.body.data.id),
    ),
  );
  await request(app).get("/api/v1/admin/audit?page=bad").expect(422);
  const lastAuditPage = await request(app)
    .get("/api/v1/admin/audit?page=9999")
    .expect(200);
  assert.equal(
    lastAuditPage.body.pagination.page,
    moderationAudit.body.pagination.totalPages,
  );
  actor = reporterId;
  await request(app)
    .delete(`/api/v1/admin/audit/${allAudit[0].id}`)
    .send({ confirmation: "DELETE AUDIT RECORD" })
    .expect(403);
  actor = adminId;
  await request(app)
    .delete(`/api/v1/admin/audit/${allAudit[0].id}`)
    .send({})
    .expect(422);
  await request(app)
    .delete(`/api/v1/admin/audit/${allAudit[0].id}`)
    .send({ confirmation: "DELETE AUDIT RECORD" })
    .expect(204);
  const singleDeletion = await pool.query(
    "SELECT kind,target_id,deleted_count FROM fanreviewz.audit_deletions WHERE kind='single'",
  );
  assert.equal(
    String(singleDeletion.rows[0].target_id),
    String(allAudit[0].id),
  );
  assert.equal(singleDeletion.rows[0].deleted_count, 1);
  await request(app).delete("/api/v1/admin/audit").send({}).expect(422);
  const clearHistory = await request(app)
    .delete("/api/v1/admin/audit")
    .send({ confirmation: "DELETE ALL AUDIT RECORDS" })
    .expect(200);
  assert.equal(clearHistory.body.data.deletedCount, allAudit.length - 1);
  const emptyHistory = await request(app)
    .get("/api/v1/admin/audit")
    .expect(200);
  assert.equal(emptyHistory.body.pagination.total, 0);
  assert.deepEqual(emptyHistory.body.data, []);
  const bulkDeletion = await pool.query(
    "SELECT deleted_count FROM fanreviewz.audit_deletions WHERE kind='all'",
  );
  assert.equal(bulkDeletion.rows[0].deleted_count, allAudit.length - 1);
  await pool.query("UPDATE fanreviewz.members SET state='active' WHERE id=$1", [
    secondMember.rows[0].id,
  ]);
  console.log(
    "M5 checks passed: report resolution, legitimate negative review preservation, merge conflict handling, canonical links, counts and audit authorization.",
  );
  if (realToken) {
    globalThis.fetch = originalFetch;
    process.env.TMDB_READ_TOKEN = realToken;
    const live = await request(app)
      .get("/api/v1/catalogue/tmdb?q=Breaking%20Bad")
      .expect(200);
    const series = live.body.data.find(
      (item) => item.mediaType === "tv" && item.name === "Breaking Bad",
    );
    assert.ok(series, "Expected a live TMDB series search result");
    const imported = await request(app)
      .post("/api/v1/titles/import")
      .send({ id: series.id, mediaType: "tv" })
      .expect(201);
    const detail = await request(app)
      .get(`/api/v1/titles/${imported.body.data.id}`)
      .expect(200);
    assert.equal(detail.body.data.name, "Breaking Bad");
    const seasons = await request(app)
      .get(`/api/v1/titles/${imported.body.data.id}/seasons`)
      .expect(200);
    assert.ok(seasons.body.data.length > 0);
    const episodes = await request(app)
      .get(
        `/api/v1/titles/${imported.body.data.id}/seasons/${seasons.body.data[0].number}/episodes`,
      )
      .expect(200);
    assert.ok(episodes.body.data.length > 0);
    console.log("Live TMDB search, import, seasons and episodes passed.");
  } else console.log("Live TMDB test skipped: token not configured.");
  const pageTitle = await pool.query(
    "INSERT INTO fanreviewz.titles(name,format) VALUES('Pagination fixture','movie') RETURNING id",
  );
  await pool.query(
    "INSERT INTO fanreviewz.members(email,username) SELECT 'page'||n||'@example.invalid','page_'||n FROM generate_series(1,51) n",
  );
  await pool.query(
    "INSERT INTO fanreviewz.reviews(member_id,title_id,score,body,written_at) SELECT id,$1,50,'Review',TIMESTAMPTZ '2020-01-01 00:00:00.000789+00' FROM fanreviewz.members WHERE username LIKE 'page_%'",
    [pageTitle.rows[0].id],
  );
  const firstPage = await request(app)
    .get(`/api/v1/reviews?titleId=${pageTitle.rows[0].id}`)
    .expect(200);
  assert.equal(firstPage.body.data.length, 50);
  assert.ok(firstPage.body.nextCursor);
  const secondPage = await request(app)
    .get(
      `/api/v1/reviews?titleId=${pageTitle.rows[0].id}&cursor=${encodeURIComponent(firstPage.body.nextCursor)}`,
    )
    .expect(200);
  assert.equal(secondPage.body.data.length, 1);
  assert.equal(secondPage.body.nextCursor, null);
  const shortPage = await request(app)
    .get(`/api/v1/reviews?titleId=${pageTitle.rows[0].id}&limit=10`)
    .expect(200);
  assert.equal(shortPage.body.data.length, 10);
  assert.ok(shortPage.body.nextCursor);
  const shortSecond = await request(app)
    .get(
      `/api/v1/reviews?titleId=${pageTitle.rows[0].id}&limit=10&cursor=${encodeURIComponent(shortPage.body.nextCursor)}`,
    )
    .expect(200);
  assert.equal(shortSecond.body.data.length, 10);
  assert.equal(
    new Set([...shortPage.body.data, ...shortSecond.body.data].map((r) => r.id))
      .size,
    20,
  );
  await request(app)
    .get(`/api/v1/reviews?titleId=${pageTitle.rows[0].id}&limit=11`)
    .expect(422);
  assert.equal(
    new Set([...firstPage.body.data, ...secondPage.body.data].map((r) => r.id))
      .size,
    51,
  );
  await request(app)
    .get(
      `/api/v1/reviews?titleId=${titleId}&cursor=${encodeURIComponent(firstPage.body.nextCursor)}`,
    )
    .expect(422);
  actor = secondMember.rows[0].id;
  const origin = "http://127.0.0.1:3000";
  process.env.APP_ORIGIN = origin;
  process.env.SESSION_SECRET =
    "temporary-test-only-session-secret-at-least-32-characters";
  const password = "temporary test password 2026";
  const hash = await bcrypt.hash(password, 10);
  await pool.query(
    "INSERT INTO fanreviewz.identities(member_id,provider,subject,password_hash) VALUES($1,'local',$2,$3)",
    [actor, "second@example.invalid", hash],
  );
  await pool.query(
    "INSERT INTO fanreviewz.identities(member_id,provider,subject,password_hash) VALUES($1,'local',$2,$3)",
    [adminId, "admin@example.invalid", hash],
  );
  const fullApp = createApp(
    () => pool.query("SELECT 1"),
    accounts(pool, 3000),
    catalogue(pool),
    reviews(pool),
    moderation(pool),
  );
  const guest = request.agent(fullApp);
  const guestSession = await guest.get("/api/v1/session").expect(200);
  await guest
    .put(reviewPath)
    .set("Origin", origin)
    .set("X-CSRF-Token", guestSession.body.data.csrfToken)
    .set("If-None-Match", "*")
    .send({ score: 55, body: null, spoiler: false })
    .expect(401);
  await guest
    .post("/api/v1/auth/login")
    .set("Origin", origin)
    .set("X-CSRF-Token", guestSession.body.data.csrfToken)
    .send({ email: "second@example.invalid", password })
    .expect(204);
  const signedIn = await guest.get("/api/v1/session").expect(200);
  await guest
    .patch("/api/v1/me")
    .set("Origin", origin)
    .set("X-CSRF-Token", signedIn.body.data.csrfToken)
    .send({ username: "Second Member", bio: "A profile with spaces" })
    .expect(204);
  const named = await guest.get("/api/v1/session").expect(200);
  assert.equal(named.body.data.member.username, "Second Member");
  const publicProfile = await guest.get(`/api/v1/members/${actor}`).expect(200);
  assert.equal(publicProfile.body.data.username, "Second Member");
  await guest
    .patch("/api/v1/me")
    .set("Origin", origin)
    .set("X-CSRF-Token", signedIn.body.data.csrfToken)
    .send({ username: "REPORTER_TEST", bio: "" })
    .expect(409);
  await guest
    .put(reviewPath)
    .set("Origin", origin)
    .set("If-None-Match", "*")
    .send({ score: 55, body: "Signed in", spoiler: false })
    .expect(403);
  await guest
    .put(reviewPath)
    .set("Origin", origin)
    .set("X-CSRF-Token", signedIn.body.data.csrfToken)
    .set("If-None-Match", "*")
    .send({ score: 55, body: "Signed in", spoiler: false })
    .expect(201);
  await guest
    .post("/api/v1/auth/logout")
    .set("Origin", origin)
    .set("X-CSRF-Token", signedIn.body.data.csrfToken)
    .send({})
    .expect(204);
  await guest.get(reviewPath).expect(401);
  const adminAgent = request.agent(fullApp);
  const adminGuestSession = await adminAgent.get("/api/v1/session").expect(200);
  await adminAgent
    .post("/api/v1/auth/login")
    .set("Origin", origin)
    .set("X-CSRF-Token", adminGuestSession.body.data.csrfToken)
    .send({ email: "admin@example.invalid", password })
    .expect(204);
  const adminSession = await adminAgent.get("/api/v1/session").expect(200);
  const storedAdminSession = await pool.query(
    "SELECT sid FROM fanreviewz.sessions WHERE sess->>'uid'=$1",
    [adminId],
  );
  assert.equal(storedAdminSession.rowCount, 1);
  const adminSid = storedAdminSession.rows[0].sid;
  await pool.query(
    "UPDATE fanreviewz.sessions SET sess=jsonb_set(sess::jsonb,'{proof}','0'::jsonb)::json WHERE sid=$1",
    [adminSid],
  );
  await adminAgent.get("/api/v1/admin/reports").expect(200);
  await adminAgent
    .post("/api/v1/admin/merges/preview")
    .set("Origin", origin)
    .set("X-CSRF-Token", adminSession.body.data.csrfToken)
    .send({ sourceId: "invalid", destinationId: "2" })
    .expect(422);
  await pool.query(
    "UPDATE fanreviewz.sessions SET sess=jsonb_set(sess::jsonb,'{born}',to_jsonb($1::bigint))::json WHERE sid=$2",
    [Date.now() - 604800001, adminSid],
  );
  await adminAgent.get("/api/v1/admin/reports").expect(401);
  console.log("Real session, sign-in, CSRF and logout checks passed.");
  const ownerMember = await pool.query(
    "INSERT INTO fanreviewz.members(email,username) VALUES('owner-upload@example.invalid','owner_upload') RETURNING id",
  );
  actor = ownerMember.rows[0].id;
  const ownerDraft = await request(app)
    .post("/api/v1/titles")
    .send({
      name: "Owner Draft",
      releaseYear: 2031,
      format: "movie",
      classifications: [],
      synopsis: "First draft",
    })
    .expect(201);
  const ownerTitleId = ownerDraft.body.data.id;
  const ownerDetail = await request(app)
    .get(`/api/v1/titles/${ownerTitleId}`)
    .expect(200);
  assert.equal(ownerDetail.body.data.uploader_name, "owner_upload");
  assert.equal(String(ownerDetail.body.data.uploader_id), String(actor));
  assert.equal(ownerDetail.body.data.posted_by_you, true);
  assert.equal(ownerDetail.body.data.can_edit_title, true);
  assert.equal(ownerDetail.body.data.version, 1);
  const uploaded = await request(app)
    .get(`/api/v1/members/${actor}/titles`)
    .expect(200);
  assert.ok(
    uploaded.body.data.some(
      (title) =>
        String(title.id) === String(ownerTitleId) &&
        title.can_edit &&
        title.can_delete,
    ),
  );
  actor = adminId;
  const visitorDetail = await request(app)
    .get(`/api/v1/titles/${ownerTitleId}`)
    .expect(200);
  assert.equal(visitorDetail.body.data.posted_by_you, false);
  assert.equal(visitorDetail.body.data.can_edit_title, false);
  await request(app)
    .patch(`/api/v1/titles/${ownerTitleId}`)
    .send({
      version: 1,
      name: "Other Edit",
      releaseYear: 2031,
      format: "movie",
      classifications: [],
      synopsis: "",
    })
    .expect(404);
  await request(app)
    .delete(`/api/v1/titles/${ownerTitleId}`)
    .send({ version: 1 })
    .expect(404);
  actor = ownerMember.rows[0].id;
  await request(app)
    .patch(`/api/v1/titles/${ownerTitleId}`)
    .send({
      version: 1,
      name: "Owner Draft Corrected",
      releaseYear: 2031,
      format: "movie",
      classifications: ["animation"],
      synopsis: "Corrected",
    })
    .expect(200);
  await pool.query(
    "UPDATE fanreviewz.titles SET verification='verified' WHERE id=$1",
    [ownerTitleId],
  );
  const approvedUpload = await request(app)
    .get(`/api/v1/members/${actor}/titles`)
    .expect(200);
  assert.ok(
    approvedUpload.body.data.find(
      (title) => String(title.id) === String(ownerTitleId),
    ).can_edit,
  );
  await request(app)
    .patch(`/api/v1/titles/${ownerTitleId}`)
    .send({
      version: 2,
      name: "Owner Draft Final",
      releaseYear: 2031,
      format: "movie",
      classifications: ["animation"],
      synopsis: "Final correction",
    })
    .expect(200);
  const correctedStatus = await pool.query(
    "SELECT verification FROM fanreviewz.titles WHERE id=$1",
    [ownerTitleId],
  );
  assert.equal(correctedStatus.rows[0].verification, "unverified");
  actor = adminId;
  await request(app)
    .put(`/api/v1/titles/${ownerTitleId}/my-review`)
    .set("If-None-Match", "*")
    .send({ score: 75, body: null, spoiler: false })
    .expect(201);
  actor = ownerMember.rows[0].id;
  const sharedUpload = await request(app)
    .get(`/api/v1/members/${actor}/titles`)
    .expect(200);
  const sharedControls = sharedUpload.body.data.find(
    (title) => String(title.id) === String(ownerTitleId),
  );
  assert.ok(sharedControls?.can_edit && sharedControls?.can_delete);
  await request(app)
    .patch(`/api/v1/titles/${ownerTitleId}`)
    .send({
      version: 3,
      name: "Owner Draft With Rating",
      releaseYear: 2031,
      format: "movie",
      classifications: ["animation"],
      synopsis: "Owner correction after a rating",
    })
    .expect(200);
  await request(app)
    .delete(`/api/v1/titles/${ownerTitleId}`)
    .send({ version: 4 })
    .expect(204);
  await request(app).get(`/api/v1/titles/${ownerTitleId}`).expect(404);
  const disposable = await request(app)
    .post("/api/v1/titles")
    .send({
      name: "Accidental Owner Upload",
      releaseYear: 2032,
      format: "movie",
      classifications: [],
      synopsis: "",
    })
    .expect(201);
  await request(app)
    .delete(`/api/v1/titles/${disposable.body.data.id}`)
    .send({ version: 1 })
    .expect(204);
  await request(app)
    .get(`/api/v1/titles/${disposable.body.data.id}`)
    .expect(404);
  await pool.query(
    "INSERT INTO fanreviewz.titles(name,format,submitted_by) SELECT 'Profile page title '||n,'movie',$1 FROM generate_series(1,12) n",
    [ownerMember.rows[0].id],
  );
  const titlePageOne = await request(app)
    .get(`/api/v1/members/${ownerMember.rows[0].id}/titles`)
    .expect(200);
  assert.equal(titlePageOne.body.data.length, 6);
  assert.equal(titlePageOne.body.nextPage, 2);
  const titlePageTwo = await request(app)
    .get(`/api/v1/members/${ownerMember.rows[0].id}/titles?page=2`)
    .expect(200);
  assert.equal(titlePageTwo.body.data.length, 6);
  assert.equal(titlePageTwo.body.nextPage, null);
  await pool.query(
    "INSERT INTO fanreviewz.titles(name,format) SELECT 'Discover Pagination '||n,'movie' FROM generate_series(1,20) n",
  );
  const discoverFirst = await request(app)
    .get("/api/v1/titles?q=Discover%20Pagination")
    .expect(200);
  assert.equal(discoverFirst.body.data.length, 18);
  assert.equal(discoverFirst.body.nextPage, 2);
  const discoverSecond = await request(app)
    .get("/api/v1/titles?q=Discover%20Pagination&page=2")
    .expect(200);
  assert.equal(discoverSecond.body.data.length, 2);
  assert.equal(discoverSecond.body.nextPage, null);
  await request(app).get("/api/v1/titles?page=0").expect(422);
  const liveServer = app.listen(0, "127.0.0.1");
  const liveAbort = new globalThis.AbortController();
  const liveTimeout = setTimeout(() => liveAbort.abort(), 15000);
  try {
    if (!liveServer.listening)
      await new Promise((resolve) => liveServer.once("listening", resolve));
    const address = liveServer.address();
    assert.ok(address && typeof address !== "string");
    const stream = await originalFetch(
      `http://127.0.0.1:${address.port}/api/v1/titles/events`,
      { signal: liveAbort.signal },
    );
    assert.equal(stream.status, 200);
    assert.match(stream.headers.get("content-type"), /text\/event-stream/);
    const reader = stream.body.getReader();
    assert.match(new globalThis.TextDecoder().decode((await reader.read()).value), /connected/);
    const announcement = reader.read();
    await request(app)
      .post("/api/v1/titles")
      .send({ ...submit, name: "Live update probe" })
      .expect(201);
    assert.match(new globalThis.TextDecoder().decode((await announcement).value), /event: title/);
    console.log("Live title announcement reached another connected client.");
  } finally {
    clearTimeout(liveTimeout);
    liveAbort.abort();
    await liveTitles.close();
    await new Promise((resolve) => liveServer.close(resolve));
  }
  console.log(
    "Owner title listing, correction and deletion passed, including a title with another member's rating.",
  );
  console.log(
    "Catalogue integration checks passed: categories, duplicates, remakes, invalid uploads, concurrent imports and provider outage.",
  );
} finally {
  globalThis.fetch = originalFetch;
  if (liveTitles) await liveTitles.close();
  if (pool) await pool.end();
  if (created) await admin.query(`DROP DATABASE "${name}"`);
  await admin.end();
}
