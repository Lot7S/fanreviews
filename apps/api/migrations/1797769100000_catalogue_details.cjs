exports.up = (pgm) =>
  pgm.sql(`
ALTER TABLE fanreviewz.titles ADD COLUMN classifications text[] NOT NULL DEFAULT '{}';
UPDATE fanreviewz.titles SET classifications = ARRAY[classification] WHERE classification <> 'other';
ALTER TABLE fanreviewz.titles ADD CONSTRAINT title_classifications_valid CHECK (classifications <@ ARRAY['anime','documentary']::text[]);
ALTER TABLE fanreviewz.titles ADD COLUMN production_status text;
`);
exports.down = (pgm) =>
  pgm.sql(`
ALTER TABLE fanreviewz.titles DROP COLUMN production_status;
ALTER TABLE fanreviewz.titles DROP COLUMN classifications;
`);
