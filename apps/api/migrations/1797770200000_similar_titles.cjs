exports.up = (pgm) =>
  pgm.sql(`
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE TABLE fanreviewz.dismissed_title_pairs (
  first_title_id bigint NOT NULL REFERENCES fanreviewz.titles(id) ON DELETE CASCADE,
  second_title_id bigint NOT NULL REFERENCES fanreviewz.titles(id) ON DELETE CASCADE,
  first_version integer NOT NULL,
  second_version integer NOT NULL,
  dismissed_by bigint REFERENCES fanreviewz.members(id) ON DELETE SET NULL,
  dismissed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (first_title_id, second_title_id),
  CHECK (first_title_id < second_title_id)
);
CREATE INDEX similar_title_lookup ON fanreviewz.titles USING gin (lower(name) gin_trgm_ops)
WHERE merged_into IS NULL AND removed_at IS NULL;
`);

exports.down = (pgm) =>
  pgm.sql(`
DROP INDEX fanreviewz.similar_title_lookup;
DROP TABLE fanreviewz.dismissed_title_pairs;
`);
