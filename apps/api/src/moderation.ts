import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import type { Pool, PoolClient } from "pg";
import { createHash } from "node:crypto";
import { z } from "zod";

const id = z.string().regex(/^\d{1,18}$/);
const fail = (res: Response, status: number, message: string) =>
  res.status(status).json({ error: { message } });
const admin = (req: Request, res: Response, next: NextFunction) => {
  if (!req.session.uid || !res.locals.member)
    return fail(res, 401, "Sign in first.");
  if (res.locals.member.role !== "admin")
    return fail(res, 403, "Administrator access required.");
  return next();
};
async function audit(
  c: PoolClient,
  actor: string,
  targetType: string,
  targetId: string | null,
  action: string,
  reason: string,
  details: Record<string, unknown> = {},
) {
  await c.query(
    "INSERT INTO fanreviewz.moderation_actions(actor_id,target_type,target_id,action,reason,details) VALUES($1,$2,$3,$4,$5,$6)",
    [actor, targetType, targetId, action, reason, JSON.stringify(details)],
  );
}
async function transaction<T>(pool: Pool, work: (c: PoolClient) => Promise<T>) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const result = await work(c);
    await c.query("COMMIT");
    return result;
  } catch (error) {
    await c.query("ROLLBACK");
    throw error;
  } finally {
    c.release();
  }
}
const reasonText = z.string().trim().min(3).max(500);

