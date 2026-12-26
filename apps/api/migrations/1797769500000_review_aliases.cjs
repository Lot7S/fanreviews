exports.up = (pgm) => pgm.sql(`
CREATE TABLE fanreviewz.review_aliases (
 old_id bigint PRIMARY KEY,
 review_id bigint NOT NULL REFERENCES fanreviewz.reviews(id) ON DELETE CASCADE,
 CHECK(old_id <> review_id)
);
`);
exports.down = (pgm) => pgm.sql('DROP TABLE fanreviewz.review_aliases');
