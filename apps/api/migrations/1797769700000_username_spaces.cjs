exports.up = (pgm) => pgm.sql(`
ALTER TABLE fanreviewz.members DROP CONSTRAINT members_username_check;
ALTER TABLE fanreviewz.members ADD CONSTRAINT members_username_check
CHECK (username ~ '^[a-zA-Z0-9_ ]{3,30}$' AND username=trim(username));
`);
exports.down = (pgm) => pgm.sql(`
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM fanreviewz.members WHERE username !~ '^[a-zA-Z0-9_]{3,30}$') THEN
    RAISE EXCEPTION 'Rename usernames containing spaces before rolling back this migration';
  END IF;
END $$;
ALTER TABLE fanreviewz.members DROP CONSTRAINT members_username_check;
ALTER TABLE fanreviewz.members ADD CONSTRAINT members_username_check CHECK(username ~ '^[a-zA-Z0-9_]{3,30}$');
`);