export function moderation(pool: Pool) {
  const router = Router();
  router.post("/reports", async (req, res) => {
    if (!req.session.uid || !res.locals.member)
      return fail(res, 401, "Sign in to report content.");
    const parsed = z
      .strictObject({
        targetType: z.enum(["review", "title", "member"]),
        targetId: id,
        reason: z.enum([
          "spoilers",
          "harassment",
          "hate",
          "spam",
          "inappropriate",
          "other",
        ]),
        details: z.string().trim().max(500).default(""),
      })
      .safeParse(req.body);
    if (!parsed.success) return fail(res, 422, "Check the report details.");
    const { targetType, targetId, reason, details } = parsed.data;
    const table =
      targetType === "review"
        ? "reviews"
        : targetType === "title"
          ? "titles"
          : "members";
    const target = await pool.query(
      `SELECT id${targetType === "review" ? ",member_id" : ""} FROM fanreviewz.${table} WHERE id=$1 AND ${targetType === "review" ? "state='active'" : targetType === "title" ? "removed_at IS NULL AND merged_into IS NULL" : "state='active'"}`,
      [targetId],
    );
    if (!target.rows[0]) return fail(res, 404, "Content not found.");
    if (
      (targetType === "review" &&
        target.rows[0].member_id === req.session.uid) ||
      (targetType === "member" && targetId === req.session.uid)
    )
      return fail(res, 422, "You cannot report your own content.");
    const recent = await pool.query(
      "SELECT count(*)::int AS n FROM fanreviewz.reports WHERE reporter_id=$1 AND created_at>now()-interval '1 hour'",
      [req.session.uid],
    );
    if (recent.rows[0].n >= 10)
      return res
        .status(429)
        .set("Retry-After", "3600")
        .json({ error: { message: "Report limit reached. Try again later." } });
    const inserted = await pool.query(
      "INSERT INTO fanreviewz.reports(reporter_id,target_type,target_id,reason,details) VALUES($1,$2,$3,$4,$5) ON CONFLICT(reporter_id,target_type,target_id) DO NOTHING RETURNING id,created_at",
      [req.session.uid, targetType, targetId, reason, details],
    );
    if (!inserted.rowCount)
      return res.status(409).json({
        error: { message: "You have already reported this item." },
      });
    return res.status(201).json({ data: inserted.rows[0] });
  });

  router.use("/admin", admin);
  router.get("/admin/reports", async (req, res) => {
    const state =
      typeof req.query.state === "string" ? req.query.state : "open";
    if (!["open", "resolved", "dismissed", "all"].includes(state))
      return fail(res, 422, "Invalid report filter.");
    const result = await pool.query(
      `SELECT r.id,r.target_type,r.target_id,r.reason,r.details,r.state,r.version,r.created_at,r.resolution,m.username AS reporter,CASE WHEN r.target_type='review' THEN rv.body WHEN r.target_type='title' THEN t.name ELSE target_member.username END AS target_summary FROM fanreviewz.reports r JOIN fanreviewz.members m ON m.id=r.reporter_id LEFT JOIN fanreviewz.reviews rv ON r.target_type='review' AND rv.id=r.target_id LEFT JOIN fanreviewz.titles t ON r.target_type='title' AND t.id=r.target_id LEFT JOIN fanreviewz.members target_member ON r.target_type='member' AND target_member.id=r.target_id WHERE ($1='all' OR r.state=$1) ORDER BY r.created_at DESC,r.id DESC LIMIT 100`,
      [state],
    );
    return res.json({ data: result.rows });
  });
  router.patch("/admin/reports/:id", async (req, res) => {
    if (!id.safeParse(req.params.id).success)
      return fail(res, 404, "Report not found.");
    const parsed = z
      .strictObject({
        decision: z.enum(["dismiss", "remove", "suspend"]),
        reason: reasonText,
        version: z.number().int().positive(),
      })
      .safeParse(req.body);
    if (!parsed.success)
      return fail(res, 422, "Add a reason and valid decision.");
    const outcome = await transaction(pool, async (c) => {
      const report = await c.query(
        "SELECT * FROM fanreviewz.reports WHERE id=$1 FOR UPDATE",
        [req.params.id],
      );
      const r = report.rows[0];
      if (!r || r.state !== "open") return "missing";
      if (r.version !== parsed.data.version) return "stale";
      if (parsed.data.decision === "remove") {
        if (r.target_type === "review") {
          const changed = await c.query(
            "UPDATE fanreviewz.reviews SET state='removed',removed_at=now(),version=version+1 WHERE id=$1 AND state='active'",
            [r.target_id],
          );
          if (!changed.rowCount) return "invalid";
          await audit(
            c,
            req.session.uid!,
            "review",
            r.target_id,
            "remove",
            parsed.data.reason,
            { reportId: r.id },
          );
        } else if (r.target_type === "title") {
          const changed = await c.query(
            "UPDATE fanreviewz.titles SET removed_at=now(),version=version+1 WHERE id=$1 AND removed_at IS NULL",
            [r.target_id],
          );
          if (!changed.rowCount) return "invalid";
          await audit(
            c,
            req.session.uid!,
            "title",
            r.target_id,
            "remove",
            parsed.data.reason,
            { reportId: r.id },
          );
        } else return "invalid";
      } else if (parsed.data.decision === "suspend") {
        if (r.target_type !== "member" || r.target_id === req.session.uid)
          return "invalid";
        const changed = await c.query(
          "UPDATE fanreviewz.members SET state='suspended',version=version+1 WHERE id=$1 AND state='active' AND role='member'",
          [r.target_id],
        );
        if (!changed.rowCount) return "invalid";
        await c.query("DELETE FROM fanreviewz.sessions WHERE sess->>'uid'=$1", [
          r.target_id,
        ]);
        await audit(
          c,
          req.session.uid!,
          "member",
          r.target_id,
          "suspend",
          parsed.data.reason,
          { reportId: r.id },
        );
      }
      const nextState =
        parsed.data.decision === "dismiss" ? "dismissed" : "resolved";
      await c.query(
        "UPDATE fanreviewz.reports SET state=$1,resolution=$2,resolved_by=$3,resolved_at=now(),version=version+1 WHERE id=$4",
        [nextState, parsed.data.reason, req.session.uid, r.id],
      );
      await audit(
        c,
        req.session.uid!,
        "report",
        r.id,
        parsed.data.decision,
        parsed.data.reason,
      );
      return "ok";
    });
    if (outcome === "missing") return fail(res, 404, "Open report not found.");
    if (outcome === "stale")
      return fail(res, 412, "Report changed. Refresh before deciding.");
    if (outcome === "invalid")
      return fail(
        res,
        422,
        "That action cannot be applied to this report or its target.",
      );
    return res.status(204).end();
  });

  router.get("/admin/titles", async (_req, res) => {
    const result = await pool.query(
      "SELECT id,name,release_year,format,classifications,synopsis,verification,version,created_at FROM fanreviewz.titles WHERE merged_into IS NULL AND removed_at IS NULL ORDER BY (verification='unverified') DESC,created_at DESC,id DESC LIMIT 100",
    );
    return res.json({ data: result.rows });
  });
  router.get("/admin/similar-titles", async (_req, res) => {
    const result = await pool.query(
      `SELECT a.id AS first_id,a.name AS first_name,b.id AS second_id,b.name AS second_name,
              a.release_year,a.format,
              round(100 * similarity(lower(a.name),lower(b.name)))::int AS similarity_percent
       FROM fanreviewz.titles a
       JOIN fanreviewz.titles b ON a.id < b.id AND a.release_year=b.release_year AND a.format=b.format
       LEFT JOIN fanreviewz.dismissed_title_pairs d
         ON d.first_title_id=a.id AND d.second_title_id=b.id
         AND d.first_version=a.version AND d.second_version=b.version
       WHERE a.release_year IS NOT NULL
         AND a.merged_into IS NULL AND b.merged_into IS NULL
         AND a.removed_at IS NULL AND b.removed_at IS NULL
         AND d.first_title_id IS NULL
         AND similarity(lower(a.name),lower(b.name)) >= 0.55
       ORDER BY similarity_percent DESC,a.id DESC,b.id DESC LIMIT 50`,
    );
    return res.json({ data: result.rows });
  });
  router.post("/admin/similar-titles/dismiss", async (req, res) => {
    const parsed = z
      .strictObject({ firstId: id, secondId: id })
      .refine((pair) => pair.firstId !== pair.secondId)
      .safeParse(req.body);
    if (!parsed.success) return fail(res, 422, "Choose two different titles.");
    const [firstId, secondId] =
      BigInt(parsed.data.firstId) < BigInt(parsed.data.secondId)
        ? [parsed.data.firstId, parsed.data.secondId]
        : [parsed.data.secondId, parsed.data.firstId];
    const dismissed = await transaction(pool, async (c) => {
      const pair = await c.query(
        `SELECT a.version AS first_version,b.version AS second_version
         FROM fanreviewz.titles a JOIN fanreviewz.titles b ON b.id=$2
         WHERE a.id=$1 AND a.merged_into IS NULL AND b.merged_into IS NULL
           AND a.removed_at IS NULL AND b.removed_at IS NULL`,
        [firstId, secondId],
      );
      if (!pair.rowCount) return false;
      await c.query(
        `INSERT INTO fanreviewz.dismissed_title_pairs
         (first_title_id,second_title_id,first_version,second_version,dismissed_by)
         VALUES($1,$2,$3,$4,$5)
         ON CONFLICT(first_title_id,second_title_id) DO UPDATE SET
         first_version=EXCLUDED.first_version,second_version=EXCLUDED.second_version,
         dismissed_by=EXCLUDED.dismissed_by,dismissed_at=now()`,
        [
          firstId,
          secondId,
          pair.rows[0].first_version,
          pair.rows[0].second_version,
          req.session.uid,
        ],
      );
      await audit(
        c,
        req.session.uid!,
        "merge",
        firstId,
        "dismiss_pair",
        "Titles reviewed as different works.",
        { secondId },
      );
      return true;
    });
    return dismissed
      ? res.status(204).end()
      : fail(res, 404, "Title pair not found.");
  });
  router.get("/admin/titles/:id", async (req, res) => {
    if (!id.safeParse(req.params.id).success)
      return fail(res, 404, "Title not found.");
    const result = await pool.query(
      "SELECT id,name,release_year,format,classifications,synopsis,verification,version FROM fanreviewz.titles WHERE id=$1 AND merged_into IS NULL AND removed_at IS NULL",
      [req.params.id],
    );
    return result.rows[0]
      ? res.json({ data: result.rows[0] })
      : fail(res, 404, "Title not found.");
  });
  router.patch("/admin/titles/:id", async (req, res) => {
    if (!id.safeParse(req.params.id).success)
      return fail(res, 404, "Title not found.");
    const parsed = z
      .strictObject({
        version: z.number().int().positive(),
        reason: reasonText,
        approve: z.boolean().default(false),
        name: z.string().trim().min(1).max(200).optional(),
        releaseYear: z.number().int().min(1888).max(2100).nullable().optional(),
        format: z.enum(["movie", "series"]).optional(),
        synopsis: z.string().trim().max(2000).optional(),
        genres: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
        classifications: z
          .array(z.enum(["anime", "documentary", "animation"]))
          .max(3)
          .optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return fail(res, 422, "Check the title correction.");
    const d = parsed.data;
    const changed = await transaction(pool, async (c) => {
      const current = await c.query(
        "SELECT * FROM fanreviewz.titles WHERE id=$1 AND merged_into IS NULL AND removed_at IS NULL FOR UPDATE",
        [req.params.id],
      );
      const t = current.rows[0];
      if (!t) return "missing";
      if (t.version !== d.version) return "stale";
      const next = await c.query(
        "UPDATE fanreviewz.titles SET name=COALESCE($1,name),release_year=CASE WHEN $2 THEN $3 ELSE release_year END,format=COALESCE($4,format),synopsis=COALESCE($5,synopsis),genres=COALESCE($6,genres),classifications=COALESCE($7,classifications),verification=CASE WHEN $8 THEN 'verified' ELSE verification END,version=version+1 WHERE id=$9 AND version=$10 RETURNING id,version,verification",
        [
          d.name ?? null,
          Object.hasOwn(d, "releaseYear"),
          d.releaseYear ?? null,
          d.format ?? null,
          d.synopsis ?? null,
          d.genres ?? null,
          d.classifications ?? null,
          d.approve,
          req.params.id,
          d.version,
        ],
      );
      await audit(
        c,
        req.session.uid!,
        "title",
        req.params.id,
        d.approve ? "approve_or_correct" : "correct",
        d.reason,
        {
          fields: Object.keys(d).filter(
            (k) => !["version", "reason"].includes(k),
          ),
        },
      );
      return next.rows[0];
    });
    if (changed === "missing") return fail(res, 404, "Title not found.");
    if (changed === "stale")
      return fail(res, 412, "Title changed. Refresh before saving.");
    res.set("ETag", `"v${changed.version}"`);
    return res.json({ data: changed });
  });
  router.patch("/admin/reviews/:id/status", async (req, res) => {
    if (!id.safeParse(req.params.id).success)
      return fail(res, 404, "Review not found.");
    const parsed = z
      .strictObject({
        state: z.enum(["active", "removed"]),
        version: z.number().int().positive(),
        reason: reasonText,
      })
      .safeParse(req.body);
    if (!parsed.success) return fail(res, 422, "Check the review decision.");
    const result = await transaction(pool, async (c) => {
      const q = await c.query(
        "UPDATE fanreviewz.reviews SET state=$1,removed_at=CASE WHEN $1='removed' THEN now() ELSE NULL END,version=version+1 WHERE id=$2 AND version=$3 RETURNING id",
        [parsed.data.state, req.params.id, parsed.data.version],
      );
      if (!q.rowCount) return false;
      await audit(
        c,
        req.session.uid!,
        "review",
        req.params.id,
        parsed.data.state,
        parsed.data.reason,
      );
      return true;
    });
    if (!result) return fail(res, 412, "Review changed or was not found.");
    return res.status(204).end();
  });
  router.get("/admin/reviews/:id", async (req, res) => {
    if (!id.safeParse(req.params.id).success)
      return fail(res, 404, "Review not found.");
    const result = await pool.query(
      "SELECT r.id,r.member_id,r.title_id,r.score::int AS score,r.body,r.spoiler,r.state,r.version,m.username,t.name AS title_name FROM fanreviewz.reviews r JOIN fanreviewz.members m ON m.id=r.member_id JOIN fanreviewz.titles t ON t.id=r.title_id WHERE r.id=$1",
      [req.params.id],
    );
    return result.rows[0]
      ? res.json({ data: result.rows[0] })
      : fail(res, 404, "Review not found.");
  });
  router.get("/admin/members/:id", async (req, res) => {
    if (!id.safeParse(req.params.id).success)
      return fail(res, 404, "Member not found.");
    const result = await pool.query(
      "SELECT m.id,m.username,m.bio,m.role,m.state,m.version,m.created_at,(SELECT count(*)::int FROM fanreviewz.reviews r WHERE r.member_id=m.id AND r.state='active') AS ratings,(SELECT count(*)::int FROM fanreviewz.reports r WHERE r.target_type='member' AND r.target_id=m.id AND r.state='open') AS open_reports FROM fanreviewz.members m WHERE m.id=$1",
      [req.params.id],
    );
    return result.rows[0]
      ? res.json({ data: result.rows[0] })
      : fail(res, 404, "Member not found.");
  });
  router.put("/admin/members/:id/status", async (req, res) => {
    if (!id.safeParse(req.params.id).success)
      return fail(res, 404, "Member not found.");
    const parsed = z
      .strictObject({
        state: z.enum(["active", "suspended"]),
        version: z.number().int().positive(),
        reason: reasonText,
      })
      .safeParse(req.body);
    if (!parsed.success) return fail(res, 422, "Check the account decision.");
    if (req.params.id === req.session.uid)
      return fail(res, 422, "You cannot suspend your own account.");
    const result = await transaction(pool, async (c) => {
      const locked = await c.query(
        "SELECT id,role,state FROM fanreviewz.members WHERE id=$1 AND version=$2 FOR UPDATE",
        [req.params.id, parsed.data.version],
      );
      const member = locked.rows[0];
      if (!member || member.role === "admin") return false;
      const updated = await c.query(
        "UPDATE fanreviewz.members SET state=$1,version=version+1 WHERE id=$2 RETURNING version",
        [parsed.data.state, req.params.id],
      );
      if (parsed.data.state === "suspended")
        await c.query("DELETE FROM fanreviewz.sessions WHERE sess->>'uid'=$1", [
          req.params.id,
        ]);
      await audit(
        c,
        req.session.uid!,
        "member",
        req.params.id,
        parsed.data.state,
        parsed.data.reason,
      );
      return updated.rows[0];
    });
    if (!result)
      return fail(res, 412, "Member changed or cannot be moderated.");
    res.set("ETag", `"v${result.version}"`);
    return res.status(204).end();
  });
  router.get("/admin/audit", async (req, res) => {
    const targetType =
      typeof req.query.targetType === "string" ? req.query.targetType : null;
    if (
      targetType &&
      !["review", "title", "member", "report", "merge"].includes(targetType)
    )
      return fail(res, 422, "Invalid audit filter.");
    const requestedPage = req.query.page ?? "1";
    if (typeof requestedPage !== "string" || !/^\d{1,7}$/.test(requestedPage))
      return fail(res, 422, "Invalid audit page.");
    const pageNumber = Number(requestedPage);
    if (pageNumber < 1 || pageNumber > 1_000_000)
      return fail(res, 422, "Invalid audit page.");
    const pageSize = 5;
    const count = await pool.query(
      "SELECT count(*)::int AS total FROM fanreviewz.moderation_actions WHERE ($1::text IS NULL OR target_type=$1)",
      [targetType],
    );
    const total = count.rows[0].total as number;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(pageNumber, totalPages);
    const result = await pool.query(
      "SELECT a.id,a.target_type,a.target_id,a.action,a.reason,a.details,a.created_at,m.username AS administrator FROM fanreviewz.moderation_actions a LEFT JOIN fanreviewz.members m ON m.id=a.actor_id WHERE ($1::text IS NULL OR a.target_type=$1) ORDER BY a.created_at DESC,a.id DESC LIMIT $2 OFFSET $3",
      [targetType, pageSize, (page - 1) * pageSize],
    );
    return res.json({
      data: result.rows,
      pagination: { page, pageSize, total, totalPages },
    });
  });
  router.delete("/admin/audit/:id", async (req, res) => {
    if (!id.safeParse(req.params.id).success)
      return fail(res, 404, "Audit record not found.");
    const parsed = z
      .strictObject({ confirmation: z.literal("DELETE AUDIT RECORD") })
      .safeParse(req.body);
    if (!parsed.success)
      return fail(res, 422, "Confirm this audit record deletion.");
    const deleted = await transaction(pool, async (c) => {
      const result = await c.query(
        "DELETE FROM fanreviewz.moderation_actions WHERE id=$1 RETURNING id",
        [req.params.id],
      );
      if (!result.rowCount) return false;
      await c.query(
        "INSERT INTO fanreviewz.audit_deletions(actor_id,kind,target_id,deleted_count) VALUES($1,'single',$2,1)",
        [req.session.uid, req.params.id],
      );
      return true;
    });
    return deleted
      ? res.status(204).end()
      : fail(res, 404, "Audit record not found.");
  });
  router.delete("/admin/audit", async (req, res) => {
    const parsed = z
      .strictObject({ confirmation: z.literal("DELETE ALL AUDIT RECORDS") })
      .safeParse(req.body);
    if (!parsed.success)
      return fail(res, 422, "Confirm deletion of all audit records.");
    const deletedCount = await transaction(pool, async (c) => {
      await c.query(
        "LOCK TABLE fanreviewz.moderation_actions IN ACCESS EXCLUSIVE MODE",
      );
      const result = await c.query("DELETE FROM fanreviewz.moderation_actions");
      const count = result.rowCount ?? 0;
      if (count > 0)
        await c.query(
          "INSERT INTO fanreviewz.audit_deletions(actor_id,kind,deleted_count) VALUES($1,'all',$2)",
          [req.session.uid, count],
        );
      return count;
    });
    return res.json({ data: { deletedCount } });
  });

  async function mergeSnapshot(
    sourceId: string,
    destinationId: string,
    db: Pool | PoolClient = pool,
  ) {
    const result = await db.query(
      "SELECT s.id AS source_id,s.version AS source_version,d.id AS destination_id,d.version AS destination_version,COALESCE(json_agg(json_build_object('memberId',sr.member_id::text,'sourceReviewId',sr.id::text,'destinationReviewId',dr.id::text) ORDER BY sr.id) FILTER(WHERE dr.id IS NOT NULL),'[]'::json) AS conflicts,(SELECT COALESCE(json_agg(json_build_array(r.id,r.version,r.state) ORDER BY r.id),'[]'::json) FROM fanreviewz.reviews r WHERE r.title_id=s.id) AS source_reviews,(SELECT COALESCE(json_agg(json_build_array(r.id,r.version,r.state) ORDER BY r.id),'[]'::json) FROM fanreviewz.reviews r WHERE r.title_id=d.id) AS destination_reviews,(SELECT COALESCE(json_agg(json_build_array(v.id,v.member_id,v.request_id,v.watched_on) ORDER BY v.id),'[]'::json) FROM fanreviewz.viewings v WHERE v.title_id=s.id) AS source_viewings,(SELECT COALESCE(json_agg(json_build_array(v.id,v.member_id,v.request_id,v.watched_on) ORDER BY v.id),'[]'::json) FROM fanreviewz.viewings v WHERE v.title_id=d.id) AS destination_viewings FROM fanreviewz.titles s JOIN fanreviewz.titles d ON d.id=$2 AND d.merged_into IS NULL AND d.removed_at IS NULL LEFT JOIN fanreviewz.reviews sr ON sr.title_id=s.id LEFT JOIN fanreviewz.reviews dr ON dr.title_id=d.id AND dr.member_id=sr.member_id WHERE s.id=$1 AND s.merged_into IS NULL AND s.removed_at IS NULL GROUP BY s.id,d.id",
      [sourceId, destinationId],
    );
    return result.rows[0] as
      | {
          source_id: string;
          source_version: number;
          destination_id: string;
          destination_version: number;
          conflicts: Array<{
            memberId: string;
            sourceReviewId: string;
            destinationReviewId: string;
          }>;
          source_reviews: unknown;
          destination_reviews: unknown;
          source_viewings: unknown;
          destination_viewings: unknown;
        }
      | undefined;
  }
  function mergeTag(
    snapshot: NonNullable<Awaited<ReturnType<typeof mergeSnapshot>>>,
  ) {
    return createHash("sha256")
      .update(
        JSON.stringify([
          snapshot.source_id,
          snapshot.source_version,
          snapshot.destination_id,
          snapshot.destination_version,
          snapshot.conflicts.map((c) => [
            c.memberId,
            c.sourceReviewId,
            c.destinationReviewId,
          ]),
          snapshot.source_reviews,
          snapshot.destination_reviews,
          snapshot.source_viewings,
          snapshot.destination_viewings,
        ]),
      )
      .digest("hex")
      .slice(0, 32);
  }
  router.post("/admin/merges/preview", async (req, res) => {
    const parsed = z
      .strictObject({ sourceId: id, destinationId: id })
      .safeParse(req.body);
    if (!parsed.success || parsed.data.sourceId === parsed.data.destinationId)
      return fail(res, 422, "Choose two different titles.");
    const snapshot = await mergeSnapshot(
      parsed.data.sourceId,
      parsed.data.destinationId,
    );
    if (!snapshot) return fail(res, 404, "One or both titles are unavailable.");
    const tag = mergeTag(snapshot);
    res.set("ETag", `"${tag}"`);
    return res.json({ data: snapshot });
  });
  router.post("/admin/merges", async (req, res) => {
    const parsed = z
      .strictObject({
        sourceId: id,
        destinationId: id,
        reason: reasonText,
        resolutions: z
          .array(
            z.strictObject({
              memberId: id,
              keep: z.enum(["source", "destination"]),
            }),
          )
          .max(500),
      })
      .safeParse(req.body);
    if (!parsed.success || parsed.data.sourceId === parsed.data.destinationId)
      return fail(res, 422, "Check the merge details.");
    const expected = req.get("If-Match")?.replace(/^"|"$/g, "");
    if (!expected)
      return fail(res, 428, "Preview this merge before applying it.");
    const result = await transaction(pool, async (c) => {
      const locked = await c.query(
        "SELECT id FROM fanreviewz.titles WHERE id=ANY($1::bigint[]) AND merged_into IS NULL AND removed_at IS NULL ORDER BY id FOR UPDATE",
        [[parsed.data.sourceId, parsed.data.destinationId]],
      );
      if (locked.rowCount !== 2) return "missing";
      await c.query(
        "SELECT id FROM fanreviewz.reviews WHERE title_id=ANY($1::bigint[]) ORDER BY id FOR UPDATE",
        [[parsed.data.sourceId, parsed.data.destinationId]],
      );
      await c.query(
        "SELECT id FROM fanreviewz.viewings WHERE title_id=ANY($1::bigint[]) ORDER BY id FOR UPDATE",
        [[parsed.data.sourceId, parsed.data.destinationId]],
      );
      const snapshot = await mergeSnapshot(
        parsed.data.sourceId,
        parsed.data.destinationId,
        c,
      );
      if (!snapshot || expected !== mergeTag(snapshot)) return "stale";
      const wanted = new Map(
        parsed.data.resolutions.map((r) => [r.memberId, r.keep]),
      );
      const conflicts = snapshot.conflicts;
      if (
        wanted.size !== parsed.data.resolutions.length ||
        conflicts.some((c) => !wanted.has(c.memberId)) ||
        parsed.data.resolutions.some(
          (r) => !conflicts.some((c) => c.memberId === r.memberId),
        )
      )
        return "conflicts";
      for (const conflict of conflicts) {
        const keep =
          wanted.get(conflict.memberId) === "source"
            ? conflict.sourceReviewId
            : conflict.destinationReviewId;
        const discard =
          keep === conflict.sourceReviewId
            ? conflict.destinationReviewId
            : conflict.sourceReviewId;
        await c.query(
          "UPDATE fanreviewz.review_aliases SET review_id=$1 WHERE review_id=$2",
          [keep, discard],
        );
        await c.query(
          "INSERT INTO fanreviewz.review_aliases(old_id,review_id) VALUES($1,$2)",
          [discard, keep],
        );
        await c.query("DELETE FROM fanreviewz.reviews WHERE id=$1", [discard]);
      }
      await c.query(
        "UPDATE fanreviewz.reviews SET title_id=$1,version=version+1 WHERE title_id=$2",
        [parsed.data.destinationId, parsed.data.sourceId],
      );
      await c.query(
        "INSERT INTO fanreviewz.activity(member_id,title_id,kind,occurred_at) SELECT member_id,$1,kind,occurred_at FROM fanreviewz.activity WHERE title_id=$2 ON CONFLICT(member_id,title_id,kind) DO NOTHING",
        [parsed.data.destinationId, parsed.data.sourceId],
      );
      await c.query("DELETE FROM fanreviewz.activity WHERE title_id=$1", [
        parsed.data.sourceId,
      ]);
      await c.query(
        "UPDATE fanreviewz.viewings SET title_id=$1 WHERE title_id=$2 AND NOT EXISTS (SELECT 1 FROM fanreviewz.viewings d WHERE d.member_id=viewings.member_id AND d.request_id=viewings.request_id AND d.title_id=$1)",
        [parsed.data.destinationId, parsed.data.sourceId],
      );
      await c.query("DELETE FROM fanreviewz.viewings WHERE title_id=$1", [
        parsed.data.sourceId,
      ]);
      await c.query(
        "DELETE FROM fanreviewz.external_titles e WHERE e.title_id=$1 AND EXISTS (SELECT 1 FROM fanreviewz.external_titles d WHERE d.title_id=$2 AND d.provider=e.provider AND d.media_type=e.media_type AND d.external_id=e.external_id)",
        [parsed.data.sourceId, parsed.data.destinationId],
      );
      await c.query(
        "UPDATE fanreviewz.external_titles SET title_id=$1 WHERE title_id=$2",
        [parsed.data.destinationId, parsed.data.sourceId],
      );
      await c.query(
        "UPDATE fanreviewz.reports SET target_id=$1,version=version+1 WHERE target_type='title' AND target_id=$2",
        [parsed.data.destinationId, parsed.data.sourceId],
      );
      await c.query(
        "UPDATE fanreviewz.titles SET merged_into=$1,version=version+1 WHERE merged_into=$2",
        [parsed.data.destinationId, parsed.data.sourceId],
      );
      await c.query(
        "UPDATE fanreviewz.titles SET merged_into=$1,version=version+1 WHERE id=$2",
        [parsed.data.destinationId, parsed.data.sourceId],
      );
      await audit(
        c,
        req.session.uid!,
        "merge",
        parsed.data.sourceId,
        "merge",
        parsed.data.reason,
        {
          destinationId: parsed.data.destinationId,
          conflicts: parsed.data.resolutions,
        },
      );
      return "ok";
    });
    if (result === "missing")
      return fail(res, 404, "One or both titles are unavailable.");
    if (result === "stale")
      return fail(res, 412, "Titles or ratings changed. Preview again.");
    if (result === "conflicts")
      return fail(
        res,
        409,
        "Resolve every conflicting member rating in the preview.",
      );
    return res.json({ data: { canonicalTitleId: parsed.data.destinationId } });
  });
  return router;
}
