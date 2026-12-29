import { useState, useEffect, type FormEvent } from "react";
import styles from "./Account.module.css";
import { BackLink } from "./BackLink";
type Member = {
  id: string;
  username: string;
  email: string;
  bio: string;
  role: string;
  avatar_url: string | null;
  local: boolean;
  google: boolean;
};
type Session = {
  member: Member | null;
  google: boolean;
  pending: boolean;
  csrfToken: string;
};
window.addEventListener("hashchange", () => {
  if (/^#(register|reset)=/.test(location.hash)) location.reload();
});
const labels = {
  login: "Welcome back",
  register: "Join FanReviewz",
  verify: "Create your profile",
  forgot: "Forgot password?",
  reset: "Set a new password",
  google: "Choose a username",
  profile: "Your profile",
  password: "Change password",
  confirm: "Confirm your identity",
  remove: "Delete account",
  add: "Add a password",
};
type Mode = keyof typeof labels;
const endpoints: Record<Mode, string> = {
  login: "auth/login",
  verify: "auth/verify",
  register: "auth/register",
  forgot: "auth/forgot-password",
  reset: "auth/reset-password",
  profile: "me",
  google: "auth/google/complete",
  password: "me/password",
  confirm: "me/reauth",
  remove: "me",
  add: "me/identities/local",
};
export function Account() {
  const [{ token, requestedRegister, first }] = useState(() => {
    const fragment = new URLSearchParams(location.hash.slice(1));
    const requestedRegister = new URLSearchParams(location.search).get("mode") === "register";
    const first: Mode = fragment.has("register")
      ? "verify"
      : fragment.has("reset")
        ? "reset"
        : requestedRegister
          ? "register"
          : "login";
    return {
      token: fragment.get("register") || fragment.get("reset"),
      requestedRegister,
      first,
    };
  });
  const [mode, setMode] = useState<Mode>(first),
    [session, setSession] = useState<Session>(),
    [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [linkNotice, setLinkNotice] = useState(
    new URLSearchParams(location.search).get("auth") === "link-google",
  );
  const [note, message] = useState(
    location.search.includes("auth=failed")
      ? "Google sign-in failed. Check the linked account."
      : "",
  );
  const [visible, setVisible] = useState<Record<string, boolean>>({});
  const user = session?.member;
  function open(m: Mode) {
    setMode(m);
    message("");
  }
  async function refresh(target?: Mode) {
    const r = await fetch("/api/v1/session", { cache: "no-store" });
    if (!r.ok) throw Error("Session expired. Reload to continue.");
    const s: Session = (await r.json()).data;
    setSession(s);
    setMode(
      target === "register" && (s.pending || s.member)
        ? s.pending
          ? "google"
          : "profile"
        : target ?? (s.pending ? "google" : s.member ? "profile" : "login"),
    );
    return s;
  }
  useEffect(() => {
    // Keep the fragment until main.tsx has selected the account page.
    // Then remove the single-use token from the visible URL.
    if (token) history.replaceState(null, "", location.pathname);
    refresh(token || requestedRegister ? first : undefined).catch((e) => message(e.message));
  }, []);
  useEffect(() => {
    if (!linkNotice) return;
    history.replaceState(null, "", location.pathname + location.hash);
    const timeout = window.setTimeout(() => setLinkNotice(false), 3000);
    return () => window.clearTimeout(timeout);
  }, [linkNotice]);
  useEffect(() => {
    if (
      mode === "profile" &&
      (location.hash === "#photo" || location.hash === "#profile-details")
    )
      document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, [mode]);
  async function uploadPhoto(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || photoBusy) return;
    const form = event.currentTarget;
    setPhotoBusy(true);
    message("");
    try {
      const response = await fetch("/api/v1/me/avatar", {
        method: "POST",
        headers: { "X-CSRF-Token": session.csrfToken },
        body: new FormData(form),
      });
      if (!response.ok)
        throw Error(
          (await response.json()).error?.message || "Could not save photo.",
        );
      await refresh("profile");
      form.reset();
      message("Profile photo saved.");
    } catch (error) {
      message(error instanceof Error ? error.message : "Could not save photo.");
    } finally {
      setPhotoBusy(false);
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!session || busy) return;
    const form = e.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    if (mode === "verify" || mode === "reset") body.token = token ?? "";
    if (typeof body.username === "string") body.username = body.username.trim();
    const newPass =
      body.newPassword ??
      (["verify", "reset"].includes(mode) ? body.password : undefined);
    if (
      typeof newPass === "string" &&
      (Array.from(newPass).length < 6 || !/[^\p{L}\p{N}\s]/u.test(newPass))
    )
      return message(
        "Use at least 6 characters including a special character, such as !, @ or #.",
      );
    if (typeof newPass === "string" && body.confirmPassword !== newPass)
      return message(
        "Passwords do not match. Please enter the same password in both fields.",
      );
    delete body.confirmPassword;
    setBusy(true);
    message("");
    try {
      const logout = (e.nativeEvent as SubmitEvent).submitter?.id === "logout";
      const r = await fetch(
        "/api/v1/" + (logout ? "auth/logout" : endpoints[mode]),
        {
          method: logout
            ? "POST"
            : mode === "profile"
              ? "PATCH"
              : mode === "remove"
                ? "DELETE"
                : "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": session.csrfToken,
            ...(mode === "remove" ? { "X-Confirm-Delete": "yes" } : {}),
          },
          body: JSON.stringify(logout ? {} : body),
        },
      );
      if (!r.ok) throw Error((await r.json()).error.message);
      if (mode === "register" && (await r.json()).data?.existing) {
        setMode("login");
        message(
          "You already have an account. Please sign in instead using your password or Google.",
        );
        return;
      }
      form.reset();
      const updated = await refresh();
      if (
        !logout &&
        updated.member &&
        ["login", "google", "profile"].includes(mode)
      ) {
        location.assign(`/members/${updated.member.id}`);
        return;
      }
      if (!logout)
        message(
          (
            {
              register: "Check your email for a link to finish registration.",
              forgot: "If eligible, you will receive a reset link.",
              verify: "Profile created. Sign in below.",
              reset: "Password reset. Sign in again.",
              profile: "Profile saved.",
              confirm: "Identity confirmed.",
              remove: "Account deleted.",
              password: "Password changed. Sign in again.",
              add: "Password added. Sign in again.",
            } as Partial<Record<Mode, string>>
          )[mode] || "",
        );
    } catch (err) {
      message(err instanceof Error ? err.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }
  const link = (m: Mode, t: string) => (
    <button
      type="button"
      disabled={busy}
      className={styles.link}
      onClick={() => open(m)}
    >
      {t}
    </button>
  );
  const field = (name: string, label: string, kind: string, auto: string) => (
    <label>
      {label}
      <span className={styles.passwordField}>
        <input
          name={name}
          type={kind === "password" && visible[name] ? "text" : kind}
          required
          autoComplete={auto}
        />
        {kind === "password" && (
          <button
            type="button"
            className={styles.eye}
            aria-label={
              (visible[name] ? "Hide " : "Show ") + label.toLowerCase()
            }
            aria-pressed={!!visible[name]}
            onClick={() => setVisible((v) => ({ ...v, [name]: !v[name] }))}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12Z" />
              <circle cx="12" cy="12" r="3" />
              {visible[name] && <path d="m3 3 18 18" />}
            </svg>
          </button>
        )}
      </span>
    </label>
  );
  const google = (linking = false) => (
    <form
      method="post"
      action={
        "/api/v1/" +
        (linking ? "me/identities/google/start" : "auth/google/start")
      }
    >
      <input type="hidden" name="csrf" value={session?.csrfToken} />
      <button className={styles.alt}>
        {linking ? "Link Google account" : "Continue with Google"}
      </button>
    </form>
  );
  return (
    <main className={styles.page}>
      {linkNotice && (
        <p role="alert" className={styles.linkNotice}>
          This email already has an account. Sign in with your password to link Google.
        </p>
      )}
      <aside>
        <div className={styles.brand}>
          <svg viewBox="0 0 32 32" width="34" aria-hidden="true">
            <path
              fill="#ff6b35"
              d="M1 4Q1 1 5 1H27Q31 1 31 5V22Q31 26 27 26H13L4 32V26Q1 26 1 22Z"
            />
            <path fill="#0d0f14" d="M12 7L23 14 12 21Z" />
          </svg>
          Fan<span>Reviewz</span>
        </div>
        <div className={styles.planet} />
        <div className={styles.terrain} />
        <div className={styles.copy}>
          <small>THE FANREVIEWZ COMMUNITY</small>
          <h2>
            Real fans.
            <br />
            Honest reviews.
          </h2>
        </div>
      </aside>
      <section>
        <div className={styles.content}>
          <div className={styles.returnLinks}>
            <BackLink className={styles.discover} />
            <a className={styles.discover} href="/">
              Discover
            </a>
          </div>
          <h1>{labels[mode]}</h1>
          {!session && !note && <p>Connecting…</p>}
          {session && (
            <>
              {mode === "login" && (
                <p>Sign in to share your take on what you watch.</p>
              )}
              {mode === "register" && (
                <p>
                  Verify your email first, then choose a username and password.
                </p>
              )}
              {mode === "forgot" && (
                <p>Enter your email to request a single-use reset link.</p>
              )}
              {mode === "profile" && (
                <>
                  <p>
                    Signed in as <strong>{user?.username}</strong> ·{" "}
                    {user?.email}
                  </p>
                  <a className={styles.discover} href={`/members/${user?.id}`}>
                    View your public profile →
                  </a>
                  {user?.role === "admin" && (
                    <p>
                      <a href="/admin">Open moderation dashboard →</a>
                    </p>
                  )}
                </>
              )}
              {mode === "remove" && (
                <p>
                  This permanently deletes your account. Confirm your identity
                  before continuing.
                </p>
              )}
              {mode === "profile" && (
                <div id="photo" className={styles.photoPanel}>
                  <div className={styles.photoPreview}>
                    {user?.avatar_url ? (
                      <img src={user.avatar_url} alt="Your profile" />
                    ) : (
                      user?.username?.[0]?.toUpperCase()
                    )}
                  </div>
                  <form onSubmit={uploadPhoto}>
                    <label>
                      Profile photo{" "}
                      <input
                        name="avatar"
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        required
                      />
                    </label>
                    <small>JPEG, PNG or WebP, up to 5 MB.</small>
                    <button className={styles.primary} disabled={photoBusy}>
                      {photoBusy
                        ? "Uploading…"
                        : user?.avatar_url
                          ? "Change photo"
                          : "Save photo"}
                    </button>
                  </form>
                </div>
              )}
              {mode === "profile" && (
                <h2 id="profile-details" className={styles.detailsHeading}>
                  Edit name and bio
                </h2>
              )}
              <form key={mode + (user?.username || "")} onSubmit={submit}>
                {["login", "register", "forgot"].includes(mode) &&
                  field("email", "Email", "email", "email")}
                {["verify", "profile", "google"].includes(mode) && (
                  <label>
                    Username
                    <input
                      name="username"
                      required
                      pattern="[A-Za-z0-9_ ]+"
                      minLength={3}
                      maxLength={30}
                      defaultValue={user?.username}
                      autoComplete="username"
                    />
                    <small>3–30 letters, numbers, spaces or underscores</small>
                  </label>
                )}
                {mode === "profile" && (
                  <label>
                    Bio
                    <textarea
                      name="bio"
                      maxLength={240}
                      defaultValue={user?.bio}
                      rows={3}
                    />
                  </label>
                )}
                {["login", "confirm", "password"].includes(mode) &&
                  field(
                    mode === "password" ? "currentPassword" : "password",
                    mode === "password" ? "Current password" : "Password",
                    "password",
                    "current-password",
                  )}
                {["verify", "reset", "password", "add"].includes(mode) && (
                  <>
                    {field(
                      mode === "password" || mode === "add"
                        ? "newPassword"
                        : "password",
                      "New password",
                      "password",
                      "new-password",
                    )}
                    {field(
                      "confirmPassword",
                      "Confirm new password",
                      "password",
                      "new-password",
                    )}
                    <small>
                      At least 6 characters including a special character, such
                      as !, @ or #. Longer passwords are safer.
                    </small>
                  </>
                )}
                {mode === "login" && link("forgot", "Forgot password?")}
                <button disabled={busy} className={styles.primary}>
                  {busy
                    ? "Please wait…"
                    : ((
                        {
                          login: "Sign in",
                          register: "Send verification link",
                          forgot: "Send reset link",
                          profile: "Save profile",
                          verify: "Create account",
                          reset: "Reset password",
                          google: "Finish registration",
                          remove: "Permanently delete account",
                        } as Partial<Record<Mode, string>>
                      )[mode] ?? labels[mode])}
                </button>
                {mode === "profile" && (
                  <button className={styles.alt} formNoValidate id="logout">
                    Sign out
                  </button>
                )}
              </form>
              {session.google &&
                (["login", "register"].includes(mode) ||
                  (mode === "profile" && user?.google)) &&
                google()}
              {mode === "profile" &&
                session.google &&
                !user?.google &&
                google(true)}
              <div className={styles.links}>
                {mode === "login" ? (
                  <>New here? {link("register", "Create account")}</>
                ) : mode === "profile" ? (
                  <>
                    {user?.local ? (
                      <>
                        {link("confirm", "Confirm identity")}
                        {link("password", "Change password")}
                      </>
                    ) : (
                      link("add", "Add password")
                    )}
                    {link("remove", "Delete account")}
                  </>
                ) : (
                  link(
                    user ? "profile" : "login",
                    user ? "Back to profile" : "Back to sign in",
                  )
                )}
              </div>
            </>
          )}
          {note && <p role="alert">{note}</p>}
        </div>
      </section>
    </main>
  );
}
