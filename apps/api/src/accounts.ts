import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import session from "express-session";
import connect from "connect-pg-simple";
import passport from "passport";
import { Strategy as Local } from "passport-local";
import { Strategy as Google, type Profile } from "passport-google-oauth20";
import { rateLimit } from "express-rate-limit";
import { sharedRateStore } from "./rate-store.js";
import { randomBytes, createHash } from "node:crypto";
import bcrypt from "bcrypt";
import { passwordPolicy, hashPassword, verifyPassword } from "./passwords.js";
import { z } from "zod";
import type { Pool, PoolClient } from "pg";
import { deliver } from "./mail.js";
import express from "express";
import multer from "multer";
import sharp from "sharp";
import { v2 as cloudinary } from "cloudinary";

type Identity = { email: string; subject: string };
declare module "express-session" {
  interface SessionData {
    uid?: string;
    version?: number;
    born: number;
    proof?: number;
    csrf: string;
    pending?: Identity;
    intent?: "login" | "link" | "confirm";
    started?: number;
  }
}
const random = () => randomBytes(32).toString("hex");
const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const email = z.string().trim().toLowerCase().email().max(254);
const username = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_ ]{3,30}$/);
const password = passwordPolicy;
const token = z.string().regex(/^[a-f0-9]{64}$/);
const fail = (res: Response, status: number, message: string) =>
  res.status(status).json({ error: { message } });
const rotate = (req: Request) =>
  new Promise<void>((resolve, reject) =>
    req.session.regenerate((e) => (e ? reject(e) : resolve())),
  );
