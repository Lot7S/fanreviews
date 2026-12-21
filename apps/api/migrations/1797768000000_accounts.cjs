exports.up = (pgm) =>
  pgm.sql(`
CREATE TABLE fanreviewz.members (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 email text UNIQUE NOT NULL CHECK(email=lower(email)),
 username text NOT NULL CHECK(username ~ '^[a-zA-Z0-9_]{3,30}$'),
 bio text NOT NULL DEFAULT '' CHECK(length(bio)<=240),
 role text NOT NULL DEFAULT 'member' CHECK(role IN ('member','admin')),
 state text NOT NULL DEFAULT 'active' CHECK(state IN ('active','suspended')),
 version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX member_handle ON fanreviewz.members(lower(username));
CREATE TABLE fanreviewz.identities (
 member_id bigint NOT NULL REFERENCES fanreviewz.members ON DELETE CASCADE,
 provider text NOT NULL CHECK(provider IN ('local','google')),
 subject text NOT NULL,
 password_hash text,
 PRIMARY KEY(provider,subject), UNIQUE(member_id,provider),
 CHECK((provider='local')=(password_hash IS NOT NULL))
);
CREATE TABLE fanreviewz.account_tokens (
 digest text PRIMARY KEY, email text NOT NULL, purpose text NOT NULL CHECK(purpose IN ('register','reset')),
 expires_at timestamptz NOT NULL
);
CREATE INDEX token_email ON fanreviewz.account_tokens(email);
CREATE TABLE fanreviewz.sessions (
 sid varchar COLLATE "default" PRIMARY KEY, sess json NOT NULL, expire timestamp(6) NOT NULL
);
CREATE INDEX session_expiry ON fanreviewz.sessions(expire);
CREATE INDEX session_member ON fanreviewz.sessions((sess->>'uid'));
`);
exports.down = (pgm) =>
  pgm.sql(
    "DROP TABLE fanreviewz.sessions,fanreviewz.account_tokens,fanreviewz.identities,fanreviewz.members",
  );
