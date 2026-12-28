exports.up = (pgm) => pgm.sql(`ALTER TABLE fanreviewz.members ADD COLUMN avatar_url text, ADD COLUMN avatar_public_id text;`);
exports.down = (pgm) => pgm.sql(`ALTER TABLE fanreviewz.members DROP COLUMN avatar_url, DROP COLUMN avatar_public_id;`);