const dummy = bcrypt.hashSync(random(), 12);
export function accounts(pool: Pool, port: number) {
  const router = Router(),
    auth = new passport.Passport();
  const production = process.env.NODE_ENV === "production";
  const origin =
    (process.env.TEST_MAIL_DIR
      ? undefined
      : process.env.APP_ORIGIN || (production ? process.env.RENDER_EXTERNAL_URL : undefined)) ||
    "http://127.0.0.1:" + port;
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32)
    throw Error(
      "Set SESSION_SECRET to a random value of at least 32 characters",
    );
  if (
    production &&
    (!origin.startsWith("https://") ||
      !(process.env.SMTP_URL || process.env.BREVO_API_KEY) ||
      !process.env.MAIL_FROM)
  )
    throw Error("Configure HTTPS APP_ORIGIN and SMTP or Brevo API email delivery");
  const origins = production
    ? [origin]
    : [
        origin,
        "http://localhost:" + port,
        "http://127.0.0.1:5173",
        "http://localhost:5173",
      ];
  const cookie = production ? "__Host-fanreviewz" : "fr.local." + port;
  const google = !!(
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
  );
  async function transaction<T>(fn: (c: PoolClient) => Promise<T>) {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      const result = await fn(c);
      await c.query("COMMIT");
      return result;
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
  async function login(req: Request, user: { id: string; version: number }) {
    await rotate(req);
    Object.assign(req.session, {
      uid: user.id,
      version: user.version,
      born: Date.now(),
      proof: Date.now(),
      csrf: random(),
    });
  }
  async function logout(req: Request, res: Response) {
    await new Promise<void>((resolve, reject) =>
      req.session.destroy((e) => (e ? reject(e) : resolve())),
    );
    res.clearCookie(cookie, { path: "/" });
  }
  auth.use(
    new Local({ usernameField: "email" }, async (address, pass, done) => {
      try {
        const {
          rows: [user],
        } = await pool.query(
          "SELECT m.id,m.version,m.state,i.password_hash FROM fanreviewz.members m JOIN fanreviewz.identities i ON m.id=i.member_id WHERE provider='local' AND email=$1",
          [address],
        );
        const ok = await verifyPassword(pass, user?.password_hash ?? dummy);
        done(null, ok && user?.state === "active" ? user : false);
      } catch (e) {
        done(e);
      }
    }),
  );
  router.use(
    express.urlencoded({ extended: false, limit: "2kb" }),
    express.json({ limit: "64kb" }),
    session({
      secret,
      name: cookie,
      resave: false,
      saveUninitialized: false,
      rolling: true,
      store: new (connect(session))({
        pool,
        schemaName: "fanreviewz",
        tableName: "sessions",
      }),
      cookie: {
        httpOnly: true,
        secure: production,
        sameSite: "lax",
        maxAge: 1800000,
      },
    }),
    auth.initialize(),
  );
  router.use(async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    const s = req.session;
    if (!s.born) {
      s.born = Date.now();
      s.csrf = random();
    }
    if (Date.now() - s.born > (s.uid ? 604800000 : 900000)) {
      await logout(req, res);
      return fail(res, 401, "Session expired. Refresh to continue.");
    }
    if (
      req.method !== "GET" &&
      req.method !== "HEAD" &&
      (!origins.includes(req.get("origin") || "") ||
        !s.csrf ||
        (req.get("x-csrf-token") ?? req.body?.csrf) !== s.csrf)
    )
      return fail(res, 403, "Refresh the page and try again.");
    if (s.uid) {
      const {
        rows: [member],
      } = await pool.query(
      `SELECT m.id,email,username,bio,role,avatar_url,
exists(select 1 from fanreviewz.identities where member_id=m.id and provider='local') as local,
exists(select 1 from fanreviewz.identities where member_id=m.id and provider='google') as google
FROM fanreviewz.members m WHERE id=$1 AND version=$2 AND state='active'`,
        [s.uid, s.version],
      );
      if (!member) {
        await logout(req, res);
        return fail(res, 401, "Sign in again.");
      }
      res.locals.member = member;
    }
    next();
  });
  router.get("/session", (req, res, next) => {
    req.session.save((err) => {
      if (err) return next(err);
      res.json({
        data: {
          member: res.locals.member ?? null,
          csrfToken: req.session.csrf,
          google,
          pending: !!req.session.pending,
        },
      });
    });
  });
  const member = (req: Request, res: Response, next: NextFunction) =>
    req.session.uid ? next() : fail(res, 401, "Sign in first.");
  const recent = (req: Request, res: Response, next: NextFunction) =>
    Date.now() - (req.session.proof || 0) < 600000
      ? next()
      : fail(res, 403, "Confirm your identity first.");
  const limit = (n: number, minutes: number, bucket: string) =>
    rateLimit({
      limit: n,
      windowMs: minutes * 60000,
      store: sharedRateStore(pool, bucket, minutes * 60000),
      message: { error: { message: "Too many attempts. Please try later." } },
    });
  const memberWrites = rateLimit({ limit: 30, windowMs: 60000, store: sharedRateStore(pool, "member-writes", 60000), keyGenerator: (req) => req.session.uid || "anonymous", message: { error: { message: "Too many requests. Please try later." } } });
  router.use((req, res, next) => req.session.uid && !["GET", "HEAD", "OPTIONS"].includes(req.method) ? memberWrites(req, res, next) : next());
  router.use("/auth", limit(30, 15, "auth-ip"));
  router.use("/me", member, limit(30, 1, "me-ip"));
  router.post(
    ["/auth/register", "/auth/forgot-password"],
    limit(10, 60, "mail-ip"),
    rateLimit({
      limit: 3,
      windowMs: 3600000,
      store: sharedRateStore(pool, "mail-destination", 3600000),
      keyGenerator: (req) =>
        digest(
          String(req.body?.email ?? "")
            .trim()
            .toLowerCase(),
        ),
      handler: (_req, res) => {
        res.status(429).json({ error: { message: "Too many email requests. Please try again later." } });
      },
    }),
    async (req, res) => {
      const { email: address } = z.strictObject({ email }).parse(req.body);
      const purpose = req.path.endsWith("register") ? "register" : "reset";
      const key = random();
      const {
        rows: [existing],
      } = await pool.query(
        "SELECT m.state,exists(select 1 from fanreviewz.identities where member_id=m.id and provider='local') as local FROM fanreviewz.members m WHERE email=$1",
        [address],
      );
      if (purpose === "register" && existing) {
        return res.status(200).json({ data: { existing: true } });
      }
      if (purpose === "reset" && (!existing?.local || existing.state !== "active")) {
        return res.status(202).json({ data: { accepted: true } });
      }
      try {
        await pool.query(
          "DELETE FROM fanreviewz.account_tokens WHERE expires_at<=now()",
        );
        const inserted = await pool.query(
          "INSERT INTO fanreviewz.account_tokens SELECT $1,$2,$3,now()+$4::interval",
          [
            digest(key),
            address,
            purpose,
            purpose === "register" ? "24 hours" : "15 minutes",
          ],
        );
        if (inserted.rowCount) await deliver(origin, address, key, purpose);
        return res.status(202).json({ data: { accepted: true } });
      } catch (error) {
        console.error("Account mail delivery failed", error instanceof Error ? error.message : "Unknown error");
        return fail(res, 503, "Verification email could not be sent. Please try again later.");
      }
    },
  );
  async function create(
    c: PoolClient,
    address: string,
    handle: string,
    subject: string | null,
    hash: string | null,
  ) {
    const {
      rows: [u],
    } = await c.query(
      "INSERT INTO fanreviewz.members(email,username) VALUES($1,$2) RETURNING id,version",
      [address, handle],
    );
    await c.query("INSERT INTO fanreviewz.identities VALUES ($1,$2,$3,$4)", [
      u.id,
      hash ? "local" : "google",
      subject ?? address,
      hash,
    ]);
    return u;
  }
  router.post(["/auth/verify", "/auth/reset-password"], async (req, res) => {
    const register = req.path.endsWith("verify");
    const input = z
      .strictObject({ token, password, username: username.optional() })
      .parse(req.body);
    const handle = register ? username.parse(input.username) : "";
    const hash = await hashPassword(input.password);
    const ok = await transaction(async (c) => {
      const {
        rows: [t],
      } = await c.query(
        "DELETE FROM fanreviewz.account_tokens WHERE digest=$1 AND purpose=$2 AND expires_at>now() RETURNING email",
        [digest(input.token), register ? "register" : "reset"],
      );
      if (!t) return false;
      await c.query("DELETE FROM fanreviewz.account_tokens WHERE email=$1", [
        t.email,
      ]);
      if (register) await create(c, t.email, handle, null, hash);
      else {
        const {
          rows: [u],
        } = await c.query(
          "UPDATE fanreviewz.members SET version=version+1 WHERE email=$1 AND state='active' RETURNING id",
          [t.email],
        );
        if (!u) return false;
        await c.query(
          "UPDATE fanreviewz.identities SET password_hash=$1 WHERE member_id=$2 AND provider='local'",
          [hash, u.id],
        );
        await c.query("DELETE FROM fanreviewz.sessions WHERE sess->>'uid'=$1", [
          u.id,
        ]);
      }
      return true;
    });
    if (!ok) return fail(res, 422, "This link is invalid or expired.");
    res.sendStatus(204);
  });
  router.post(
    ["/auth/login", "/me/reauth"],
    limit(30, 15, "login-ip"),
    rateLimit({
      limit: 5,
      windowMs: 900000,
      store: sharedRateStore(pool, "login-account", 900000),
      skipSuccessfulRequests: true,
      keyGenerator: (req, res) =>
        digest(
          res.locals.member?.email ||
            String(req.body?.email ?? "")
              .trim()
              .toLowerCase(),
        ),
      message: {
        error: { message: "Too many attempts. Try again in 15 minutes." },
      },
    }),
    async (req, res, next) => {
      const address =
        req.path === "/me/reauth" ? res.locals.member.email : req.body?.email;
      req.body = z
        .strictObject({ email, password: z.string().min(1) })
        .parse({ email: address, password: req.body?.password });
      auth.authenticate(
        "local",
        { session: false },
        (err: unknown, u: { id: string; version: number } | false) => {
          if (err) return next(err);
          if (!u) return fail(res, 401, "Email or password incorrect.");
          login(req, u).then(() => res.sendStatus(204), next);
        },
      )(req, res, next);
    },
  );
  router.post("/auth/logout", member, async (req, res) => {
    await logout(req, res);
    res.sendStatus(204);
  });
  router.get("/me", (_req, res) => res.json({ data: res.locals.member }));
  router.get("/members/:id", async (req, res) => {
    const id = z
      .string()
      .regex(/^[0-9]{1,18}$/)
      .parse(req.params.id);
    const {
      rows: [u],
    } = await pool.query(
      "SELECT id,username,bio,avatar_url FROM fanreviewz.members WHERE id=$1 AND state='active'",
      [id],
    );
    if (!u) return fail(res, 404, "Profile unavailable.");
    res.json({ data: u });
  });
  router.patch("/me", async (req, res) => {
    const data = z
      .strictObject({ username, bio: z.string().trim().max(240) })
      .parse(req.body);
    const r = await pool.query(
      "UPDATE fanreviewz.members SET username=$1,bio=$2 WHERE id=$3 AND version=$4 AND state='active'",
      [data.username, data.bio, req.session.uid, req.session.version],
    );
    if (!r.rowCount) return fail(res, 409, "Refresh your profile.");
    res.sendStatus(204);
  });
  const avatarUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
  router.post("/me/avatar", member, limit(10, 60, "avatar-uploads"), (req, res, next) => {
    avatarUpload.single("avatar")(req, res, (error) => error ? fail(res, 400, "Choose one image under 5 MB.") : next());
  }, async (req, res) => {
    if (!req.file) return fail(res, 422, "Choose a profile image.");
    if (!process.env.CLOUDINARY_URL) return fail(res, 503, "Image uploads are unavailable.");
    let publicId: string | undefined;
    try {
      const image = sharp(req.file.buffer, { limitInputPixels: 20000000, animated: true });
      const meta = await image.metadata();
      if (!["jpeg", "png", "webp"].includes(meta.format || "") || (meta.pages || 1) > 1)
        return fail(res, 415, "Use a non-animated JPEG, PNG or WebP image.");
      const encoded = await image.rotate().resize(512, 512, { fit: "cover" }).webp({ quality: 85 }).toBuffer();
      publicId = `fanreviewz/avatars/${random()}`;
      const uploaded = await new Promise<{ secure_url: string }>((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream({ public_id: publicId, resource_type: "image" }, (error, result) => error || !result ? reject(error) : resolve(result));
        stream.end(encoded);
      });
      const old = await pool.query("SELECT avatar_public_id FROM fanreviewz.members WHERE id=$1 AND state='active'", [req.session.uid]);
      const previous = await pool.query("UPDATE fanreviewz.members SET avatar_url=$1,avatar_public_id=$2 WHERE id=$3 AND state='active' RETURNING id", [uploaded.secure_url, publicId, req.session.uid]);
      if (!previous.rowCount) { await cloudinary.uploader.destroy(publicId); return fail(res, 409, "Profile changed. Refresh and try again."); }
      if (old.rows[0]?.avatar_public_id) void cloudinary.uploader.destroy(old.rows[0].avatar_public_id).catch(() => {});
      return res.json({ data: { avatar_url: uploaded.secure_url } });
    } catch {
      if (publicId) await cloudinary.uploader.destroy(publicId).catch(() => {});
      return fail(res, 422, "The image could not be uploaded. Try a JPEG, PNG or WebP under 5 MB.");
    }
  });
  router.post(
    ["/me/password", "/me/identities/local"],
    recent,
    async (req, res) => {
      const add = req.path.endsWith("local");
      const hash = await hashPassword(password.parse(req.body.newPassword));
      const u = res.locals.member;
      const ok = await transaction(async (c) => {
        const locked = await c.query(
          "SELECT id FROM fanreviewz.members WHERE id=$1 AND version=$2 AND state='active' FOR UPDATE",
          [u.id, req.session.version],
        );
        if (!locked.rowCount) return false;
        if (add)
          await c.query(
            "INSERT INTO fanreviewz.identities VALUES($1,'local',$2,$3)",
            [u.id, u.email, hash],
          );
        else {
          const {
            rows: [id],
          } = await c.query(
            "SELECT password_hash FROM fanreviewz.identities WHERE member_id=$1 AND provider='local'",
            [u.id],
          );
          if (
            !id ||
            !(await verifyPassword(
              z.string().min(1).parse(req.body.currentPassword),
              id.password_hash,
            ))
          )
            return false;
          await c.query(
            "UPDATE fanreviewz.identities SET password_hash=$1 WHERE member_id=$2 AND provider='local'",
            [hash, u.id],
          );
        }
        await c.query(
          "UPDATE fanreviewz.members SET version=version+1 WHERE id=$1",
          [u.id],
        );
        await c.query("DELETE FROM fanreviewz.account_tokens WHERE email=$1", [
          u.email,
        ]);
        await c.query("DELETE FROM fanreviewz.sessions WHERE sess->>'uid'=$1", [
          u.id,
        ]);
        return true;
      });
      if (!ok) return fail(res, 403, "Check your current password.");
      await logout(req, res);
      res.sendStatus(204);
    },
  );
  router.delete("/me", recent, async (req, res) => {
    if (
      req.get("X-Confirm-Delete") !== "yes" ||
      res.locals.member.role === "admin"
    )
      return fail(res, 403, "Deletion unavailable.");
    await transaction(async (c) => {
      await c.query(
        "DELETE FROM fanreviewz.members WHERE id=$1 AND version=$2 AND role='member'",
        [req.session.uid, req.session.version],
      );
      await c.query("DELETE FROM fanreviewz.account_tokens WHERE email=$1", [
        res.locals.member.email,
      ]);
      await c.query("DELETE FROM fanreviewz.sessions WHERE sess->>'uid'=$1", [
        req.session.uid,
      ]);
    });
    await logout(req, res);
    res.sendStatus(204);
  });
  if (google) {
    const options = {
      clientID: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
      callbackURL: origin + "/api/v1/auth/google/callback",
      state: true,
      pkce: true,
    };
    auth.use(
      new Google(
        options,
        (
          _access: string,
          _refresh: string,
          p: Profile,
          done: (err: Error | null, user?: object | false) => void,
        ) => {
          const verified = p.emails?.find((e) => e.verified === true);
          done(
            null,
            verified
              ? { subject: p.id, email: verified.value.toLowerCase() }
              : false,
          );
        },
      ),
    );
    router.post(
      ["/auth/google/start", "/me/identities/google/start"],
      (req, res, next) => {
        const intent = req.path.startsWith("/me")
          ? "link"
          : req.session.uid
            ? "confirm"
            : "login";
        if (
          intent === "link" &&
          Date.now() - (req.session.proof || 0) >= 600000
        )
          return fail(res, 403, "Confirm your identity first.");
        req.session.intent = intent;
        req.session.started = Date.now();
        auth.authenticate("google", {
          scope: ["email", "profile"],
          session: false,
          prompt: "select_account",
        })(req, res, next);
      },
    );
    router.get("/auth/google/callback", (req, res, next) => {
      const { intent, started, uid } = req.session;
      if (!intent || !started || Date.now() - started > 600000)
        return res.redirect("/?auth=failed");
      delete req.session.intent;
      auth.authenticate(
        "google",
        { session: false },
        (err: unknown, id: Identity | false) => {
          if (err || !id) return res.redirect("/?auth=failed");
          async function finish(identity: Identity) {
            const {
              rows: [u],
            } = await pool.query(
              "SELECT m.id,m.version,m.state FROM fanreviewz.members m JOIN fanreviewz.identities i ON i.member_id=m.id WHERE i.provider='google' AND i.subject=$1",
              [identity.subject],
            );
            if (intent === "link") {
              if (
                !uid ||
                identity.email !== res.locals.member?.email ||
                u ||
                Date.now() - (req.session.proof || 0) >= 600000
              )
                return res.redirect("/?auth=failed");
              await pool.query(
                "INSERT INTO fanreviewz.identities VALUES($1,'google',$2,NULL)",
                [uid, identity.subject],
              );
              await login(req, { id: uid, version: req.session.version! });
            } else if (
              u &&
              u.state === "active" &&
              (intent === "login" || uid === u.id)
            )
              await login(req, u);
            else if (!u && intent === "login") {
              const {
                rows: [sameEmail],
              } = await pool.query(
                "SELECT m.state, EXISTS(SELECT 1 FROM fanreviewz.identities i WHERE i.member_id=m.id AND i.provider='local') AS local FROM fanreviewz.members m WHERE m.email=$1",
                [identity.email],
              );
              if (sameEmail)
                return res.redirect(
                  sameEmail.state === "active" && sameEmail.local
                    ? "/account?auth=link-google"
                    : "/account?auth=failed",
                );
              await rotate(req);
              Object.assign(req.session, {
                pending: identity,
                born: Date.now(),
                csrf: random(),
              });
            } else return res.redirect("/?auth=failed");
            res.redirect(intent === "login" && u ? `/members/${u.id}` : "/account");
          }
          finish(id).catch(() => res.redirect("/?auth=failed"));
        },
      )(req, res, next);
    });
    router.post("/auth/google/complete", async (req, res) => {
      const id = req.session.pending;
      if (!id) return fail(res, 403, "Sign in with Google first.");
      const user = await transaction((c) =>
        create(
          c,
          id.email,
          username.parse(req.body.username),
          id.subject,
          null,
        ),
      );
      await login(req, user);
      res.sendStatus(204);
    });
  }
  router.use(
    (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      void _next;
      if ((err as { status?: number }).status === 413)
        return fail(res, 413, "Request is too large.");
      if (err instanceof z.ZodError)
        return fail(
          res,
          422,
          "Check the " + String(err.issues[0]?.path[0] ?? "input") + " field.",
        );
      if ((err as { code?: string }).code === "23505")
        return fail(res, 409, "This username or account is already in use.");
      if (err instanceof SyntaxError) return fail(res, 400, "Invalid request.");
      return fail(res, 500, "Account service unavailable.");
    },
  );
  return router;
}
