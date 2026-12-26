exports.up = (pgm) =>
  pgm.sql(`
CREATE TABLE fanreviewz.reviews (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 member_id bigint NOT NULL REFERENCES fanreviewz.members(id) ON DELETE CASCADE,
 title_id bigint NOT NULL REFERENCES fanreviewz.titles(id) ON DELETE CASCADE,
 score numeric NOT NULL CHECK(score=trunc(score) AND score BETWEEN 0 AND 100),
 body text CHECK(body IS NULL OR (length(trim(body)) BETWEEN 1 AND 1000)),
 spoiler boolean NOT NULL DEFAULT false,
 version integer NOT NULL DEFAULT 1 CHECK(version > 0),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 written_at timestamptz,
 UNIQUE(member_id,title_id)
);
CREATE INDEX reviews_title ON fanreviewz.reviews(title_id);
CREATE INDEX reviews_written ON fanreviewz.reviews(written_at DESC,id DESC) WHERE body IS NOT NULL;
CREATE TABLE fanreviewz.activity (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 member_id bigint NOT NULL REFERENCES fanreviewz.members(id) ON DELETE CASCADE,
 title_id bigint NOT NULL REFERENCES fanreviewz.titles(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('rating_created','review_written')),
 occurred_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(member_id,title_id,kind)
);
CREATE TABLE fanreviewz.viewings (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 member_id bigint NOT NULL REFERENCES fanreviewz.members(id) ON DELETE CASCADE,
 title_id bigint NOT NULL REFERENCES fanreviewz.titles(id) ON DELETE CASCADE,
 watched_on date,
 request_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(member_id,request_id)
);
CREATE INDEX viewings_member_date ON fanreviewz.viewings(member_id,watched_on);
`);
exports.down = (pgm) =>
  pgm.sql(
    "DROP TABLE fanreviewz.viewings, fanreviewz.activity, fanreviewz.reviews",
  );
