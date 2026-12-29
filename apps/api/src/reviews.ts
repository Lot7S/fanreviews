import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import type { Pool } from "pg";
import { z } from "zod";

const idPattern = /^\d{1,18}$/;
const input = z.strictObject({
  score: z.number().int().min(0).max(100),
  body: z
    .string()
    .nullable()
    .transform((s) => s?.trim() || null)
    .refine((s) => !s || Array.from(s).length <= 1000),
  spoiler: z.boolean(),
});
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const d = new Date(`${s}T00:00:00.000Z`);
    return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0, 10) === s;
  });
const viewingInput = z.strictObject({
  titleId: z.string().regex(idPattern),
  watchedOn: date.nullable(),
});
const member = (req: Request, res: Response, next: NextFunction) =>
  req.session.uid && res.locals.member
    ? next()
    : res.status(401).json({ error: { message: "Sign in first." } });
const missing = (res: Response) =>
  res.status(404).json({ error: { message: "Not found." } });
const invalid = (res: Response) =>
  res.status(422).json({
    error: {
      message:
        "Enter a whole rating from 0 to 100 and a review of at most 1,000 characters.",
    },
  });

export function reviews(pool: Pool) {
  const router = Router();
  router.get("/titles/:id/my-review", member, async (req, res) => {
    if (typeof req.params.id !== "string" || !idPattern.test(req.params.id))
      return missing(res);
    const r = await pool.query(
      "SELECT id,score::integer AS score,body,spoiler,version FROM fanreviewz.reviews WHERE title_id=$1 AND member_id=$2",
      [req.params.id, req.session.uid],
    );
    if (!r.rows[0]) return res.json({ data: null });
    res.set("ETag", `"v${r.rows[0].version}"`);
    return res.json({ data: r.rows[0] });
  });
  router.get("/titles/:id/my-viewings", member, async (req, res) => {
    if (typeof req.params.id !== "string" || !idPattern.test(req.params.id))
      return missing(res);
    const r = await pool.query(
      "SELECT id,watched_on::text FROM fanreviewz.viewings WHERE title_id=$1 AND member_id=$2 ORDER BY created_at DESC,id DESC LIMIT 50",
      [req.params.id, req.session.uid],
    );
    return res.json({ data: r.rows });
  });
  router.put("/titles/:id/my-review", member, async (req, res) => {
    if (typeof req.params.id !== "string" || !idPattern.test(req.params.id))
      return missing(res);
    const parsed = input.safeParse(req.body);
    if (!parsed.success) return invalid(res);
    const create = req.get("If-None-Match") === "*";
    const version = req.get("If-Match")?.match(/^"v([1-9]\d{0,8})"$/)?.[1];
    if (!create && !version)
      return res
        .status(428)
        .json({ error: { message: "Refresh your review before saving." } });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const user = await client.query(
        "SELECT id FROM fanreviewz.members WHERE id=$1 AND version=$2 AND state='active' FOR UPDATE",
        [req.session.uid, req.session.version],
      );
      if (!user.rowCount) {
        await client.query("ROLLBACK");
        return res.status(401).json({ error: { message: "Sign in again." } });
      }
      const title = await client.query(
        "SELECT id FROM fanreviewz.titles WHERE id=$1 AND merged_into IS NULL AND removed_at IS NULL FOR KEY SHARE",
        [req.params.id],
      );
      if (!title.rowCount) {
        await client.query("ROLLBACK");
        return missing(res);
      }
      const { score, body, spoiler } = parsed.data;
      let result;
      if (create) {
        result = await client.query(
          "INSERT INTO fanreviewz.reviews(member_id,title_id,score,body,spoiler,written_at) VALUES($1,$2,$3,$4,$5,CASE WHEN $4::text IS NULL THEN NULL ELSE now() END) ON CONFLICT(member_id,title_id) DO NOTHING RETURNING id,version",
          [req.session.uid, req.params.id, score, body, spoiler],
        );
      } else {
        result = await client.query(
          "UPDATE fanreviewz.reviews SET score=$1,body=$2,spoiler=$3,version=version+1,updated_at=now(),written_at=CASE WHEN $2::text IS NOT NULL AND written_at IS NULL THEN now() ELSE written_at END WHERE member_id=$4 AND title_id=$5 AND version=$6 RETURNING id,version",
          [score, body, spoiler, req.session.uid, req.params.id, version],
        );
      }
      if (!result.rowCount) {
        await client.query("ROLLBACK");
        return res.status(412).json({
          error: { message: "Your review changed. Refresh before saving." },
        });
      }
      if (create)
        await client.query(
          "INSERT INTO fanreviewz.activity(member_id,title_id,kind) VALUES($1,$2,'rating_created') ON CONFLICT DO NOTHING",
          [req.session.uid, req.params.id],
        );
      if (body)
        await client.query(
          "INSERT INTO fanreviewz.activity(member_id,title_id,kind) VALUES($1,$2,'review_written') ON CONFLICT DO NOTHING",
          [req.session.uid, req.params.id],
        );
      await client.query("COMMIT");
      res.set("ETag", `"v${result.rows[0].version}"`);
      res.set("Location", `/reviews/${result.rows[0].id}`);
      return res.status(create ? 201 : 200).json({ data: result.rows[0] });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });
  router.delete("/titles/:id/my-review", member, async (req, res) => {
    if (typeof req.params.id !== "string" || !idPattern.test(req.params.id))
      return missing(res);
    const version = req.get("If-Match")?.match(/^"v([1-9]\d{0,8})"$/)?.[1];
    if (!version)
      return res
        .status(428)
        .json({ error: { message: "Refresh your review before deleting." } });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const r = await client.query(
        "DELETE FROM fanreviewz.reviews WHERE title_id=$1 AND member_id=$2 AND version=$3 RETURNING id",
        [req.params.id, req.session.uid, version],
      );
      if (!r.rowCount) {
        await client.query("ROLLBACK");
        return res.status(412).json({
          error: { message: "Your review changed. Refresh before deleting." },
        });
      }
      await client.query(
        "DELETE FROM fanreviewz.activity WHERE title_id=$1 AND member_id=$2 AND kind IN ('rating_created','review_written')",
        [req.params.id, req.session.uid],
      );
      await client.query("COMMIT");
      return res.status(204).end();
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });
  const fields =
    "r.id,r.title_id, t.name AS title_name,r.score::integer AS score,r.spoiler,r.written_at,m.id AS author_id,m.username,CASE WHEN r.spoiler THEN NULL ELSE r.body END AS body";
  router.get("/reviews", async (req, res) => {
    const pageSize = req.query.limit === "10" ? 10 : 50;
    if (
      req.query.limit !== undefined &&
      req.query.limit !== "10" &&
      req.query.limit !== "50"
    )
      return res
        .status(422)
        .json({ error: { message: "Invalid review page size." } });
    const titleId =
      typeof req.query.titleId === "string" ? req.query.titleId : null;
    const memberId =
      typeof req.query.memberId === "string" ? req.query.memberId : null;
    if (
      (titleId && !idPattern.test(titleId)) ||
      (memberId && !idPattern.test(memberId))
    )
      return missing(res);
    let anchor: { at: string; id: string } | null = null;
    if (req.query.cursor !== undefined) {
      try {
        if (
          typeof req.query.cursor !== "string" ||
          req.query.cursor.length > 512
        )
          throw Error();
        const value: unknown = JSON.parse(
          Buffer.from(req.query.cursor, "base64url").toString("utf8"),
        );
        const schema = z.strictObject({
          at: z.string().datetime({ offset: true }),
          id: z.string().regex(idPattern),
          titleId: z.string().nullable(),
          memberId: z.string().nullable(),
        });
        const parsed = schema.parse(value);
        if (parsed.titleId !== titleId || parsed.memberId !== memberId)
          throw Error();
        anchor = { at: parsed.at, id: parsed.id };
      } catch {
        return res
          .status(422)
          .json({ error: { message: "Invalid review page." } });
      }
    }
    const r = await pool.query(
      `SELECT ${fields},to_char(r.written_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at FROM fanreviewz.reviews r JOIN fanreviewz.members m ON m.id=r.member_id JOIN fanreviewz.titles t ON t.id=r.title_id WHERE r.body IS NOT NULL AND r.state='active' AND t.removed_at IS NULL AND t.merged_into IS NULL AND m.state='active' AND ($1::bigint IS NULL OR r.title_id=$1) AND ($2::bigint IS NULL OR r.member_id=$2) AND ($3::timestamptz IS NULL OR (r.written_at,r.id)<($3::timestamptz,$4::bigint)) ORDER BY r.written_at DESC,r.id DESC LIMIT $5`,
      [titleId, memberId, anchor?.at ?? null, anchor?.id ?? null, pageSize + 1],
    );
    const rows = r.rows.slice(0, pageSize);
    const last = rows.at(-1);
    const nextCursor =
      r.rows.length > pageSize && last
        ? Buffer.from(
            JSON.stringify({
              at: last.cursor_at,
              id: last.id,
              titleId,
              memberId,
            }),
          ).toString("base64url")
        : null;
    return res.json({ data: rows, nextCursor });
  });
  router.get("/reviews/:id", async (req, res) => {
    if (!idPattern.test(req.params.id)) return missing(res);
    const r = await pool.query(
      `SELECT ${fields} FROM fanreviewz.reviews r JOIN fanreviewz.members m ON m.id=r.member_id JOIN fanreviewz.titles t ON t.id=r.title_id WHERE r.id=COALESCE((SELECT review_id FROM fanreviewz.review_aliases WHERE old_id=$1),$1) AND r.body IS NOT NULL AND r.state='active' AND t.removed_at IS NULL AND t.merged_into IS NULL AND m.state='active'`,
      [req.params.id],
    );
    return r.rows[0] ? res.json({ data: r.rows[0] }) : missing(res);
  });
  router.get("/reviews/:id/reveal", async (req, res) => {
    if (!idPattern.test(req.params.id)) return missing(res);
    const r = await pool.query(
      "SELECT r.body FROM fanreviewz.reviews r JOIN fanreviewz.members m ON m.id=r.member_id JOIN fanreviewz.titles t ON t.id=r.title_id WHERE r.id=COALESCE((SELECT review_id FROM fanreviewz.review_aliases WHERE old_id=$1),$1) AND r.body IS NOT NULL AND r.state='active' AND t.removed_at IS NULL AND t.merged_into IS NULL AND m.state='active'",
      [req.params.id],
    );
    res.set("Cache-Control", "no-store");
    return r.rows[0] ? res.json({ data: r.rows[0] }) : missing(res);
  });
  router.post("/viewings", member, async (req, res) => {
    const parsed = viewingInput.safeParse(req.body);
    const key = z.string().uuid().safeParse(req.get("Idempotency-Key"));
    if (!parsed.success || !key.success)
      return res
        .status(422)
        .json({ error: { message: "Choose a valid viewing date." } });
    const { titleId, watchedOn } = parsed.data;
    const r = await pool.query(
      "INSERT INTO fanreviewz.viewings(member_id,title_id,watched_on,request_id) SELECT m.id,t.id,$3,$4 FROM fanreviewz.members m JOIN fanreviewz.titles t ON t.id=$2 WHERE m.id=$1 AND m.state='active' AND m.version=$5 ON CONFLICT(member_id,request_id) DO NOTHING RETURNING id",
      [req.session.uid, titleId, watchedOn, key.data, req.session.version],
    );
    if (!r.rowCount) {
      const existing = await pool.query(
        "SELECT id,title_id,watched_on::text FROM fanreviewz.viewings WHERE member_id=$1 AND request_id=$2",
        [req.session.uid, key.data],
      );
      if (
        existing.rows[0] &&
        existing.rows[0].title_id === titleId &&
        existing.rows[0].watched_on === watchedOn
      )
        return res.json({ data: { id: existing.rows[0].id } });
      return res
        .status(existing.rowCount ? 409 : 404)
        .json({ error: { message: "Could not record this viewing." } });
    }
    return res.status(201).json({ data: r.rows[0] });
  });
  return router;
}
