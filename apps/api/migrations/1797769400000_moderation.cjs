exports.up = (pgm) =>
  pgm.sql(`
ALTER TABLE fanreviewz.titles
  ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK(version > 0),
  ADD COLUMN merged_into bigint REFERENCES fanreviewz.titles(id),
  ADD COLUMN removed_at timestamptz;
ALTER TABLE fanreviewz.reviews
  ADD COLUMN state text NOT NULL DEFAULT 'active' CHECK(state IN ('active','removed')),
  ADD COLUMN removed_at timestamptz;
CREATE TABLE fanreviewz.reports (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 reporter_id bigint NOT NULL REFERENCES fanreviewz.members(id) ON DELETE CASCADE,
 target_type text NOT NULL CHECK(target_type IN ('review','title','member')),
 target_id bigint NOT NULL,
 reason text NOT NULL CHECK(reason IN ('spoilers','harassment','hate','spam','inappropriate','other')),
 details text NOT NULL DEFAULT '' CHECK(length(details)<=500),
 state text NOT NULL DEFAULT 'open' CHECK(state IN ('open','resolved','dismissed')),
 resolution text,
 resolved_by bigint REFERENCES fanreviewz.members(id) ON DELETE SET NULL,
 resolved_at timestamptz,
 version integer NOT NULL DEFAULT 1 CHECK(version > 0),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(reporter_id,target_type,target_id),
 CHECK((state='open')=(resolved_at IS NULL))
);
CREATE INDEX reports_queue ON fanreviewz.reports(state,created_at,id);
CREATE TABLE fanreviewz.moderation_actions (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_id bigint REFERENCES fanreviewz.members(id) ON DELETE SET NULL,
 target_type text NOT NULL CHECK(target_type IN ('review','title','member','report','merge')),
 target_id bigint,
 action text NOT NULL CHECK(length(action) BETWEEN 1 AND 40),
 reason text NOT NULL CHECK(length(reason) BETWEEN 1 AND 500),
 details jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX moderation_history ON fanreviewz.moderation_actions(created_at DESC,id DESC);
`);

exports.down = (pgm) =>
  pgm.sql(`
DROP TABLE fanreviewz.moderation_actions, fanreviewz.reports;
ALTER TABLE fanreviewz.reviews DROP COLUMN removed_at, DROP COLUMN state;
ALTER TABLE fanreviewz.titles DROP COLUMN removed_at, DROP COLUMN merged_into, DROP COLUMN version;
`);
