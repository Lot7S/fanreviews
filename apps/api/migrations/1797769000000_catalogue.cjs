exports.up = (pgm) =>
  pgm.sql(`
CREATE TABLE fanreviewz.titles (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 200),
 release_year integer CHECK(release_year BETWEEN 1888 AND 2100),
 format text NOT NULL CHECK(format IN ('movie','series')),
 classification text NOT NULL DEFAULT 'other' CHECK(classification IN ('anime','documentary','other')),
 synopsis text NOT NULL DEFAULT '' CHECK(length(synopsis)<=2000),
 poster_url text,
 verification text NOT NULL DEFAULT 'unverified' CHECK(verification IN ('unverified','verified')),
 submitted_by bigint REFERENCES fanreviewz.members(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX title_search ON fanreviewz.titles (lower(name), release_year, format);
CREATE TABLE fanreviewz.external_titles (
 provider text NOT NULL,
 media_type text NOT NULL,
 external_id text NOT NULL,
 title_id bigint NOT NULL REFERENCES fanreviewz.titles(id),
 PRIMARY KEY(provider, media_type, external_id)
);
`);
exports.down = (pgm) =>
  pgm.sql("DROP TABLE fanreviewz.external_titles, fanreviewz.titles");
