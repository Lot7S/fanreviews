exports.up = (pgm) =>
  pgm.sql(
    "ALTER TABLE fanreviewz.titles ADD COLUMN genres text[] NOT NULL DEFAULT '{}'",
  );
exports.down = (pgm) =>
  pgm.sql("ALTER TABLE fanreviewz.titles DROP COLUMN genres");
