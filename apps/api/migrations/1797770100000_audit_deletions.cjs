exports.up = (pgm) =>
  pgm.sql(`
CREATE TABLE fanreviewz.audit_deletions (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_id bigint REFERENCES fanreviewz.members(id) ON DELETE SET NULL,
 kind text NOT NULL CHECK(kind IN ('single','all')),
 target_id bigint,
 deleted_count integer NOT NULL CHECK(deleted_count > 0),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK((kind='single' AND target_id IS NOT NULL AND deleted_count=1)
    OR (kind='all' AND target_id IS NULL))
);
`);

exports.down = (pgm) => pgm.sql("DROP TABLE fanreviewz.audit_deletions");
