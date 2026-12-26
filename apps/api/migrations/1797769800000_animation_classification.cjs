exports.up = (pgm) =>
  pgm.sql(`
ALTER TABLE fanreviewz.titles DROP CONSTRAINT title_classifications_valid;
ALTER TABLE fanreviewz.titles
  ADD CONSTRAINT title_classifications_valid
  CHECK (classifications <@ ARRAY['anime','documentary','animation']::text[]);
`);

exports.down = (pgm) =>
  pgm.sql(`
UPDATE fanreviewz.titles
SET classifications = array_remove(classifications, 'animation');
ALTER TABLE fanreviewz.titles DROP CONSTRAINT title_classifications_valid;
ALTER TABLE fanreviewz.titles
  ADD CONSTRAINT title_classifications_valid
  CHECK (classifications <@ ARRAY['anime','documentary']::text[]);
`);
