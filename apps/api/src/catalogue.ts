import { Router } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import multer from "multer";
import sharp from "sharp";
import { v2 as cloudinary } from "cloudinary";
import { randomUUID } from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { sharedRateStore } from "./rate-store.js";

const titleSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  releaseYear: z.number().int().min(1888).max(2100).nullable(),
  format: z.enum(["movie", "series"]),
  classifications: z
    .array(z.enum(["anime", "documentary", "animation"]))
    .max(3)
    .refine((a) => new Set(a).size === a.length),
  genres: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
  synopsis: z.string().trim().max(2000),
  confirmDistinct: z.boolean().default(false),
});

export function catalogue(pool: Pool) {
  const router = Router();
  const submissions = rateLimit({
    windowMs: 3600000,
    limit: 10,
    store: sharedRateStore(pool, "title-submissions", 3600000),
    keyGenerator: (req) => req.session.uid || "anonymous",
    message: {
      error: { message: "Submission limit reached. Try again later." },
    },
  });
  const uploads = rateLimit({
    windowMs: 3600000,
    limit: 10,
    store: sharedRateStore(pool, "poster-uploads", 3600000),
    keyGenerator: (req) => req.session.uid || "anonymous",
    message: { error: { message: "Upload limit reached. Try again later." } },
  });
  router.use((req, res, next) =>
    req.method === "POST" &&
    (req.path === "/titles" || req.path === "/titles/import") &&
    req.session.uid
      ? submissions(req, res, next)
      : next(),
  );
  router.use("/titles/:id/poster", (req, res, next) =>
    req.method === "POST" && req.session.uid ? uploads(req, res, next) : next(),
  );
  router.get("/catalogue/tmdb", async (req, res) => {
    if (!req.session.uid || !res.locals.member)
      return res.status(401).json({ error: { message: "Sign in first." } });
    const query =
      typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
    if (!query)
      return res.status(422).json({ error: { message: "Enter a title." } });
    if (!process.env.TMDB_READ_TOKEN)
      return res
        .status(503)
        .json({ error: { message: "TMDB search is not configured yet." } });
    try {
      const response = await fetch(
        `https://api.themoviedb.org/3/search/multi?query=${encodeURIComponent(query)}`,
        {
          headers: { Authorization: `Bearer ${process.env.TMDB_READ_TOKEN}` },
          signal: AbortSignal.timeout(8000),
        },
      );
      if (!response.ok) throw new Error("provider error");
      const data = (await response.json()) as {
        results: Array<{
          id: number;
          media_type: string;
          title?: string;
          name?: string;
          release_date?: string;
          first_air_date?: string;
          poster_path?: string;
        }>;
      };
      return res.json({
        data: data.results
          .filter((t) => t.media_type === "movie" || t.media_type === "tv")
          .slice(0, 20)
          .map((t) => ({
            id: t.id,
            mediaType: t.media_type,
            name: t.title || t.name,
            year: (t.release_date || t.first_air_date || "").slice(0, 4),
            poster:
              t.poster_path && /^\/[a-zA-Z0-9_.-]+$/.test(t.poster_path)
                ? `https://image.tmdb.org/t/p/w92${t.poster_path}`
                : null,
          })),
      });
    } catch {
      return res.status(503).json({
        error: {
          message: "TMDB is unavailable. You can add a title manually.",
        },
      });
    }
  });
  router.post("/titles/import", async (req, res) => {
    if (!req.session.uid || !res.locals.member)
      return res.status(401).json({ error: { message: "Sign in first." } });
    const parsed = z
      .strictObject({
        id: z.number().int().positive(),
        mediaType: z.enum(["movie", "tv"]),
        confirmDistinct: z.boolean().default(false),
      })
      .safeParse(req.body);
    if (!parsed.success)
      return res.status(422).json({ error: { message: "Invalid title." } });
    if (!process.env.TMDB_READ_TOKEN)
      return res
        .status(503)
        .json({ error: { message: "TMDB is not configured yet." } });
    const { id, mediaType } = parsed.data;
    try {
      const response = await fetch(
        `https://api.themoviedb.org/3/${mediaType}/${id}`,
        {
          headers: { Authorization: `Bearer ${process.env.TMDB_READ_TOKEN}` },
          signal: AbortSignal.timeout(8000),
        },
      );
      if (!response.ok) throw new Error("provider error");
      const t = (await response.json()) as {
        title?: string;
        name?: string;
        overview?: string;
        release_date?: string;
        first_air_date?: string;
        poster_path?: string;
        status?: string;
        genres?: Array<{ id: number; name?: string }>;
        origin_country?: string[];
        original_language?: string;
      };
      const name = (t.title || t.name || "").slice(0, 200);
      if (!name.trim()) throw new Error("missing title");
      const year = Number(
        (t.release_date || t.first_air_date || "").slice(0, 4),
      );
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
          `tmdb:${mediaType}:${id}`,
        ]);
        const existing = await client.query(
          "SELECT title_id FROM fanreviewz.external_titles WHERE provider='tmdb' AND media_type=$1 AND external_id=$2",
          [mediaType, String(id)],
        );
        if (existing.rowCount) {
          await client.query("COMMIT");
          return res.json({ data: { id: existing.rows[0].title_id } });
        }
        await client.query(
          "SELECT pg_advisory_xact_lock(hashtext(regexp_replace(lower(trim($1)), '[^[:alnum:]]+', '', 'g') || ':' || $2))",
          [name, mediaType === "tv" ? "series" : "movie"],
        );
        const matches = await client.query(
          "SELECT id, name, release_year, format FROM fanreviewz.titles WHERE regexp_replace(lower(trim(name)), '[^[:alnum:]]+', '', 'g') = regexp_replace(lower(trim($1)), '[^[:alnum:]]+', '', 'g') AND format=$2 AND release_year=$3 AND merged_into IS NULL AND removed_at IS NULL LIMIT 10",
          [
            name,
            mediaType === "tv" ? "series" : "movie",
            year >= 1888 && year <= 2100 ? year : null,
          ],
        );
        if (matches.rowCount) {
          await client.query("ROLLBACK");
          return res.status(409).json({
            error: {
              message:
                "This title and release year are already in FanReviewz. Open the existing title instead.",
              matches: matches.rows,
            },
          });
        }
        const genres = t.genres ?? [];
        const classifications = [
          ...(genres.some((g) => g.id === 16) ? ["animation"] : []),
          ...(genres.some((g) => g.id === 16) &&
          (t.original_language === "ja" || t.origin_country?.includes("JP"))
            ? ["anime"]
            : []),
          ...(genres.some((g) => g.id === 99) ? ["documentary"] : []),
        ];
        const poster =
          t.poster_path && /^\/[a-zA-Z0-9_.-]+$/.test(t.poster_path)
            ? `https://image.tmdb.org/t/p/w500${t.poster_path}`
            : null;
        const added = await client.query(
          "INSERT INTO fanreviewz.titles(name,release_year,format,synopsis,poster_url,verification,submitted_by,classifications,production_status,genres) VALUES($1,$2,$3,$4,$5,'verified',$6,$7,$8,$9) RETURNING id",
          [
            name,
            year >= 1888 && year <= 2100 ? year : null,
            mediaType === "tv" ? "series" : "movie",
            (t.overview || "").slice(0, 2000),
            poster,
            req.session.uid,
            classifications,
            t.status?.slice(0, 100) || null,
            genres
              .map((g) => g.name?.trim())
              .filter((g): g is string => !!g)
              .map((g) => g.slice(0, 40))
              .slice(0, 10),
          ],
        );
        await client.query(
          "INSERT INTO fanreviewz.external_titles VALUES('tmdb',$1,$2,$3)",
          [mediaType, String(id), added.rows[0].id],
        );
        await client.query("SELECT pg_notify('fanreviewz_title_updates','created')");
        await client.query("COMMIT");
        return res.status(201).json({ data: added.rows[0] });
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
    } catch {
      return res.status(503).json({
        error: { message: "Could not import this title. Try again." },
      });
    }
  });
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  });
  router.post(
    "/titles/:id/poster",
    (req, res, next) => {
      if (!req.session.uid || !res.locals.member)
        return res.status(401).json({ error: { message: "Sign in first." } });
      return next();
    },
    (req, res, next) =>
      upload.single("poster")(req, res, (error) => {
        if (error)
          return res.status(400).json({
            error: { message: "Choose one image no larger than 5 MB." },
          });
        return next();
      }),
    async (req, res) => {
      if (!req.session.uid || !res.locals.member)
        return res.status(401).json({ error: { message: "Sign in first." } });
      if (
        typeof req.params.id !== "string" ||
        !/^\d{1,18}$/.test(req.params.id) ||
        !req.file
      )
        return res
          .status(422)
          .json({ error: { message: "Choose a poster image." } });
      if (!process.env.CLOUDINARY_URL)
        return res.status(503).json({
          error: { message: "Poster uploads are not configured yet." },
        });
      const owned = await pool.query(
        "SELECT id FROM fanreviewz.titles WHERE id=$1 AND submitted_by=$2 AND poster_url IS NULL",
        [req.params.id, req.session.uid],
      );
      if (!owned.rowCount)
        return res
          .status(404)
          .json({ error: { message: "Title unavailable." } });
      try {
        const image = sharp(req.file.buffer, {
          limitInputPixels: 20000000,
          animated: true,
        });
        const meta = await image.metadata();
        if (
          !["jpeg", "png", "webp"].includes(meta.format || "") ||
          (meta.pages || 1) > 1
        )
          return res.status(415).json({
            error: { message: "Use a non-animated JPEG, PNG or WebP image." },
          });
        const encoded = await image
          .rotate()
          .resize({
            width: 2000,
            height: 2000,
            fit: "inside",
            withoutEnlargement: true,
          })
          .webp()
          .toBuffer();
        const publicId = `fanreviewz/${randomUUID()}`;
        const result = await new Promise<{ secure_url: string }>(
          (resolve, reject) => {
            const stream = cloudinary.uploader.upload_stream(
              {
                public_id: publicId,
                asset_folder: "fanreviewz",
                resource_type: "image",
              },
              (error, value) =>
                error || !value ? reject(error) : resolve(value),
            );
            stream.end(encoded);
          },
        );
        const updated = await pool.query(
          "UPDATE fanreviewz.titles SET poster_url=$1 WHERE id=$2 AND submitted_by=$3 AND poster_url IS NULL",
          [result.secure_url, req.params.id, req.session.uid],
        );
        if (!updated.rowCount) {
          await cloudinary.uploader.destroy(publicId);
          return res.status(409).json({
            error: { message: "Title changed. Refresh and try again." },
          });
        }
        void pool.query("SELECT pg_notify('fanreviewz_title_updates','poster')").catch(() =>
          console.error("Could not announce poster update"),
        );
        return res.status(201).json({ data: { url: result.secure_url } });
      } catch (error) {
        const providerStatus =
          typeof error === "object" && error !== null && "http_code" in error
            ? error.http_code
            : undefined;
        console.error("Poster upload failed", {
          titleId: req.params.id,
          errorType: error instanceof Error ? error.name : "unknown",
          providerStatus,
        });
        return res.status(422).json({
          error: {
            message:
              typeof providerStatus === "number"
                ? `Cloudinary rejected the poster (HTTP ${providerStatus}). Check the image and upload permissions, then try again.`
                : "The image could not be processed or sent to Cloudinary. Use a non-animated JPEG, PNG or WebP under 5 MB and try again.",
          },
        });
      }
    },
  );
  router.get("/titles", async (req, res) => {
    const rawPage = req.query.page ?? "1";
    if (
      typeof rawPage !== "string" ||
      !/^\d{1,6}$/.test(rawPage) ||
      Number(rawPage) < 1
    )
      return res
        .status(422)
        .json({ error: { message: "Invalid catalogue page." } });
    const page = Number(rawPage);
    const q =
      typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
    const escaped = q.replace(/[\\%_]/g, "\\$&");
    const category =
      typeof req.query.category === "string" ? req.query.category : "all";
    if (
      !["all", "movie", "series", "anime", "documentary", "animation"].includes(
        category,
      )
    )
      return res.status(422).json({ error: { message: "Invalid category." } });
    const filters = z
      .object({
        sort: z
          .enum(["recent", "highest", "mostRated", "mostReviewed"])
          .default("recent"),
        year: z.coerce.number().int().min(1888).max(2100).optional(),
        genre: z.string().trim().min(1).max(40).optional(),
        minScore: z.coerce.number().min(0).max(100).optional(),
      })
      .safeParse(req.query);
    if (!filters.success)
      return res
        .status(422)
        .json({ error: { message: "Invalid discovery filters." } });
    const f = filters.data;
    const ordering = {
      recent: "t.created_at DESC,t.id ASC",
      highest:
        "(s.score_sum + 50 * platform.mean) / (s.rating_count + 50) DESC,s.rating_count DESC,t.id ASC",
      mostRated: "s.rating_count DESC,t.id ASC",
      mostReviewed: "s.written_count DESC,t.id ASC",
    }[f.sort];
    const result = await pool.query(
      `WITH platform AS (SELECT avg(r.score) AS mean FROM fanreviewz.reviews r JOIN fanreviewz.members m ON m.id=r.member_id AND m.state='active' JOIN fanreviewz.titles t ON t.id=r.title_id AND t.verification='verified' AND t.merged_into IS NULL AND t.removed_at IS NULL WHERE r.state='active') SELECT t.id,t.name,t.release_year,t.format,t.classifications,t.genres,t.synopsis,t.poster_url,t.verification,t.production_status,s.average_score::float8,s.rating_count,s.written_count FROM fanreviewz.titles t CROSS JOIN platform CROSS JOIN LATERAL (SELECT avg(r.score) AS average_score,coalesce(sum(r.score),0) AS score_sum,count(*)::integer AS rating_count,count(r.body)::integer AS written_count FROM fanreviewz.reviews r JOIN fanreviewz.members m ON m.id=r.member_id AND m.state='active' WHERE r.title_id=t.id AND r.state='active') s WHERE t.name ILIKE $1 ESCAPE '\\' AND ($2='all' OR t.format=$2 OR $2=ANY(t.classifications)) AND t.merged_into IS NULL AND t.removed_at IS NULL AND ($3::int IS NULL OR t.release_year=$3) AND ($4::text IS NULL OR EXISTS (SELECT 1 FROM unnest(t.genres) g WHERE lower(g)=lower($4))) AND ($5::numeric IS NULL OR s.average_score >= $5) AND ($6='recent' OR t.verification='verified') AND ($6<>'highest' OR (s.rating_count>=10 AND platform.mean IS NOT NULL)) AND ($6<>'mostRated' OR s.rating_count>0) AND ($6<>'mostReviewed' OR s.written_count>0) ORDER BY ${ordering} LIMIT 19 OFFSET $7`,
      [
        `%${escaped}%`,
        category,
        f.year ?? null,
        f.genre ?? null,
        f.minScore ?? null,
        f.sort,
        (page - 1) * 18,
      ],
    );
    return res.json({
      data: result.rows.slice(0, 18),
      page,
      nextPage: result.rows.length > 18 ? page + 1 : null,
    });
  });
  router.get("/members/:id/titles", async (req, res) => {
    if (!/^\d{1,18}$/.test(req.params.id))
      return res
        .status(404)
        .json({ error: { message: "Profile unavailable." } });
    const rawPage = req.query.page ?? "1";
    if (
      typeof rawPage !== "string" ||
      !/^\d{1,6}$/.test(rawPage) ||
      Number(rawPage) < 1
    )
      return res.status(422).json({ error: { message: "Invalid page." } });
    const page = Number(rawPage);
    const owner = String(req.session.uid || "") === req.params.id;
    const result = await pool.query(
      `SELECT t.id,t.name,t.release_year,t.format,t.classifications,t.synopsis,t.poster_url,
              t.verification,t.version,t.created_at,
              true AS can_edit,
              true AS can_delete
       FROM fanreviewz.titles t
       JOIN fanreviewz.members m ON m.id=t.submitted_by AND m.state='active'
       WHERE t.submitted_by=$1 AND t.merged_into IS NULL AND t.removed_at IS NULL
       ORDER BY t.created_at DESC,t.id DESC LIMIT 7 OFFSET $2`,
      [req.params.id, (page - 1) * 6],
    );
    return res.json({
      data: result.rows.slice(0, 6).map((title) => ({
        ...title,
        can_edit: owner && title.can_edit,
        can_delete: owner && title.can_delete,
      })),
      nextPage: result.rows.length > 6 ? page + 1 : null,
    });
  });
  router.get("/titles/:id", async (req, res) => {
    if (!/^\d{1,18}$/.test(req.params.id))
      return res.status(404).json({ error: { message: "Title not found." } });
    const result = await pool.query(
      "SELECT t.id,t.version,t.name,t.release_year,t.format,t.classifications,t.genres,t.synopsis,t.poster_url,t.verification,t.production_status,t.submitted_by,u.username AS uploader_name,s.average_score,s.rating_count,s.written_count FROM fanreviewz.titles t LEFT JOIN fanreviewz.members u ON u.id=t.submitted_by AND u.state='active' LEFT JOIN LATERAL (SELECT avg(r.score)::float8 AS average_score,count(*)::integer AS rating_count,count(r.body)::integer AS written_count FROM fanreviewz.reviews r JOIN fanreviewz.members m ON m.id=r.member_id AND m.state='active' WHERE r.title_id=t.id AND r.state='active') s ON true WHERE t.id=COALESCE((SELECT merged_into FROM fanreviewz.titles WHERE id=$1),$1) AND t.merged_into IS NULL AND t.removed_at IS NULL",
      [req.params.id],
    );
    if (!result.rows[0])
      return res.status(404).json({ error: { message: "Title not found." } });
    const title = result.rows[0];
    const { submitted_by, ...publicTitle } = title;
    const isUploader = Boolean(req.session.uid) && String(req.session.uid) === String(submitted_by);
    return res.json({
      data: {
        ...publicTitle,
        uploader_id: title.uploader_name ? submitted_by : null,
        posted_by_you: isUploader,
        can_edit_title: isUploader,
        can_upload_poster:
          isUploader && !title.poster_url,
      },
    });
  });
  router.get("/titles/:id/seasons", async (req, res) => {
    if (!/^\d{1,18}$/.test(req.params.id))
      return res.status(404).json({ error: { message: "Title not found." } });
    const result = await pool.query(
      "SELECT t.format, e.external_id FROM fanreviewz.titles t LEFT JOIN fanreviewz.external_titles e ON e.title_id=t.id AND e.provider='tmdb' AND e.media_type='tv' WHERE t.id=$1",
      [req.params.id],
    );
    if (!result.rows[0])
      return res.status(404).json({ error: { message: "Title not found." } });
    const title = result.rows[0];
    if (title.format !== "series" || !title.external_id)
      return res.json({ data: [] });
    if (!process.env.TMDB_READ_TOKEN)
      return res.status(503).json({
        error: { message: "Series information is temporarily unavailable." },
      });
    try {
      const response = await fetch(
        `https://api.themoviedb.org/3/tv/${encodeURIComponent(title.external_id)}`,
        {
          headers: { Authorization: `Bearer ${process.env.TMDB_READ_TOKEN}` },
          signal: AbortSignal.timeout(8000),
        },
      );
      if (!response.ok) throw Error("provider unavailable");
      const data = (await response.json()) as {
        seasons?: Array<{
          season_number: number;
          name: string;
          episode_count: number;
        }>;
      };
      return res.json({
        data: (data.seasons ?? []).map((s) => ({
          number: s.season_number,
          name: s.name,
          episodeCount: s.episode_count,
        })),
      });
    } catch {
      return res.status(503).json({
        error: { message: "Series information is temporarily unavailable." },
      });
    }
  });
  router.get("/titles/:id/seasons/:number/episodes", async (req, res) => {
    if (
      !/^\d{1,18}$/.test(req.params.id) ||
      !/^\d{1,4}$/.test(req.params.number)
    )
      return res.status(404).json({ error: { message: "Season not found." } });
    const result = await pool.query(
      "SELECT e.external_id FROM fanreviewz.titles t JOIN fanreviewz.external_titles e ON e.title_id=t.id AND e.provider='tmdb' AND e.media_type='tv' WHERE t.id=$1 AND t.format='series'",
      [req.params.id],
    );
    if (!result.rows[0])
      return res.status(404).json({ error: { message: "Season not found." } });
    if (!process.env.TMDB_READ_TOKEN)
      return res.status(503).json({
        error: { message: "Episode information is temporarily unavailable." },
      });
    try {
      const response = await fetch(
        `https://api.themoviedb.org/3/tv/${encodeURIComponent(result.rows[0].external_id)}/season/${req.params.number}`,
        {
          headers: { Authorization: `Bearer ${process.env.TMDB_READ_TOKEN}` },
          signal: AbortSignal.timeout(8000),
        },
      );
      if (!response.ok) throw Error("provider unavailable");
      const data = (await response.json()) as {
        episodes?: Array<{
          episode_number: number;
          name: string;
          air_date?: string;
        }>;
      };
      return res.json({
        data: (data.episodes ?? []).map((e) => ({
          number: e.episode_number,
          name: e.name,
          airDate: e.air_date || null,
        })),
      });
    } catch {
      return res.status(503).json({
        error: { message: "Episode information is temporarily unavailable." },
      });
    }
  });
  router.patch("/titles/:id", async (req, res) => {
    if (!req.session.uid || !res.locals.member)
      return res.status(401).json({ error: { message: "Sign in first." } });
    if (!/^\d{1,18}$/.test(req.params.id))
      return res.status(404).json({ error: { message: "Title not found." } });
    const parsed = z
      .strictObject({
        version: z.number().int().positive(),
        name: z.string().trim().min(1).max(200),
        releaseYear: z.number().int().min(1888).max(2100).nullable(),
        format: z.enum(["movie", "series"]),
        classifications: z
          .array(z.enum(["anime", "documentary", "animation"]))
          .max(3)
          .refine((values) => new Set(values).size === values.length),
        synopsis: z.string().trim().max(2000),
      })
      .safeParse(req.body);
    if (!parsed.success)
      return res
        .status(422)
        .json({ error: { message: "Check the title details." } });
    const d = parsed.data;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const current = await client.query(
        `SELECT t.version,t.verification
         FROM fanreviewz.titles t WHERE t.id=$1 AND t.submitted_by=$2 AND t.merged_into IS NULL AND t.removed_at IS NULL FOR UPDATE`,
        [req.params.id, req.session.uid],
      );
      const title = current.rows[0];
      if (!title) {
        await client.query("ROLLBACK");
        return res
          .status(404)
          .json({ error: { message: "Title not found among your uploads." } });
      }
      if (title.version !== d.version) {
        await client.query("ROLLBACK");
        return res.status(412).json({
          error: { message: "Title changed. Refresh before saving." },
        });
      }
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtext(regexp_replace(lower(trim($1)), '[^[:alnum:]]+', '', 'g') || ':' || $2))",
        [d.name, d.format],
      );
      const duplicate = await client.query(
        "SELECT id FROM fanreviewz.titles WHERE id<>$4 AND regexp_replace(lower(trim(name)), '[^[:alnum:]]+', '', 'g')=regexp_replace(lower(trim($1)), '[^[:alnum:]]+', '', 'g') AND format=$2 AND release_year=$3 AND merged_into IS NULL AND removed_at IS NULL LIMIT 1",
        [d.name, d.format, d.releaseYear, req.params.id],
      );
      if (duplicate.rowCount) {
        await client.query("ROLLBACK");
        return res.status(409).json({
          error: {
            message: "That title and year are already in FanReviewz.",
          },
        });
      }
      const updated = await client.query(
        "UPDATE fanreviewz.titles SET name=$1,release_year=$2,format=$3,classifications=$4,synopsis=$5,verification='unverified',version=version+1 WHERE id=$6 RETURNING version",
        [
          d.name,
          d.releaseYear,
          d.format,
          d.classifications,
          d.synopsis,
          req.params.id,
        ],
      );
      await client.query("COMMIT");
      return res.json({
        data: { id: req.params.id, version: updated.rows[0].version },
      });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });
  router.delete("/titles/:id", async (req, res) => {
    if (!req.session.uid || !res.locals.member)
      return res.status(401).json({ error: { message: "Sign in first." } });
    if (!/^\d{1,18}$/.test(req.params.id))
      return res.status(404).json({ error: { message: "Title not found." } });
    const parsed = z
      .strictObject({ version: z.number().int().positive() })
      .safeParse(req.body);
    if (!parsed.success)
      return res
        .status(422)
        .json({ error: { message: "Refresh this title before deleting it." } });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const current = await client.query(
        `SELECT t.version
         FROM fanreviewz.titles t WHERE t.id=$1 AND t.submitted_by=$2 AND t.merged_into IS NULL AND t.removed_at IS NULL FOR UPDATE`,
        [req.params.id, req.session.uid],
      );
      const title = current.rows[0];
      if (!title) {
        await client.query("ROLLBACK");
        return res
          .status(404)
          .json({ error: { message: "Title not found among your uploads." } });
      }
      if (title.version !== parsed.data.version) {
        await client.query("ROLLBACK");
        return res.status(412).json({
          error: { message: "Title changed. Refresh before deleting." },
        });
      }
      await client.query(
        "DELETE FROM fanreviewz.external_titles WHERE title_id=$1",
        [req.params.id],
      );
      await client.query(
        "UPDATE fanreviewz.titles SET removed_at=now(),version=version+1 WHERE id=$1",
        [req.params.id],
      );
      await client.query(
        "UPDATE fanreviewz.reports SET state='resolved',resolution='title_removed_by_owner',resolved_at=now(),version=version+1 WHERE target_type='title' AND target_id=$1 AND state='open'",
        [req.params.id],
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
  router.post("/titles", async (req, res) => {
    if (!req.session.uid || !res.locals.member)
      return res
        .status(401)
        .json({ error: { message: "Sign in to add a title." } });
    const parsed = titleSchema.safeParse(req.body);
    if (!parsed.success)
      return res
        .status(422)
        .json({ error: { message: "Check the title details." } });
    const t = parsed.data;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtext(regexp_replace(lower(trim($1)), '[^[:alnum:]]+', '', 'g') || ':' || $2))",
        [t.name, t.format],
      );
      const matches = await client.query(
        "SELECT id, name, release_year, format FROM fanreviewz.titles WHERE regexp_replace(lower(trim(name)), '[^[:alnum:]]+', '', 'g') = regexp_replace(lower(trim($1)), '[^[:alnum:]]+', '', 'g') AND format=$2 AND release_year=$3 AND merged_into IS NULL AND removed_at IS NULL LIMIT 10",
        [t.name, t.format, t.releaseYear],
      );
      if (matches.rowCount) {
        await client.query("ROLLBACK");
        return res.status(409).json({
          error: {
            message:
              "This title and release year are already in FanReviewz. Open the existing title instead.",
            matches: matches.rows,
          },
        });
      }
      const result = await client.query(
        "INSERT INTO fanreviewz.titles(name, release_year, format, classifications, synopsis, submitted_by, genres) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id",
        [
          t.name,
          t.releaseYear,
          t.format,
          t.classifications,
          t.synopsis,
          req.session.uid,
          t.genres,
        ],
      );
      await client.query("SELECT pg_notify('fanreviewz_title_updates','created')");
      await client.query("COMMIT");
      return res.status(201).json({ data: result.rows[0] });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });
  return router;
}
